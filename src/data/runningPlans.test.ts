import { describe, expect, it } from 'vitest'
import { MARATHON_PLAN, PLAN_START_DATE, weekKm } from './marathonPlan'
import {
  LEGACY_MARATHON_ID, RUNNING_PLANS, datedPlan, getRunningPlan, isMonday, mondayOnOrBefore, planEndDate,
  progressKeyFor, resolveStart, startBounds, startForEndDate, startOptions, validateStart,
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

describe('weekly distance', () => {
  it('is the sum of each week’s session distances for every plan', () => {
    for (const plan of RUNNING_PLANS) {
      for (const week of plan.build(START)) {
        const sum = week.days.reduce((total, day) => total + (day.session.km ?? 0), 0)
        expect(week.weeklyKm, `${plan.id} week ${week.weekNum}`).toBeCloseTo(sum, 1)
      }
    }
  })

  it('matches the sessions in the sub-3:30 plan', () => {
    expect(MARATHON_PLAN[0].weeklyKm).toBe(44)
    expect(MARATHON_PLAN[13].weeklyKm).toBe(95)
    expect(MARATHON_PLAN[24].weeklyKm).toBe(20)
    expect(MARATHON_PLAN[25].weeklyKm).toBe(51.2) // includes the 42.2 km race
  })

  it('rounds to one decimal', () => {
    expect(weekKm([{ km: 3.26 }, { km: 4.1 }, {}])).toBe(7.4)
    expect(weekKm([])).toBe(0)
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

describe('choosing a start date', () => {
  const TODAY = '2026-12-24' // Thursday
  const fiveK = getRunningPlan('5k-8')!
  const base = getRunningPlan('base-8')!
  const marathon = getRunningPlan(LEGACY_MARATHON_ID)!

  it('knows Mondays and plan end dates', () => {
    expect(isMonday('2026-12-28')).toBe(true)
    expect(isMonday('2026-12-27')).toBe(false)
    expect(isMonday('2026-02-30')).toBe(false)
    expect(planEndDate(fiveK, '2026-12-28')).toBe('2027-02-21') // Sunday of week 8
    expect(planEndDate(marathon, PLAN_START_DATE)).toBe('2027-04-04')
  })

  it('works back from a race date to the Monday that puts race day in that week', () => {
    expect(startForEndDate(marathon, '2027-04-04')).toBe(PLAN_START_DATE)
    expect(startForEndDate(fiveK, '2027-02-21')).toBe('2026-12-28')
    // A Saturday race: the plan's Sunday race session is the next day, same week.
    expect(startForEndDate(fiveK, '2027-02-20')).toBe('2026-12-28')
  })

  it('limits starts to the last 26 weeks and the next year', () => {
    expect(startBounds(TODAY)).toEqual({ earliest: '2026-06-22', latest: '2027-12-20' })
    expect(validateStart(fiveK, '2026-12-28', TODAY)).toBeNull()
    expect(validateStart(fiveK, '2026-12-29', TODAY)).toBe('Plans start on a Monday.')
    expect(validateStart(marathon, '2026-06-15', TODAY)).toMatch(/last 26 weeks/)
    expect(validateStart(fiveK, '2027-12-27', TODAY)).toMatch(/next year/)
    // 8-week plan started 9 weeks ago is already over.
    expect(validateStart(fiveK, '2026-10-19', TODAY)).toMatch(/already be over/)
    expect(validateStart(marathon, PLAN_START_DATE, TODAY)).toBeNull()
  })

  it('moves a start date back to its Monday and says so', () => {
    const choice = resolveStart(fiveK, 'start', '2026-12-31', TODAY)
    expect(choice).toMatchObject({ startDate: '2026-12-28', endDate: '2027-02-21', error: null })
    expect(choice.note).toMatch(/Monday before/)
    expect(resolveStart(fiveK, 'start', '2026-12-28', TODAY).note).toBeNull()
  })

  it('resolves a race date and notes a non-Sunday race', () => {
    expect(resolveStart(marathon, 'race', '2027-04-04', TODAY)).toMatchObject({ startDate: PLAN_START_DATE, note: expect.stringMatching(/unticked/) })
    const saturday = resolveStart(fiveK, 'race', '2027-02-20', TODAY)
    expect(saturday).toMatchObject({ startDate: '2026-12-28', endDate: '2027-02-21' })
    expect(saturday.note).toMatch(/race session is on a Sunday/)
    expect(resolveStart(base, 'race', '2027-02-17', TODAY).note).toMatch(/finish on a Sunday/)
  })

  it('reconnects the original marathon progress when its original dates are chosen', () => {
    const choice = resolveStart(marathon, 'race', '2027-04-04', TODAY)
    expect(progressKeyFor(marathon.id, choice.startDate!)).toBe(LEGACY_MARATHON_ID)
  })

  it('rejects unusable input without a start date', () => {
    expect(resolveStart(fiveK, 'start', '', TODAY)).toMatchObject({ startDate: null, error: 'Choose a date.' })
    const past = resolveStart(fiveK, 'race', '2026-12-20', TODAY)
    expect(past.startDate).toBeNull()
    expect(past.error).toMatch(/already be over/)
  })
})
