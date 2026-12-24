import { describe, expect, it } from 'vitest'
import {
  checkInProgress, checkInStorageKey, completeCheckIn, computeReadiness, exerciseDemand, loadFactors,
  readCheckIn, recentTrainingDays, recoveryTier, removeCheckIn, runStress, suggestRebalance, writeCheckIn,
  type GaugeCheckIn, type GaugeStorage,
} from './model'

class MemoryStorage implements GaugeStorage {
  private map = new Map<string, string>()
  getItem(key: string) { return this.map.get(key) ?? null }
  setItem(key: string, value: string) { this.map.set(key, value) }
  removeItem(key: string) { this.map.delete(key) }
}

describe('Gauge recovery model', () => {
  it('counts active training days in the previous lookback window', () => {
    const days = [
      { date: '2026-06-08', count: 2 },
      { date: '2026-06-09', count: 0 },
      { date: '2026-06-10', count: 4 },
      { date: '2026-06-11', count: 1 },
      { date: '2026-06-07', count: 3 },
    ]
    expect(recentTrainingDays(days, '2026-06-11')).toBe(2)
    expect(recentTrainingDays(days, '2026-06-11', 5)).toBe(3)
    expect(recentTrainingDays([], '2026-06-11')).toBe(0)
  })

  it('turns recent days and planned sets into bounded load factors', () => {
    expect(loadFactors(0, 0)).toEqual({ recentActiveDays: 0, plannedSets: 0, strain: 0 })
    expect(loadFactors(2, 12)).toEqual({ recentActiveDays: 2, plannedSets: 12, strain: 10 })
    expect(loadFactors(9, 200).recentActiveDays).toBe(7)
    expect(loadFactors(7, 200).strain).toBe(24)
  })

  it('scores complete check-ins into proceed/trim/swap/rest verdicts', () => {
    expect(computeReadiness(null, loadFactors(0, 0))).toBeNull()
    const strong = computeReadiness({ date: '2026-06-11', sleep: 3, energy: 3, freshness: 3 }, loadFactors(0, 0))
    expect(strong?.key).toBe('proceed')
    expect(strong?.score).toBe(90)
    const trim = computeReadiness({ date: '2026-06-11', sleep: 2, energy: 2, freshness: 2 }, loadFactors(0, 0))
    expect(trim?.key).toBe('trim')
    expect(trim?.score).toBe(60)
    const swap = computeReadiness({ date: '2026-06-11', sleep: 1, energy: 1, freshness: 1 }, loadFactors(0, 0))
    expect(swap?.key).toBe('swap')
    expect(swap?.score).toBe(30)
    const rest = computeReadiness({ date: '2026-06-11', sleep: 1, energy: 1, freshness: 1 }, loadFactors(1, 10))
    expect(rest?.key).toBe('rest')
    expect(rest?.score).toBeLessThan(30)
    expect(strong?.tone).toBe('green')
    expect(swap?.tone).toBe('coral')
  })

  it('validates drafts and tracks check-in progress', () => {
    expect(completeCheckIn({ sleep: 2 }, '2026-06-11')).toBeNull()
    expect(checkInProgress({ sleep: 2 })).toBe(1)
    expect(checkInProgress({ sleep: 2, energy: 1, freshness: 3 })).toBe(3)
    const complete = completeCheckIn({ sleep: 2, energy: 1, freshness: 3 }, '2026-06-11')
    expect(complete).toEqual({ date: '2026-06-11', sleep: 2, energy: 1, freshness: 3 })
  })

  it('round-trips check-ins in device storage and ignores bad payloads', () => {
    const storage = new MemoryStorage()
    const checkIn: GaugeCheckIn = { date: '2026-06-11', sleep: 3, energy: 2, freshness: 1 }
    expect(readCheckIn(storage, 'user-1', '2026-06-11')).toBeNull()
    writeCheckIn(storage, 'user-1', checkIn)
    expect(storage.getItem(checkInStorageKey('user-1', '2026-06-11'))).toBeTruthy()
    expect(readCheckIn(storage, 'user-1', '2026-06-11')).toEqual(checkIn)
    expect(readCheckIn(storage, 'user-2', '2026-06-11')).toBeNull()
    expect(readCheckIn(storage, 'user-1', '2026-06-12')).toBeNull()
    storage.setItem(checkInStorageKey('user-1', '2026-06-12'), '{"date":"2026-06-12","sleep":8}')
    expect(readCheckIn(storage, 'user-1', '2026-06-12')).toBeNull()
    storage.setItem(checkInStorageKey('user-1', '2026-06-13'), 'not json')
    expect(readCheckIn(storage, 'user-1', '2026-06-13')).toBeNull()
    removeCheckIn(storage, 'user-1', '2026-06-11')
    expect(readCheckIn(storage, 'user-1', '2026-06-11')).toBeNull()
    expect(readCheckIn(null, 'user-1', '2026-06-11')).toBeNull()
  })

  it('sorts exercises onto shelves by demand and verdict', () => {
    const stretch = { exerciseType: 'flexibility' as const, muscles: ['hamstrings'] as const }
    const press = { exerciseType: 'upper_body' as const, muscles: ['chest'] as const }
    const squat = { exerciseType: 'lower_body' as const, muscles: ['quads'] as const }
    const core = { exerciseType: 'upper_body' as const, muscles: ['core'] as const }
    expect(exerciseDemand(stretch)).toBe('low')
    expect(exerciseDemand(core)).toBe('medium')
    expect(exerciseDemand(press)).toBe('high')
    expect(recoveryTier(press, null)).toBe('ready')
    expect(recoveryTier(press, 'proceed')).toBe('ready')
    expect(recoveryTier(stretch, 'trim')).toBe('ready')
    expect(recoveryTier(press, 'trim')).toBe('light')
    expect(recoveryTier(stretch, 'swap')).toBe('ready')
    expect(recoveryTier(core, 'swap')).toBe('light')
    expect(recoveryTier(squat, 'swap')).toBe('park')
    expect(recoveryTier(stretch, 'rest')).toBe('ready')
    expect(recoveryTier(core, 'rest')).toBe('park')
  })

  it('suggests a gentle rebalance only when open days differ by two sets', () => {
    const day = (date: string, weekday: string, sets: number, complete = false) => ({ date, weekday, sets, complete })
    expect(suggestRebalance([])).toBeNull()
    expect(suggestRebalance([day('2026-06-08', 'Mon', 4), day('2026-06-09', 'Tue', 3)])).toBeNull()
    const suggestion = suggestRebalance([
      day('2026-06-08', 'Mon', 10),
      day('2026-06-09', 'Tue', 2),
      day('2026-06-10', 'Wed', 9, true),
      day('2026-06-11', 'Thu', 4),
    ])
    expect(suggestion).toMatchObject({
      fromDate: '2026-06-08', toDate: '2026-06-09', fromSets: 10, toSets: 2, difference: 8,
    })
    expect(suggestRebalance([
      day('2026-06-08', 'Mon', 10, true),
      day('2026-06-09', 'Tue', 4),
      day('2026-06-10', 'Wed', 1),
    ])).toMatchObject({ fromDate: '2026-06-09', toDate: '2026-06-10' })
  })

  it('reads run stress from distance, pace and run count', () => {
    expect(runStress([])).toMatchObject({ score: 0, level: 'low', runs: 0, km: 0 })
    const easy = runStress([{ distanceM: 5000, durationS: 1800 }])
    const fast = runStress([{ distanceM: 5000, durationS: 1200 }])
    expect(easy.score).toBeGreaterThan(0)
    expect(fast.score).toBeGreaterThan(easy.score)
    expect(easy.level).toBe('low')
    const big = runStress([
      { distanceM: 18000, durationS: 5400 },
      { distanceM: 12000, durationS: 3600 },
      { distanceM: 10000, durationS: 2700 },
      { distanceM: 6000, durationS: 1500 },
    ])
    expect(big.km).toBeCloseTo(46)
    expect(big.longestKm).toBeCloseTo(18)
    expect(big.level).toBe('overloaded')
    expect(big.score).toBeGreaterThan(75)
    expect(big.tone).toBe('red')
    expect(runStress([{ durationS: 3600, distanceM: null }]).score).toBeGreaterThan(0)
  })
})
