import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  StreamDecodeError, base64ToBytes, buildActivityStream, bytesToBase64, decodeActivityStream, encodeActivityStream,
  isStreamFromOlderEngine, streamSampleCount, streamToRawTrace, validateActivityStream,
} from './streamCodec'
import type { ActivityStreamV1 } from './streamCodec'
import { processTrack } from './trackProcessing'
import { syntheticRun } from './__fixtures__/syntheticTraces'

function sampleStream(): { stream: ActivityStreamV1; distanceM: number; movingMs: number } {
  const { trace } = syntheticRun({
    seed: 21, distanceKm: 2, hidden: [{ fromS: 200, toS: 230 }], manualPauses: [{ fromS: 400, toS: 430 }],
    heartRateBpm: 148, baroNoiseM: 0.3, climbM: 10,
  })
  const processed = processTrack(trace)
  return {
    stream: buildActivityStream(trace, processed, { source: 'phone', platform: 'web', provider: 'browser' }),
    distanceM: processed.summary.distanceM,
    movingMs: processed.summary.movingMs,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('buildActivityStream / streamToRawTrace', () => {
  it('stores accepted fixes, channels, pauses, gaps and meta', () => {
    const { stream } = sampleStream()
    const gps = stream.channels.gps
    expect(gps?.t_ms.length).toBeGreaterThan(500)
    expect(gps?.lat.length).toBe(gps?.t_ms.length)
    expect(gps?.speed_mps?.length).toBe(gps?.t_ms.length)
    expect(stream.channels.heart_rate?.values.length).toBeGreaterThan(500)
    expect(stream.channels.baro).toBeDefined()
    expect(stream.pauses.some(p => p.kind === 'manual')).toBe(true)
    expect(stream.gaps.some(g => g.reason === 'hidden_tab')).toBe(true)
    expect(stream.meta).toMatchObject({ source: 'phone', platform: 'web', provider: 'browser', engineVersion: 1 })
    expect(streamSampleCount(stream)).toBeGreaterThan(1500)
    expect(isStreamFromOlderEngine(stream)).toBe(false)
  })

  it('re-processes a stored stream to the same distance and moving time', () => {
    const { stream, distanceM, movingMs } = sampleStream()
    const again = processTrack(streamToRawTrace(stream))
    expect(Math.abs(again.summary.distanceM - distanceM) / distanceM).toBeLessThan(0.001)
    expect(Math.abs(again.summary.movingMs - movingMs)).toBeLessThan(2000)
    expect(again.gaps.some(g => g.reason === 'hidden_tab')).toBe(true)
  })
})

describe('encode / decode', () => {
  it('round-trips through gzip with a checksum', async () => {
    const { stream } = sampleStream()
    const encoded = await encodeActivityStream(stream)
    expect(encoded.encoding).toBe('gzip-base64-json-v1')
    expect(encoded.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(encoded.byteSize).toBeLessThan(JSON.stringify(stream).length / 2)
    expect(encoded.sampleCount).toBe(streamSampleCount(stream))
    const decoded = await decodeActivityStream(encoded.encoding, encoded.data)
    expect(decoded).toEqual(stream)
  })

  it('falls back to uncompressed storage when CompressionStream is missing', async () => {
    const { stream } = sampleStream()
    vi.stubGlobal('CompressionStream', undefined)
    const encoded = await encodeActivityStream(stream)
    expect(encoded.encoding).toBe('base64-json-v1')
    expect(await decodeActivityStream(encoded.encoding, encoded.data)).toEqual(stream)
  })

  it('reports gzip data it cannot decompress as a recoverable error', async () => {
    const { stream } = sampleStream()
    const encoded = await encodeActivityStream(stream)
    vi.stubGlobal('DecompressionStream', undefined)
    await expect(decodeActivityStream(encoded.encoding, encoded.data)).rejects.toBeInstanceOf(StreamDecodeError)
  })

  it('rejects corrupt data and unknown encodings', async () => {
    await expect(decodeActivityStream('gzip-base64-json-v1', bytesToBase64(new Uint8Array([1, 2, 3, 4]))))
      .rejects.toBeInstanceOf(StreamDecodeError)
    await expect(decodeActivityStream('base64-json-v1', '@@not-base64@@')).rejects.toBeInstanceOf(StreamDecodeError)
    await expect(decodeActivityStream('base64-json-v1', bytesToBase64(new TextEncoder().encode('{"version":1'))))
      .rejects.toBeInstanceOf(StreamDecodeError)
    await expect(decodeActivityStream('zstd-v9', '')).rejects.toBeInstanceOf(StreamDecodeError)
  })

  it('round-trips base64 for large inputs', () => {
    const bytes = new Uint8Array(100_000)
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 0xff
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes))
  })
})

/** Loosely typed view of a stream for corrupting it in tests. */
interface LooseStream {
  version: unknown
  channels: { gps: { lat: unknown[]; lon: unknown[]; t_ms: unknown[] } }
  pauses: { kind: unknown }[]
  gaps: { reason: unknown }[]
  meta: { source: unknown }
}

describe('validateActivityStream', () => {
  const valid = (): LooseStream => JSON.parse(JSON.stringify(sampleStream().stream))

  it('accepts a valid stream', () => {
    expect(() => validateActivityStream(valid())).not.toThrow()
  })

  const corruptions: [string, (s: LooseStream) => void][] = [
    ['wrong version', (s) => { s.version = 2 }],
    ['mismatched column length', (s) => { s.channels.gps.lat.pop() }],
    ['non-number sample', (s) => { s.channels.gps.lon[3] = 'x' }],
    ['out-of-order time', (s) => { s.channels.gps.t_ms[5] = -1 }],
    ['invalid coordinate', (s) => { s.channels.gps.lat[2] = 95 }],
    ['bad pause kind', (s) => { s.pauses[0].kind = 'coffee' }],
    ['bad gap reason', (s) => { s.gaps[0].reason = 'aliens' }],
    ['bad meta source', (s) => { s.meta.source = 'strava' }],
    ['missing channels', (s) => { Reflect.deleteProperty(s, 'channels') }],
  ]
  for (const [name, mutate] of corruptions) {
    it(`rejects ${name}`, () => {
      const s = valid()
      mutate(s)
      expect(() => validateActivityStream(s)).toThrow(StreamDecodeError)
    })
  }
})
