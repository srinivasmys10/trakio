import { describe, expect, it, vi } from 'vitest'
vi.mock('../../lib/supabase', () => ({ supabase: {}, supabaseUrl: 'https://project.supabase.co' }))
vi.mock('../../lib/auth', () => ({ getAuthUserId: vi.fn() }))
import { getRunningPlan, datedPlan } from '../../data/runningPlans'
import { logSummary, runHistory, totalKm } from './history'
import type { FreeRun } from '../../lib/running'

const plan = datedPlan(getRunningPlan('5k-8')!, '2026-12-21', '5k-8@2026-12-21')

function freeRun(ref: string, date: string, distanceM: number | null, durationS: number | null = null): FreeRun {
  return { id: Number(ref.replace(/\D/g, '')) || 1, ref, date, distanceM, durationS, notes: null }
}

describe('runHistory', () => {
  it('merges free runs and completed plan sessions, newest first', () => {
    const tuesday = plan.weeks[0].days[1]
    const thursday = plan.weeks[0].days[3]
    const history = runHistory(
      [freeRun('r1', '2026-12-20', 5000), freeRun('r2', '2026-12-26', 3000, 1200)],
      plan,
      new Set([tuesday.date, thursday.date]),
      new Map([[tuesday.date, { date: tuesday.date, distanceM: 6000, durationS: 1800, notes: 'Windy' }]]),
    )
    expect(history.map(entry => entry.date)).toEqual(['2026-12-26', thursday.date, tuesday.date, '2026-12-20'])
    expect(history[2]).toMatchObject({ title: tuesday.session.title, distanceM: 6000, notes: 'Windy', freeRun: null })
    expect(history[1]).toMatchObject({ distanceM: null, freeRun: null })
    expect(history[0].freeRun?.ref).toBe('r2')
    expect(totalKm(history)).toBe(14)
  })

  it('ignores rest days and works without a plan', () => {
    const restDay = plan.weeks[0].days.find(day => day.session.type === 'rest')!
    expect(runHistory([], plan, new Set([restDay.date]), new Map())).toEqual([])
    expect(runHistory([freeRun('r3', '2026-12-24', 4200)], null, new Set(), new Map())).toHaveLength(1)
  })
})

describe('logSummary', () => {
  it('formats distance, time and pace', () => {
    expect(logSummary({ distanceM: 5000, durationS: 1500, notes: null })).toBe('5 km · 25 min · 5:00/km')
    expect(logSummary({ distanceM: null, durationS: 1800, notes: null })).toBe('30 min')
    expect(logSummary({ distanceM: null, durationS: null, notes: 'x' })).toBe('')
  })
})
