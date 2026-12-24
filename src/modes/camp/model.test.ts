import { describe, expect, it } from 'vitest'
import {
  CAMP_BASE_ALT, CAMP_METRES_PER_SET, areaPath, campDayStats, campProfile, campWeekTotals, formatMetres, gearKind,
  linePath, type CampDayLike,
} from './model'

const day = (sets: number[], done: boolean[], complete = false): CampDayLike => ({
  slots: sets.map((s, i) => ({ sets: s, done: Boolean(done[i]) })),
  complete,
})

describe('Camp Eight elevation model', () => {
  it('turns planned sets into altitude and done sets into climbed height', () => {
    const stats = campDayStats(day([3, 4], [true, false]), 2)
    expect(stats.name).toBe('Pine Terrace')
    expect(stats.plannedSets).toBe(7)
    expect(stats.doneSets).toBe(3)
    expect(stats.altitude).toBe(CAMP_BASE_ALT + 7 * CAMP_METRES_PER_SET)
    expect(stats.reached).toBe(CAMP_BASE_ALT + 3 * CAMP_METRES_PER_SET)
    expect(stats.pct).toBe(50)
    expect(stats.complete).toBe(false)
    expect(stats.hasPlan).toBe(true)
  })

  it('marks a rest day as open and clear, and a done day as complete', () => {
    const rest = campDayStats(day([], []), 0)
    expect(rest.hasPlan).toBe(false)
    expect(rest.pct).toBe(0)
    expect(rest.complete).toBe(false)
    expect(campDayStats(day([2], [true]), 0).complete).toBe(true)
    expect(campDayStats(day([2], [false], true), 0).complete).toBe(true)
  })

  it('sums week totals and summits', () => {
    const week = campWeekTotals([
      day([3], [true], true),
      day([2, 2], [true, true]),
      day([], []),
    ])
    expect(week.plannedSets).toBe(7)
    expect(week.doneSets).toBe(7)
    expect(week.gained).toBe(7 * CAMP_METRES_PER_SET)
    expect(week.summits).toBe(2)
    expect(week.pct).toBe(100)
  })

  it('plots seven profile points with higher loads sitting higher on the ridge', () => {
    const days = [day([2], []), day([6], []), day([3, 1], [true, false])]
    const points = campProfile(days, 720, 240)
    expect(points).toHaveLength(3)
    expect(points[0].x).toBeLessThan(points[1].x)
    expect(points[1].x).toBeLessThan(points[2].x)
    expect(points[1].yPlanned).toBeLessThan(points[0].yPlanned)
    for (const point of points) {
      expect(point.yPlanned).toBeGreaterThanOrEqual(0)
      expect(point.yPlanned).toBeLessThanOrEqual(240)
      expect(point.yReached).toBeGreaterThanOrEqual(point.yPlanned)
    }
    expect(linePath(points.map(p => ({ x: p.x, y: p.yPlanned })))).toContain('M')
    expect(areaPath(points.map(p => ({ x: p.x, y: p.yPlanned })), 224)).toContain('Z')
    expect(campProfile([])).toEqual([])
    expect(formatMetres(1234.4)).toBe('1,234 m')
  })

  it('assigns deterministic gear to an exercise', () => {
    const ex = { id: 42, exerciseType: 'lower_body' as const, muscles: ['quads'] as const }
    const first = gearKind(ex)
    expect(first).toBe(gearKind({ ...ex }))
    expect(['boot', 'axe', 'rope']).toContain(first)
    expect(gearKind({ id: 12, exerciseType: 'cardio' })).toBe('flask')
  })
})
