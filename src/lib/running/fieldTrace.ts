import type { TrackEngineConfig } from './accuracyConstants'
import { parseSpikeTrace } from './spikeTrace'
import { processTrack } from './trackProcessing'
import type { RawTrace, TrackPlatform } from './trackTypes'

// ─── Field traces: real recordings as regression fixtures (pure; PLAN M6 T6) ─
// A field trace is a trimmed real recording in the spike JSONL format
// (spikes/README.md), as exported from the app's field-test diagnostics. Its
// manifest entry says what was run and what the answer should be, so every
// engine change is checked against real phones, not only synthetic traces.
// Targets default to PLAN §3.5.6.

export const ROUTE_KINDS = ['track', 'road', 'stationary', 'hilly', 'urban', 'trees', 'stop_start', 'other'] as const
export type RouteKind = (typeof ROUTE_KINDS)[number]

export interface FieldTraceEntry {
  /** File name in __fixtures__/field/. */
  file: string
  kind: RouteKind
  /** "Pixel 8 · Android 16", for the results table. */
  device: string
  platform: 'android' | 'web'
  /** Known distance (track laps × 400 m, measuring wheel, certified course); null when there is none. */
  referenceM: number | null
  /** Allowed distance error in percent; defaults to 2 (Android) or 3 (web). */
  tolerancePct?: number
  /** Stationary traces: allowed distance in metres; defaults to 20 (Android) or 30 (web). */
  maxDriftM?: number
  /** Hilly traces: elevation gain from the reference watch, and the allowed error (default 15%). */
  referenceElevationGainM?: number
  elevationTolerancePct?: number
  notes?: string
}

export interface FieldTraceResult {
  file: string
  kind: RouteKind
  device: string
  distanceM: number
  referenceM: number | null
  /** Signed, percent of the reference. */
  errorPct: number | null
  elevationGainM: number | null
  elevationErrorPct: number | null
  /** Share of recorded seconds with an accepted fix (pauses included). */
  coverage: number
  medianAccuracyM: number | null
  rejected: number
  gapCount: number
  /** Human-readable target misses; empty means pass. */
  failures: string[]
}

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d

export function defaultTolerancePct(platform: 'android' | 'web'): number {
  return platform === 'android' ? 2 : 3
}

export function defaultMaxDriftM(platform: 'android' | 'web'): number {
  return platform === 'android' ? 20 : 30
}

/** Checks a parsed manifest; throws with every problem listed. */
export function validateManifest(value: unknown): FieldTraceEntry[] {
  if (!Array.isArray(value)) throw new Error('manifest.json must be an array')
  const problems: string[] = []
  const out: FieldTraceEntry[] = []
  const seen = new Set<string>()
  value.forEach((raw: unknown, i) => {
    const e = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
    const where = `entry ${i}${typeof e.file === 'string' ? ` (${e.file})` : ''}`
    if (typeof e.file !== 'string' || !/^[\w.-]+\.jsonl$/.test(e.file)) problems.push(`${where}: file must be a .jsonl name`)
    else if (seen.has(e.file)) problems.push(`${where}: duplicate file`)
    else seen.add(e.file)
    if (!ROUTE_KINDS.includes(e.kind as RouteKind)) problems.push(`${where}: kind must be one of ${ROUTE_KINDS.join(', ')}`)
    if (e.platform !== 'android' && e.platform !== 'web') problems.push(`${where}: platform must be android or web`)
    if (typeof e.device !== 'string' || !e.device) problems.push(`${where}: device is required`)
    if (!(e.referenceM === null || (typeof e.referenceM === 'number' && e.referenceM >= 0))) problems.push(`${where}: referenceM must be a number or null`)
    if ((e.kind === 'track' || e.kind === 'road') && typeof e.referenceM !== 'number') {
      problems.push(`${where}: ${String(e.kind)} traces need a referenceM`)
    }
    out.push(e as unknown as FieldTraceEntry)
  })
  if (problems.length) throw new Error(`Invalid field trace manifest:\n- ${problems.join('\n- ')}`)
  return out
}

/** Seconds with at least one accepted fix ÷ recorded seconds. */
function coverageOf(pointsT: readonly number[], endMs: number): number {
  const seconds = Math.max(1, Math.floor(endMs / 1000))
  const covered = new Set(pointsT.map(t => Math.floor(t / 1000)))
  return Math.min(1, covered.size / seconds)
}

/** The trace a field file holds, labelled with the manifest's platform. */
export function fieldTraceToRaw(text: string, platform: TrackPlatform): RawTrace {
  const { trace } = parseSpikeTrace(text)
  return { ...trace, platform: trace.platform ?? platform }
}

export function evaluateFieldTrace(text: string, entry: FieldTraceEntry, config?: Partial<TrackEngineConfig>): FieldTraceResult {
  const trace = fieldTraceToRaw(text, entry.platform)
  if (trace.fixes.length === 0) throw new Error(`${entry.file}: no fixes`)
  const processed = processTrack(trace, config ? { config } : {})
  const s = processed.summary
  const failures: string[] = []
  const errorPct = entry.referenceM && entry.referenceM > 0 ? ((s.distanceM - entry.referenceM) / entry.referenceM) * 100 : null

  if (entry.kind === 'stationary') {
    const limit = entry.maxDriftM ?? defaultMaxDriftM(entry.platform)
    if (s.distanceM >= limit) failures.push(`drift ${round(s.distanceM)} m ≥ ${limit} m`)
  } else if (errorPct !== null) {
    const tol = entry.tolerancePct ?? defaultTolerancePct(entry.platform)
    if (Math.abs(errorPct) > tol) failures.push(`distance error ${round(errorPct, 2)}% outside ±${tol}%`)
  }
  let elevationErrorPct: number | null = null
  if (typeof entry.referenceElevationGainM === 'number' && entry.referenceElevationGainM > 0) {
    const gain = s.elevationGainM ?? 0
    elevationErrorPct = ((gain - entry.referenceElevationGainM) / entry.referenceElevationGainM) * 100
    const tol = entry.elevationTolerancePct ?? 15
    if (Math.abs(elevationErrorPct) > tol) failures.push(`elevation gain error ${round(elevationErrorPct)}% outside ±${tol}%`)
  }
  const r = s.gps.rejected
  return {
    file: entry.file,
    kind: entry.kind,
    device: entry.device,
    distanceM: round(s.distanceM),
    referenceM: entry.referenceM,
    errorPct: errorPct === null ? null : round(errorPct, 2),
    elevationGainM: s.elevationGainM === null ? null : round(s.elevationGainM),
    elevationErrorPct: elevationErrorPct === null ? null : round(elevationErrorPct),
    coverage: round(coverageOf(processed.points.map(p => p.tMs), s.elapsedMs), 3),
    medianAccuracyM: s.gps.medianAccuracyM === null ? null : round(s.gps.medianAccuracyM),
    rejected: r.invalid + r.time + r.mock + r.accuracy + r.jump,
    gapCount: s.gps.gapCount,
    failures,
  }
}

/** Writes a RawTrace in the spike JSONL format (tests, and turning synthetic traces into fixtures). */
export function toSpikeJsonl(trace: RawTrace, header: Record<string, unknown> = {}): string {
  const lines: { t: number; s: string }[] = []
  for (const f of trace.fixes) {
    const o: Record<string, unknown> = { type: 'fix', t_ms: f.tMs, lat: f.lat, lon: f.lon }
    if (f.wallMs !== undefined) o.wall = f.wallMs
    if (f.accM !== undefined) o.acc = f.accM
    if (f.speedMps !== undefined) o.speed = f.speedMps
    if (f.bearingDeg !== undefined) o.bearing = f.bearingDeg
    if (f.altMslM !== undefined) o.alt = f.altMslM
    if (f.altEllipsoidM !== undefined) o.altEllipsoid = f.altEllipsoidM
    if (f.mock) o.mock = true
    lines.push({ t: f.tMs, s: JSON.stringify(o) })
  }
  for (const b of trace.baroRelAltM ?? []) {
    // Inverse of pressureAltitudeM around a 1013.25 hPa reference.
    const hPa = 1013.25 * (1 - b.value / 44330) ** 5.255
    lines.push({ t: b.tMs, s: JSON.stringify({ type: 'baro', t_ms: b.tMs, hPa: Math.round(hPa * 1000) / 1000 }) })
  }
  for (const i of trace.interruptions ?? []) {
    if (i.reason !== 'hidden_tab') continue
    lines.push({ t: i.startMs, s: JSON.stringify({ type: 'event', t_ms: i.startMs, name: 'hidden' }) })
    lines.push({ t: i.endMs, s: JSON.stringify({ type: 'event', t_ms: i.endMs, name: 'visible' }) })
  }
  lines.sort((a, b) => a.t - b.t)
  const end = trace.endMs ?? (trace.fixes.length ? trace.fixes[trace.fixes.length - 1].tMs : 0)
  const head = JSON.stringify({ type: 'header', platform: trace.platform ?? 'android', mode: trace.provider ?? 'fused', ...header })
  return [head, ...lines.map(l => l.s), JSON.stringify({ type: 'event', t_ms: end, name: 'stop' })].join('\n') + '\n'
}
