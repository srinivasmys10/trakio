import { describe, expect, it } from 'vitest'
import { syntheticRun } from './__fixtures__/syntheticTraces'
import { processTrack } from './trackProcessing'
import type { TrackPoint } from './trackTypes'
import { bestEfforts, effortRank, effortTimes, personalRecords } from './bestEfforts'

const pt = (tS: number, m: number): TrackPoint => ({ tMs: tS * 1000, lat: 0, lon: 0, smoothLat: 0, smoothLon: 0, accM: 5, segment: 0, distanceM: m, lowQuality: false })

describe('bestEfforts', () => {
  it('finds the fastest window, interpolating between points', () => {
    // 1 km at 5:00/km, then 1 km at 4:00/km, then 1 km at 5:00/km.
    const pts = [pt(0, 0), pt(300, 1000), pt(540, 2000), pt(840, 3000)]
    const e = bestEfforts(pts)
    expect(e.map(x => x.id)).toEqual(['400m', '1k', '1mi'])
    expect(e.find(x => x.id === '1k')).toMatchObject({ timeMs: 240_000, startM: 1000 })
    expect(e.find(x => x.id === '400m')?.timeMs).toBe(96_000)
    // 1 mile: the 4:00 km plus 609 m at 5:00/km.
    expect(e.find(x => x.id === '1mi')?.timeMs).toBeCloseTo(240_000 + 609.344 * 0.3 * 1000, -2)
  })

  it('doesn’t count pauses or GPS gaps', () => {
    const pts = [pt(0, 0), pt(150, 500), pt(450, 500), pt(600, 1000)]
    const e = bestEfforts(pts, [{ startMs: 150_000, endMs: 450_000, kind: 'manual' }])
    expect(e.find(x => x.id === '1k')?.timeMs).toBe(300_000)
  })

  it('works on a real processed run and skips distances it didn’t cover', () => {
    const { trace } = syntheticRun({ seed: 9, distanceKm: 5.3, speedMps: 3.3 })
    const p = processTrack(trace)
    const e = bestEfforts(p.points, p.pauses, p.gaps)
    expect(e.map(x => x.id)).toEqual(['400m', '1k', '1mi', '5k'])
    const k5 = e.find(x => x.id === '5k')?.timeMs ?? 0
    expect(k5 / 1000).toBeGreaterThan(5000 / 3.3 * 0.95)
    expect(k5 / 1000).toBeLessThan(5000 / 3.3 * 1.05)
    expect(bestEfforts([])).toEqual([])
  })
})

describe('effortRank', () => {
  it('ranks against other runs', () => {
    const others = [{ '1k': 250_000 }, { '1k': 260_000 }, { '5k': 1_500_000 }]
    expect(effortRank('1k', 240_000, others)).toBe(1)
    expect(effortRank('1k', 255_000, others)).toBe(2)
    expect(effortRank('1k', 270_000, others)).toBe(3)
    expect(effortRank('5k', 1_600_000, others)).toBe(2)
    expect(effortTimes([{ id: '1k', label: '1 km', meters: 1000, timeMs: 5, startM: 0 }])).toEqual({ '1k': 5 })
  })
})

describe('personalRecords', () => {
  it('lists the distances each run holds the record for', () => {
    const prs = personalRecords({ a: { '1k': 240_000, '5k': 1_400_000 }, b: { '1k': 250_000, '5k': 1_350_000 }, c: { '400m': 90_000 } })
    expect(prs.get('a')).toEqual(['1 km'])
    expect(prs.get('b')).toEqual(['5 km'])
    expect(prs.get('c')).toEqual(['400 m'])
    expect(personalRecords({}).size).toBe(0)
  })
})
