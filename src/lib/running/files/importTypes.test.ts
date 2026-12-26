import { describe, expect, it } from 'vitest'
import { finishImport, ImportError } from './importTypes'

const base = {
  format: 'gpx' as const,
  pauses: [],
  totalDistanceM: null,
  caloriesKcal: null,
  title: null,
  notes: null,
  note: null,
}

describe('finishImport', () => {
  it('handles very large sample arrays without spreading them into Math.max/min', () => {
    const n = 200_000
    const positions = Array.from({ length: n }, (_, i) => ({ wallMs: 1_000_000 + i, lat: -33.9, lon: 151.2 }))
    const run = finishImport({ ...base, positions, heartRate: [], cadence: [], startWall: null, endWall: null })
    expect(run.fixes).toHaveLength(n)
    expect(run.endMs).toBe(n - 1)
  })

  it('falls back to the earliest sample when startWall is not finite', () => {
    const run = finishImport({
      ...base,
      positions: [
        { wallMs: 2_000, lat: -33.9, lon: 151.2 },
        { wallMs: 1_000, lat: -33.9, lon: 151.21 },
      ],
      heartRate: [],
      cadence: [],
      startWall: Number.NaN,
      endWall: 5_000,
    })
    expect(run.startedAtWall).toBe(1_000)
    expect(run.fixes.map(f => f.tMs)).toEqual([0, 1_000])
    expect(run.endMs).toBe(4_000)
  })

  it('still rejects files with no valid timestamps', () => {
    expect(() => finishImport({
      ...base,
      positions: [{ wallMs: Number.NaN, lat: -33.9, lon: 151.2 }],
      heartRate: [],
      cadence: [],
      startWall: Number.NaN,
      endWall: null,
    })).toThrow(ImportError)
  })

  it('includes heart-rate and cadence samples when computing the end time', () => {
    const run = finishImport({
      ...base,
      positions: [{ wallMs: 1_000, lat: -33.9, lon: 151.2 }, { wallMs: 2_000, lat: -33.9, lon: 151.21 }],
      heartRate: [{ wallMs: 5_000, value: 150 }],
      cadence: [{ wallMs: 6_000, value: 170 }],
      startWall: 1_000,
      endWall: null,
    })
    expect(run.endMs).toBe(5_000)
  })
})
