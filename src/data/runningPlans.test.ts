import { describe, expect, it } from 'vitest'
import { MARATHON_PLAN, PLAN_START_DATE } from './marathonPlan'
import {
  LEGACY_MARATHON_ID, RUNNING_PLANS, datedPlan, getRunningPlan, mondayOnOrBefore, progressKeyFor, startOptions,
} from './runningPlans'

const START = '2026-12-28' // a Monday

function weekday(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return (new Date(y, m - 1, d).getDay() + 6) % 7 // 0 = Monday
}

describe('running plan catalogue', () => {
  it('has the five prebuilt plans with unique ids', () => {
    expect(RUNNING_PLANS.map(plan => plan.id)).toEqual(['base-8', '5k-8', '10k-10', 'half-12', 'sub-3-30'])
    expect(getRunningPlan('half-12')?.weeks).toBe(12)
    expect(getRunningPlan('nope')).toBeNull()
    expect(getRunningPlan(null)).toBeNull()
  })

  it.each(RUNNING_PLANS.map(plan => [plan.id, plan] as const))('%s builds full Monday–Sunday weeks', (_id, plan) => {
    const weeks = plan.build(START)
    expect(weeks).toHaveLength(plan.weeks)
    weeks.forEach((week, i) => {
      expect(week.weekNum).toBe(i + 1)
      expect(week.days).toHaveLength(7)
      expect(weekday(week.days[0].date)).toBe(0)
      expect(week.days.some(day => day.session.type !== 'rest')).toBe(true)
    })
    const dates = weeks.flatMap(week => week.days.map(day => day.date))
    expect(new Set(dates).size).toBe(plan.weeks * 7)
    expect(dates[0]).toBe(START)
  })

  it('ends race plans with a race on the last Sunday', () => {
    for (const plan of RUNNING_PLANS.filter(p => p.hasRace)) {
      const weeks = plan.build(START)
      const last = weeks[weeks.length - 1].days[6]
      expect(last.session.type, plan.id).toBe('race')
      expect(datedPlan(plan, START, plan.id).raceDate).toBe(last.date)
    }
    expect(getRunningPlan('base-8')?.hasRace).toBe(false)
  })

  it('keeps the original sub-3:30 plan unchanged on its original dates', () => {
    const plan = getRunningPlan(LEGACY_MARATHON_ID)
    expect(plan?.build(PLAN_START_DATE)).toEqual(MARATHON_PLAN)
  })

  it('does not name the original race date when the marathon starts later', () => {
    const weeks = getRunningPlan(LEGACY_MARATHON_ID)!.build(START)
    expect(weeks[25].focus).not.toMatch(/2027/)
  })
})

describe('progress keys and start dates', () => {
  it('keeps the legacy key only for the original marathon dates', () => {
    expect(progressKeyFor('sub-3-30', PLAN_START_DATE)).toBe('sub-3-30')
    expect(progressKeyFor('sub-3-30', START)).toBe('sub-3-30@2026-12-28')
    expect(progressKeyFor('5k-8', START)).toBe('5k-8@2026-12-28')
    expect(progressKeyFor('half-12', '2026-12-21').length).toBeLessThanOrEqual(64)
  })

  it('finds the Monday on or before a date', () => {
    expect(mondayOnOrBefore('2026-12-24')).toBe('2026-12-21')
    expect(mondayOnOrBefore('2026-12-21')).toBe('2026-12-21')
    expect(mondayOnOrBefore('2027-01-03')).toBe('2026-12-28')
  })

  it('offers this week and next week', () => {
    expect(startOptions('2026-12-24')).toEqual({ thisWeek: '2026-12-21', nextWeek: '2026-12-28' })
  })

  it('dates a plan under its progress key', () => {
    const template = getRunningPlan('10k-10')!
    const plan = datedPlan(template, START, '10k-10@2026-12-28')
    expect(plan.id).toBe('10k-10@2026-12-28')
    expect(plan.name).toBe('10K Strong')
    expect(plan.startDate).toBe(START)
  })
})
