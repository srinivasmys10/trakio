import { describe, expect, it } from 'vitest'
import { datedPlan, getRunningPlan } from '../../data/runningPlans'
import { comparePlan, plannedByWeek } from './planVsActual'
import { runningStats } from './stats'
import type { RunEntry } from './history'

const TODAY = '2026-12-24' // Thursday
// 5K plan started three weeks ago, so weeks 1–3 are in the past and week 4 is this week.
const plan = datedPlan(getRunningPlan('5k-8')!, '2026-11-30', '5k-8@2026-11-30')

function run(date: string, km: number): RunEntry {
  return { key: `f:${date}:${km}`, date, title: 'Run', activityType: 'run', distanceM: km * 1000, durationS: null, notes: null, freeRun: null }
}

function sessionKm(weekIndex: number, onOrBefore = '9999-12-31'): number {
  return plan.weeks[weekIndex].days
    .filter(day => day.session.type !== 'rest' && day.date <= onOrBefore)
    .reduce((sum, day) => sum + Math.round((day.session.km ?? 0) * 1000), 0)
}

describe('plannedByWeek', () => {
  it('sums session distance per week and what is due by today', () => {
    const byWeek = plannedByWeek(plan, TODAY)
    expect(byWeek.size).toBe(8)
    expect(byWeek.get('2026-11-30')).toEqual({ weekStart: '2026-11-30', plannedM: sessionKm(0), dueM: sessionKm(0) })
    const now = byWeek.get('2026-12-21')!
    expect(now.plannedM).toBe(sessionKm(3))
    expect(now.dueM).toBe(sessionKm(3, TODAY))
    expect(now.dueM).toBeLessThan(now.plannedM)
    expect(byWeek.get('2027-01-11')?.dueM).toBe(0) // future week
  })
})

describe('comparePlan', () => {
  const history = [
    run('2026-12-01', sessionKm(0) / 1000),          // week 1: hit plan exactly
    run('2026-12-09', (sessionKm(1) * 0.5) / 1000),  // week 2: half
    run('2026-12-16', sessionKm(2) / 1000),          // week 3: hit
    run('2026-11-25', 7),                            // before the plan: not compared
  ]

  it('lines plan weeks up with chart weeks and totals them', () => {
    const stats = runningStats(history, TODAY, 12)
    const result = comparePlan(stats.weeks, plan, TODAY)!
    expect(result.weeks).toHaveLength(12)
    expect(result.weeks.slice(0, 8).every(entry => entry === null)).toBe(true) // before 30 Nov
    expect(result.weeks[8]?.weekStart).toBe('2026-11-30')
    expect(result.plannedM).toBe(sessionKm(0) + sessionKm(1) + sessionKm(2) + sessionKm(3))
    expect(result.dueM).toBe(sessionKm(0) + sessionKm(1) + sessionKm(2) + sessionKm(3, TODAY))
    expect(result.actualM).toBe(sessionKm(0) + sessionKm(1) * 0.5 + sessionKm(2))
    expect(result.pctOfDue).toBe(Math.round((result.actualM / result.dueM) * 100))
    expect(result.weeksFinished).toBe(3)
    expect(result.weeksOnTarget).toBe(2)
    expect(result.thisWeek?.weekStart).toBe('2026-12-21')
  })

  it('only counts plan weeks inside the chosen range', () => {
    const result = comparePlan(runningStats(history, TODAY, 4).weeks, plan, TODAY)!
    expect(result.weeks.map(entry => entry?.weekStart)).toEqual(['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'])
  })

  it('is null with no plan, or when no chart week is in the plan', () => {
    const stats = runningStats(history, TODAY, 4)
    expect(comparePlan(stats.weeks, null, TODAY)).toBeNull()
    const future = datedPlan(getRunningPlan('10k-10')!, '2026-12-28', '10k-10@2026-12-28')
    expect(comparePlan(stats.weeks, future, TODAY)).toBeNull()
  })

  it('reports nothing due when the plan starts this week but no session has come up yet', () => {
    const startsToday = datedPlan(getRunningPlan('base-8')!, '2026-12-21', 'base-8@2026-12-21')
    const result = comparePlan(runningStats([], '2026-12-21', 4).weeks, startsToday, '2026-12-21')!
    expect(result.dueM).toBe(0)
    expect(result.pctOfDue).toBeNull()
  })
})
