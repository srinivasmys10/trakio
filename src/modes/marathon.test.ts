import { describe, expect, it } from 'vitest'
import { getMarathonPlan } from '../data/marathonPlan'
import { countable, currentPlanWeek, daysBetween, nextSession, phaseSummary, planSessions } from './marathon'

const plan = getMarathonPlan(undefined)
const sessions = planSessions(plan)

describe('marathon helpers for the modes', () => {
  it('flattens the plan into dated sessions with one race day', () => {
    expect(sessions.length).toBe(plan.weeks.reduce((sum, week) => sum + week.days.length, 0))
    expect(sessions[0].date).toBe(plan.startDate)
    expect(sessions.filter(session => session.isRace)).toHaveLength(1)
    expect(sessions.find(session => session.isRace)?.date).toBe(plan.raceDate)
    for (const session of sessions) expect(session.dayOfWeek).toBeGreaterThanOrEqual(1)
  })

  it('finds the current week and clamps before the start and after the race', () => {
    expect(currentPlanWeek(plan, '2000-01-01')).toBe(1)
    expect(currentPlanWeek(plan, plan.weeks[3].startDate)).toBe(4)
    expect(currentPlanWeek(plan, '2099-01-01')).toBe(plan.weeks.length)
  })

  it('summarises phases and only counts training sessions', () => {
    const counted = countable(sessions)
    expect(counted.every(session => !session.isRest)).toBe(true)
    const firstPhase = counted.filter(session => session.phaseNum === 1)
    const done = new Set(firstPhase.map(session => session.date))
    const phases = phaseSummary(sessions, done)
    expect(phases[0]).toMatchObject({ num: 1, done: firstPhase.length, total: firstPhase.length, complete: true })
    expect(phases[1].complete).toBe(false)
  })

  it('finds the next undone session', () => {
    const first = countable(sessions)[0]
    expect(nextSession(sessions, new Set(), '2000-01-01')?.date).toBe(first.date)
    expect(nextSession(sessions, new Set([first.date]), first.date)?.date).not.toBe(first.date)
  })

  it('counts whole days between dates across DST changes', () => {
    expect(daysBetween('2026-12-24', '2027-04-04')).toBe(101)
    expect(daysBetween('2027-04-04', '2027-04-04')).toBe(0)
    expect(daysBetween('2027-04-05', '2027-04-04')).toBe(-1)
  })
})
