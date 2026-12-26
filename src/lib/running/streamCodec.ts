// ─── Activity stream codec (pure + Web APIs) ──────────────────────────────────
// The stored per-run sample stream (PLAN.md §3.3): a versioned, column-oriented
// JSON document, gzip-compressed and base64-encoded for the
// `run_activity_streams.data` column and the local IndexedDB cache.
//
// Compression uses the platform CompressionStream (Chrome 80+, Safari 16.4+,
// Android WebView, Node 18+). Where it is missing the stream is stored
// uncompressed ('base64-json-v1'); decoding a gzip stream on a device without
// DecompressionStream fails with a recoverable StreamDecodeError. If iOS
// 16.0–16.3 support matters, swap `gzip`/`gunzip` for `fflate` in M2.
//
// Decoding validates strictly: a corrupt or unexpected stream raises
// StreamDecodeError so the detail page can show "data unavailable" instead
// of crashing.

import { TRACK_ENGINE_VERSION } from './accuracyConstants'
import { isFiniteNumber, isValidLatLon, roundTo } from './geo'
import type {
  GapInterval, GapReason, KnownInterruption, LocationProvider, PauseInterval, ProcessedTrack, RawFix, RawTrace,
  TimedValue, TrackPlatform,
} from './trackTypes'

export const STREAM_VERSION = 1
export const MAX_STREAM_SAMPLES = 200_000

export type StreamEncoding = 'gzip-base64-json-v1' | 'base64-json-v1'
export type ActivitySource = 'phone' | 'health_connect' | 'file_import'

export interface GpsChannel {
  t_ms: number[]
  lat: number[]
  lon: number[]
  h_acc_m: number[]
  segment: number[]
  speed_mps?: (number | null)[]
  alt_msl_m?: (number | null)[]
  alt_ellipsoid_m?: (number | null)[]
  /** The recording device's cumulative distance (FIT/TCX imports). */
  distance_m?: (number | null)[]
}

export interface ValueChannel {
  t_ms: number[]
  values: number[]
}

export interface StreamChannels {
  gps?: GpsChannel
  baro?: ValueChannel
  heart_rate?: ValueChannel
  cadence?: ValueChannel
}

export interface StreamMeta {
  source: ActivitySource
  platform: TrackPlatform
  provider: LocationProvider
  engineVersion: number
  /** Recording length; needed to re-process the stream. */
  endMs: number
  movingTimeEstimated: boolean
  rejectedFixes: number
  medianAccuracyM: number | null
}

export interface ActivityStreamV1 {
  version: 1
  channels: StreamChannels
  pauses: PauseInterval[]
  gaps: GapInterval[]
  meta: StreamMeta
}

export interface StreamMetaInput {
  source: ActivitySource
  platform?: TrackPlatform
  provider?: LocationProvider
  movingTimeEstimated?: boolean
}

export interface EncodedStream {
  encoding: StreamEncoding
  /** base64 */
  data: string
  sampleCount: number
  /** Bytes before base64 (compressed when gzip). */
  byteSize: number
  /** SHA-256 of the uncompressed JSON, hex; null where Web Crypto is unavailable (insecure context). */
  sha256: string | null
}

export class StreamDecodeError extends Error {
  // A class field (define semantics) rather than `this.name = …`, which throws
  // where Error.prototype is frozen (hardened runtimes).
  name = 'StreamDecodeError'
}

// ─── Build / restore ──────────────────────────────────────────────────────────

function nullableColumn(values: (number | undefined)[], digits: number): (number | null)[] | undefined {
  if (!values.some(v => isFiniteNumber(v))) return undefined
  return values.map(v => (isFiniteNumber(v) ? roundTo(v, digits) : null))
}

function valueChannel(samples: readonly TimedValue[] | undefined, digits: number): ValueChannel | undefined {
  if (!samples || samples.length === 0) return undefined
  return {
    t_ms: samples.map(s => Math.round(s.tMs)),
    values: samples.map(s => roundTo(s.value, digits)),
  }
}

/** The stream stored for a processed run: accepted fixes as reported, plus pauses, gaps and sensor channels. */
export function buildActivityStream(trace: RawTrace, processed: ProcessedTrack, meta: StreamMetaInput): ActivityStreamV1 {
  const pts = processed.points
  const channels: StreamChannels = {}
  if (pts.length > 0) {
    const gps: GpsChannel = {
      t_ms: pts.map(p => Math.round(p.tMs)),
      lat: pts.map(p => roundTo(p.lat, 7)),
      lon: pts.map(p => roundTo(p.lon, 7)),
      h_acc_m: pts.map(p => roundTo(p.accM, 1)),
      segment: pts.map(p => p.segment),
    }
    const speed = nullableColumn(pts.map(p => p.speedMps), 2)
    const altMsl = nullableColumn(pts.map(p => p.altMslM), 1)
    const altEllipsoid = nullableColumn(pts.map(p => p.altEllipsoidM), 1)
    if (speed) gps.speed_mps = speed
    if (altMsl) gps.alt_msl_m = altMsl
    if (altEllipsoid) gps.alt_ellipsoid_m = altEllipsoid
    const deviceDistance = nullableColumn(pts.map(p => p.deviceDistanceM), 1)
    if (deviceDistance) gps.distance_m = deviceDistance
    channels.gps = gps
  }
  const baro = valueChannel(trace.baroRelAltM, 2)
  const heartRate = valueChannel(trace.heartRateBpm, 0)
  const cadence = valueChannel(trace.cadenceSpm, 0)
  if (baro) channels.baro = baro
  if (heartRate) channels.heart_rate = heartRate
  if (cadence) channels.cadence = cadence
  const r = processed.summary.gps.rejected
  return {
    version: 1,
    channels,
    pauses: processed.pauses.map(p => ({ startMs: Math.round(p.startMs), endMs: Math.round(p.endMs), kind: p.kind })),
    gaps: processed.gaps.map(g => ({ startMs: Math.round(g.startMs), endMs: Math.round(g.endMs), reason: g.reason })),
    meta: {
      source: meta.source,
      platform: meta.platform ?? trace.platform ?? 'import',
      provider: meta.provider ?? trace.provider ?? 'import',
      engineVersion: processed.engineVersion,
      endMs: Math.round(processed.summary.elapsedMs),
      movingTimeEstimated: meta.movingTimeEstimated ?? false,
      rejectedFixes: r.invalid + r.time + r.mock + r.accuracy + r.jump,
      medianAccuracyM: processed.summary.gps.medianAccuracyM === null ? null : roundTo(processed.summary.gps.medianAccuracyM, 1),
    },
  }
}

/** Turns a stored stream back into a trace, so a newer engine can re-process it. Auto-pauses are recomputed. */
export function streamToRawTrace(stream: ActivityStreamV1): RawTrace {
  const fixes: RawFix[] = []
  const gps = stream.channels.gps
  if (gps) {
    for (let i = 0; i < gps.t_ms.length; i++) {
      const fix: RawFix = { tMs: gps.t_ms[i], lat: gps.lat[i], lon: gps.lon[i], accM: gps.h_acc_m[i] }
      const speed = gps.speed_mps?.[i]
      const altMsl = gps.alt_msl_m?.[i]
      const altEllipsoid = gps.alt_ellipsoid_m?.[i]
      if (isFiniteNumber(speed)) fix.speedMps = speed
      if (isFiniteNumber(altMsl)) fix.altMslM = altMsl
      if (isFiniteNumber(altEllipsoid)) fix.altEllipsoidM = altEllipsoid
      const deviceDistance = gps.distance_m?.[i]
      if (isFiniteNumber(deviceDistance)) fix.deviceDistanceM = deviceDistance
      fixes.push(fix)
    }
  }
  const toTimed = (c: ValueChannel | undefined): TimedValue[] | undefined =>
    c ? c.t_ms.map((t, i) => ({ tMs: t, value: c.values[i] })) : undefined
  const interruptions: KnownInterruption[] = []
  for (const g of stream.gaps) {
    if (g.reason === 'hidden_tab' || g.reason === 'process_killed') interruptions.push({ startMs: g.startMs, endMs: g.endMs, reason: g.reason })
  }
  return {
    fixes,
    baroRelAltM: toTimed(stream.channels.baro),
    heartRateBpm: toTimed(stream.channels.heart_rate),
    cadenceSpm: toTimed(stream.channels.cadence),
    manualPauses: stream.pauses.filter(p => p.kind === 'manual').map(p => ({ startMs: p.startMs, endMs: p.endMs })),
    interruptions,
    endMs: stream.meta.endMs,
    platform: stream.meta.platform,
    provider: stream.meta.provider,
  }
}

/** Total samples across channels (stored as `sample_count`). */
export function streamSampleCount(stream: ActivityStreamV1): number {
  const c = stream.channels
  return (c.gps?.t_ms.length ?? 0) + (c.baro?.t_ms.length ?? 0) + (c.heart_rate?.t_ms.length ?? 0) + (c.cadence?.t_ms.length ?? 0)
}

// ─── Validation ───────────────────────────────────────────────────────────────

function fail(message: string): never {
  throw new StreamDecodeError(message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numberArray(value: unknown, name: string, length: number | null): number[] {
  if (!Array.isArray(value)) fail(`${name} is not an array`)
  if (length !== null && value.length !== length) fail(`${name} has ${value.length} values, expected ${length}`)
  if (value.length > MAX_STREAM_SAMPLES) fail(`${name} is too long`)
  for (const v of value) if (!isFiniteNumber(v)) fail(`${name} contains a non-number`)
  return value
}

function nullableArray(value: unknown, name: string, length: number): (number | null)[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) fail(`${name} is not an array`)
  if (value.length !== length) fail(`${name} has ${value.length} values, expected ${length}`)
  for (const v of value) if (v !== null && !isFiniteNumber(v)) fail(`${name} contains a non-number`)
  return value
}

function nonDecreasing(values: readonly number[], name: string): void {
  for (let i = 1; i < values.length; i++) if (values[i] < values[i - 1]) fail(`${name} is not in time order`)
}

function valueChannelFrom(value: unknown, name: string): ValueChannel | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) fail(`${name} is not an object`)
  const t = numberArray(value.t_ms, `${name}.t_ms`, null)
  nonDecreasing(t, `${name}.t_ms`)
  return { t_ms: t, values: numberArray(value.values, `${name}.values`, t.length) }
}

const GAP_REASONS: readonly GapReason[] = ['acquiring', 'signal', 'hidden_tab', 'process_killed']
const PLATFORMS: readonly TrackPlatform[] = ['android', 'ios', 'web', 'import']
const PROVIDERS: readonly LocationProvider[] = ['fused', 'gps', 'browser', 'corelocation', 'import']
const SOURCES: readonly ActivitySource[] = ['phone', 'health_connect', 'file_import']

interface TimeIntervalLike extends Record<string, unknown> {
  startMs: number
  endMs: number
}

function intervalList(value: unknown, name: string): TimeIntervalLike[] {
  if (!Array.isArray(value)) fail(`${name} is not an array`)
  const out: TimeIntervalLike[] = []
  for (const item of value) {
    if (!isRecord(item)) fail(`${name} has an invalid interval`)
    const startMs = item.startMs
    const endMs = item.endMs
    if (!isFiniteNumber(startMs) || !isFiniteNumber(endMs) || endMs < startMs) fail(`${name} has an invalid interval`)
    out.push({ ...item, startMs, endMs })
  }
  return out
}

/** Checks an untrusted decoded value and returns it typed, or throws StreamDecodeError. */
export function validateActivityStream(value: unknown): ActivityStreamV1 {
  if (!isRecord(value)) fail('stream is not an object')
  if (value.version !== STREAM_VERSION) fail(`unsupported stream version ${String(value.version)}`)
  const ch = value.channels
  const m = value.meta
  if (!isRecord(ch)) fail('channels missing')
  if (!isRecord(m)) fail('meta missing')
  const channels: StreamChannels = {}
  const g = ch.gps
  if (g !== undefined) {
    if (!isRecord(g)) fail('gps is not an object')
    const t = numberArray(g.t_ms, 'gps.t_ms', null)
    nonDecreasing(t, 'gps.t_ms')
    const n = t.length
    const lat = numberArray(g.lat, 'gps.lat', n)
    const lon = numberArray(g.lon, 'gps.lon', n)
    for (let i = 0; i < n; i++) if (!isValidLatLon(lat[i], lon[i])) fail('gps has an invalid coordinate')
    const gps: GpsChannel = {
      t_ms: t,
      lat,
      lon,
      h_acc_m: numberArray(g.h_acc_m, 'gps.h_acc_m', n),
      segment: numberArray(g.segment, 'gps.segment', n),
    }
    nonDecreasing(gps.segment, 'gps.segment')
    const speed = nullableArray(g.speed_mps, 'gps.speed_mps', n)
    const altMsl = nullableArray(g.alt_msl_m, 'gps.alt_msl_m', n)
    const altEllipsoid = nullableArray(g.alt_ellipsoid_m, 'gps.alt_ellipsoid_m', n)
    if (speed) gps.speed_mps = speed
    if (altMsl) gps.alt_msl_m = altMsl
    if (altEllipsoid) gps.alt_ellipsoid_m = altEllipsoid
    const deviceDistance = nullableArray(g.distance_m, 'gps.distance_m', n)
    if (deviceDistance) gps.distance_m = deviceDistance
    channels.gps = gps
  }
  const baro = valueChannelFrom(ch.baro, 'baro')
  const heartRate = valueChannelFrom(ch.heart_rate, 'heart_rate')
  const cadence = valueChannelFrom(ch.cadence, 'cadence')
  if (baro) channels.baro = baro
  if (heartRate) channels.heart_rate = heartRate
  if (cadence) channels.cadence = cadence

  const pauses: PauseInterval[] = intervalList(value.pauses, 'pauses').map((p) => {
    const kind = p.kind
    if (kind !== 'manual' && kind !== 'auto') fail('pause has an invalid kind')
    return { startMs: p.startMs, endMs: p.endMs, kind }
  })
  const gaps: GapInterval[] = intervalList(value.gaps, 'gaps').map((gap) => {
    const reason = GAP_REASONS.find(r => r === gap.reason)
    if (reason === undefined) fail('gap has an invalid reason')
    return { startMs: gap.startMs, endMs: gap.endMs, reason }
  })

  const source = SOURCES.find(x => x === m.source)
  const platform = PLATFORMS.find(x => x === m.platform)
  const provider = PROVIDERS.find(x => x === m.provider)
  if (source === undefined || platform === undefined || provider === undefined) fail('meta has an invalid source, platform or provider')
  const engineVersion = m.engineVersion
  const endMs = m.endMs
  const rejectedFixes = m.rejectedFixes
  const movingTimeEstimated = m.movingTimeEstimated
  const medianAccuracyM = m.medianAccuracyM
  if (!isFiniteNumber(engineVersion) || !isFiniteNumber(endMs) || !isFiniteNumber(rejectedFixes)) fail('meta has invalid numbers')
  if (typeof movingTimeEstimated !== 'boolean') fail('meta.movingTimeEstimated is not a boolean')
  if (medianAccuracyM !== null && !isFiniteNumber(medianAccuracyM)) fail('meta.medianAccuracyM is invalid')

  return {
    version: 1,
    channels,
    pauses,
    gaps,
    meta: { source, platform, provider, engineVersion, endMs, movingTimeEstimated, rejectedFixes, medianAccuracyM },
  }
}

// ─── Bytes, gzip, base64 ──────────────────────────────────────────────────────

function hasCompression(): boolean {
  return typeof CompressionStream === 'function'
}

function hasDecompression(): boolean {
  return typeof DecompressionStream === 'function'
}

async function pipeThroughTransform(
  bytes: Uint8Array<ArrayBuffer>,
  transform: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = transform.writable.getWriter()
  const writing = writer.write(bytes).then(() => writer.close())
  writing.catch(() => { /* surfaced by the reader below */ })
  const reader = transform.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
  }
  await writing
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

export function base64ToBytes(data: string): Uint8Array<ArrayBuffer> {
  let binary: string
  try {
    binary = atob(data)
  } catch {
    throw new StreamDecodeError('stream data is not valid base64')
  }
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined
  if (!subtle) return null
  try {
    const digest = new Uint8Array(await subtle.digest('SHA-256', bytes))
    return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return null
  }
}

export interface EncodeOptions {
  /** Force the uncompressed encoding (tests, or to work around a platform bug). */
  compress?: boolean
}

export async function encodeActivityStream(stream: ActivityStreamV1, options: EncodeOptions = {}): Promise<EncodedStream> {
  const json = new TextEncoder().encode(JSON.stringify(stream))
  const sha256 = await sha256Hex(json)
  const compress = (options.compress ?? true) && hasCompression()
  const bytes = compress ? await pipeThroughTransform(json, new CompressionStream('gzip')) : json
  return {
    encoding: compress ? 'gzip-base64-json-v1' : 'base64-json-v1',
    data: bytesToBase64(bytes),
    sampleCount: streamSampleCount(stream),
    byteSize: bytes.byteLength,
    sha256,
  }
}

export async function decodeActivityStream(encoding: string, data: string): Promise<ActivityStreamV1> {
  let json: Uint8Array<ArrayBuffer>
  if (encoding === 'gzip-base64-json-v1') {
    if (!hasDecompression()) throw new StreamDecodeError('this device cannot decompress run data')
    try {
      json = await pipeThroughTransform(base64ToBytes(data), new DecompressionStream('gzip'))
    } catch (error) {
      if (error instanceof StreamDecodeError) throw error
      throw new StreamDecodeError('run data is corrupt (gzip)')
    }
  } else if (encoding === 'base64-json-v1') {
    json = base64ToBytes(data)
  } else {
    throw new StreamDecodeError(`unsupported stream encoding ${encoding}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  } catch {
    throw new StreamDecodeError('run data is corrupt (json)')
  }
  return validateActivityStream(parsed)
}

/** Engine version that produced a stream; lower than TRACK_ENGINE_VERSION means it can be re-processed. */
export function isStreamFromOlderEngine(stream: ActivityStreamV1): boolean {
  return stream.meta.engineVersion < TRACK_ENGINE_VERSION
}
