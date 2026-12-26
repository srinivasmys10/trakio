import { describe, expect, it } from 'vitest'
import { anonymiseTrace, chooseLonOffset } from './tracePrivacy.mjs'
import { parseSpikeTrace } from '../../src/lib/running/spikeTrace'
import { processTrack } from '../../src/lib/running/trackProcessing'
import { syntheticRun } from '../../src/lib/running/__fixtures__/syntheticTraces'
import { toSpikeJsonl } from '../../src/lib/running/fieldTrace'

const sample = () => {
  const { trace } = syntheticRun({ seed: 7, distanceKm: 2, lat0: -33.87, lon0: 151.21 })
  const fixes = trace.fixes.map((f, i) => ({ ...f, wallMs: 1_798_000_000_000 + i * 1000 }))
  return toSpikeJsonl({ ...trace, fixes }, { sessionId: 'abcd-1234', startedAtWall: 1_798_000_000_000, device: 'Pixel 8' })
}

describe('anonymiseTrace', () => {
  it('moves the route but leaves the measured distance exactly the same', () => {
    const text = sample()
    const { text: out, stats } = anonymiseTrace(text, { random: () => 0.1 })
    const before = parseSpikeTrace(text).trace
    const after = parseSpikeTrace(out).trace
    expect(after.fixes).toHaveLength(before.fixes.length)
    expect(Math.abs(stats.lonOffsetDeg)).toBeGreaterThan(20)
    expect(Math.abs(after.fixes[0].lon - before.fixes[0].lon)).toBeGreaterThan(20)
    expect(after.fixes[0].lat).toBe(before.fixes[0].lat)
    const d0 = processTrack(before).summary.distanceM
    const d1 = processTrack(after).summary.distanceM
    expect(Math.abs(d1 - d0)).toBeLessThan(0.5)
  })

  it('moves wall-clock times to 2000 and drops the session id', () => {
    const { text } = anonymiseTrace(sample(), { lonOffsetDeg: 30 })
    const rows = text.trim().split('\n').map(l => JSON.parse(l))
    expect(rows[0].sessionId).toBeUndefined()
    expect(rows[0].startedAtWall).toBe(Date.UTC(2000, 0, 1))
    expect(rows[0].anonymised.lonOffsetDeg).toBe(30)
    const fix = rows.find(r => r.type === 'fix')
    expect(new Date(fix.wall).getUTCFullYear()).toBe(2000)
    expect(text).not.toContain('1798000')
  })

  it('optionally trims fixes near the start and finish', () => {
    const { stats } = anonymiseTrace(sample(), { lonOffsetDeg: 30, trimM: 200 })
    expect(stats.dropped).toBeGreaterThan(0)
  })

  it('never pushes a route across the antimeridian', () => {
    for (const r of [0, 0.5, 0.999]) {
      const off = chooseLonOffset(170, 171, () => r)
      expect(170 + off).toBeGreaterThan(-180)
      expect(171 + off).toBeLessThan(180)
    }
  })

  it('refuses a trace without fixes', () => {
    expect(() => anonymiseTrace('{"type":"header"}\n')).toThrow(/no fixes/)
  })

  it('drops device-identifying header fields and free-form row fields', () => {
    const text = [
      JSON.stringify({
        type: 'header', platform: 'android', mode: 'fused', provider: 'fused',
        device: 'Google Pixel 8', manufacturer: 'Google', model: 'Pixel 8', brand: 'google',
        androidRelease: '16', sdkInt: 36, sessionId: 'secret-session', serial: 'SERIAL123', ua: 'hidden',
      }),
      JSON.stringify({ type: 'fix', t_ms: 0, lat: -33.9, lon: 151.2, wall: 1_000_000, acc: 5 }),
      JSON.stringify({ type: 'fix', t_ms: 1_000, lat: -33.9001, lon: 151.2001, wall: 1_001_000, acc: 5, extraPii: 'x' }),
      JSON.stringify({ type: 'event', t_ms: 1_000, name: 'hidden', ua: 'Pixel 8', lat: -33.9, lon: 151.2 }),
      JSON.stringify({ type: 'custom', t_ms: 1_500, lat: -33.9, lon: 151.2 }),
    ].join('\n')
    const { text: out } = anonymiseTrace(text, { lonOffsetDeg: 30 })
    const rows = out.trim().split('\n').map(line => JSON.parse(line))
    expect(rows[0]).toEqual({
      type: 'header', platform: 'android', mode: 'fused', provider: 'fused',
      anonymised: { lonOffsetDeg: 30, trimM: 0, wallBase: '2000-01-01T00:00:00.000Z' },
    })
    expect(rows.map(r => r.type)).toEqual(['header', 'fix', 'fix', 'event'])
    expect(rows[1].extraPii).toBeUndefined()
    expect(rows[3]).toEqual({ type: 'event', t_ms: 1_000, name: 'hidden' })
    expect(out).not.toMatch(/Pixel|Google|google|16|36|secret|SERIAL|extraPii/)
  })

  it('treats missing and duplicate headers consistently', () => {
    const fixRows = [
      JSON.stringify({ type: 'fix', t_ms: 0, lat: -33.9, lon: 151.2 }),
      JSON.stringify({ type: 'fix', t_ms: 1000, lat: -33.9001, lon: 151.2001 }),
    ]
    const missing = anonymiseTrace(fixRows.join('\n'), { lonOffsetDeg: 30 })
    const missingRows = missing.text.trim().split('\n').map(line => JSON.parse(line))
    expect(missingRows.filter(r => r.type === 'header')).toEqual([
      { type: 'header', anonymised: { lonOffsetDeg: 30, trimM: 0, wallBase: '2000-01-01T00:00:00.000Z' } },
    ])
    expect(missingRows.filter(r => r.type === 'fix')).toHaveLength(2)

    const duplicate = [
      JSON.stringify({ type: 'header', platform: 'android', mode: 'fused' }),
      JSON.stringify({ type: 'header', platform: 'web', mode: 'browser' }),
      ...fixRows,
    ].join('\n')
    const duplicateRows = anonymiseTrace(duplicate, { lonOffsetDeg: 30 }).text.trim().split('\n').map(line => JSON.parse(line))
    expect(duplicateRows.filter(r => r.type === 'header')).toEqual([
      {
        type: 'header', platform: 'android', mode: 'fused',
        anonymised: { lonOffsetDeg: 30, trimM: 0, wallBase: '2000-01-01T00:00:00.000Z' },
      },
    ])
  })

  it('skips malformed fix rows instead of shifting invalid coordinates', () => {
    const text = [
      JSON.stringify({ type: 'fix', t_ms: 0, lat: -33.9, lon: 151.2 }),
      JSON.stringify({ type: 'fix', t_ms: 500, lat: 'bad', lon: 151.2 }),
      JSON.stringify({ type: 'fix', t_ms: 600, lat: null, lon: 151.2 }),
      JSON.stringify({ type: 'fix', t_ms: 700, lat: 95, lon: 151.2 }),
      JSON.stringify({ type: 'fix', t_ms: 1000, lat: -33.9001, lon: 151.2001 }),
    ].join('\n')
    const { text: out, stats } = anonymiseTrace(text, { lonOffsetDeg: 30 })
    const fixes = out.trim().split('\n').map(line => JSON.parse(line)).filter(r => r.type === 'fix')
    expect(fixes).toHaveLength(2)
    expect(fixes.every(f => Number.isFinite(f.lat) && Number.isFinite(f.lon))).toBe(true)
    expect(stats.fixes).toBe(2)
    expect(stats.badLines).toBe(3)
  })

  it('trims non-fix rows outside the kept time window', () => {
    const fixes = Array.from({ length: 11 }, (_, i) => JSON.stringify({
      type: 'fix', t_ms: i * 1000, wall: 1_000_000 + i * 1000, lat: 0, lon: i * 0.001,
    }))
    const text = [
      JSON.stringify({ type: 'header', platform: 'android', mode: 'fused' }),
      ...fixes.slice(0, 1),
      JSON.stringify({ type: 'baro', t_ms: 2_000, hPa: 1012 }),
      JSON.stringify({ type: 'event', t_ms: 0, name: 'hidden' }),
      ...fixes.slice(1, 5),
      JSON.stringify({ type: 'baro', t_ms: 5_000, hPa: 1011 }),
      JSON.stringify({ type: 'event', t_ms: 5_000, name: 'visible' }),
      ...fixes.slice(5),
      JSON.stringify({ type: 'event', t_ms: 10_000, name: 'stop' }),
    ].join('\n')
    const { text: out, stats } = anonymiseTrace(text, { lonOffsetDeg: 30, trimM: 250 })
    const rows = out.trim().split('\n').map(line => JSON.parse(line))
    expect(stats.dropped).toBe(6)
    expect(stats.fixes).toBe(5)
    expect(rows.filter(r => r.type === 'baro').map(r => r.hPa)).toEqual([1011])
    expect(rows.filter(r => r.type === 'event')).toEqual([
      { type: 'event', t_ms: 5_000, name: 'visible' },
      { type: 'event', t_ms: 7_000, name: 'stop' },
    ])
    expect(rows.filter(r => r.type === 'fix').map(r => r.t_ms)).toEqual([3_000, 4_000, 5_000, 6_000, 7_000])
  })

  it('validates the random source and keeps routes 20° away without crossing the antimeridian', () => {
    expect(() => chooseLonOffset(0, 10, () => 1)).toThrow(/\[0, 1\)/)
    expect(() => chooseLonOffset(0, 10, () => -0.1)).toThrow(/\[0, 1\)/)
    expect(() => chooseLonOffset(0, 10, () => Number.NaN)).toThrow(/\[0, 1\)/)
    const cases = [
      { min: 170, max: 171, r: 0.5 },
      { min: 170, max: 171, r: 0.9999 },
      { min: -150, max: 150, r: 0.5 },
      { min: -140, max: 160, r: 0.5 },
      { min: -179, max: 121, r: 0.5 },
    ]
    for (const { min, max, r } of cases) {
      const offset = chooseLonOffset(min, max, () => r)
      expect(Math.abs(offset)).toBeGreaterThanOrEqual(20)
      expect(min + offset).toBeGreaterThanOrEqual(-179)
      expect(max + offset).toBeLessThanOrEqual(179)
    }
  })
})
