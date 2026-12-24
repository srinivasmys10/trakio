import { describe, expect, it } from 'vitest'
import {
  ARCADE_XP, computeAwards, computeStreaks, levelFor, summarise, xpForLevel,
  type LedgerRow, type XpSlotInput,
} from './arcade'

const slot = (weekday: string, exercise_id: number, completedOn: string | null, date = '2026-12-21'): XpSlotInput => ({
  week_start: '2026-12-21', weekday, exercise_id, date, completedOn,
})

describe('Arcade awards', () => {
  it('pays each completed exercise once and the day bonus only when every exercise is done', () => {
    const awards = computeAwards([
      slot('Monday', 1, '2026-12-21'),
      slot('Monday', 2, '2026-12-21'),
      slot('Tuesday', 1, '2026-12-22', '2026-12-22'),
      slot('Tuesday', 3, null, '2026-12-22'),
    ], null, '2026-12-24')
    expect(awards.filter(a => a.kind === 'strength_slot').map(a => a.refKey)).toEqual([
      's:2026-12-21:Monday:1', 's:2026-12-21:Monday:2', 's:2026-12-21:Tuesday:1',
    ])
    expect(awards.filter(a => a.kind === 'strength_day').map(a => a.refKey)).toEqual(['d:2026-12-21:Monday'])
  })

  it('pays 80 XP once per free run, keyed by its stable ref', () => {
    const awards = computeAwards([], null, '2026-12-24', [
      { ref: 'a1', date: '2026-12-20' },
      { ref: 'b2', date: '2026-12-30' },
    ])
    expect(awards).toEqual([
      { kind: 'run_session', refKey: 'f:a1', xp: ARCADE_XP.run_session, earnedOn: '2026-12-20' },
      { kind: 'run_session', refKey: 'f:b2', xp: ARCADE_XP.run_session, earnedOn: '2026-12-24' },
    ])
  })

  it('never dates a reward in the future', () => {
    const [award] = computeAwards([slot('Monday', 1, '2027-01-05')], null, '2026-12-24')
    expect(award.earnedOn).toBe('2026-12-24')
  })

  it('rewards marathon sessions, long runs, cleared phases and race day', () => {
    const sessions = [
      { date: '2026-10-05', isRest: true, isLong: false, isRace: false, phaseNum: 1 },
      { date: '2026-10-06', isRest: false, isLong: false, isRace: false, phaseNum: 1 },
      { date: '2026-10-11', isRest: false, isLong: true, isRace: false, phaseNum: 1 },
      { date: '2027-04-04', isRest: false, isLong: false, isRace: true, phaseNum: 2 },
    ]
    const awards = computeAwards([], { planId: 'sub-3-30', sessions, done: new Set(['2026-10-06', '2026-10-11', '2027-04-04']) }, '2027-04-04')
    const byKind = (kind: string) => awards.filter(a => a.kind === kind).map(a => a.refKey)
    expect(byKind('run_session')).toEqual(['r:sub-3-30:2026-10-06', 'r:sub-3-30:2026-10-11', 'r:sub-3-30:2027-04-04'])
    expect(byKind('long_run')).toEqual(['l:sub-3-30:2026-10-11'])
    expect(byKind('race_finished')).toEqual(['race:sub-3-30'])
    expect(byKind('phase_cleared')).toEqual(['p:sub-3-30:1', 'p:sub-3-30:2'])
    for (const award of awards) expect(award.xp).toBe(ARCADE_XP[award.kind])
  })

  it('does not clear a phase with a missed session', () => {
    const sessions = [
      { date: '2026-10-06', isRest: false, isLong: false, isRace: false, phaseNum: 1 },
      { date: '2026-10-07', isRest: false, isLong: false, isRace: false, phaseNum: 1 },
    ]
    const awards = computeAwards([], { planId: 'p', sessions, done: new Set(['2026-10-06']) }, '2026-12-24')
    expect(awards.some(a => a.kind === 'phase_cleared')).toBe(false)
  })
})

describe('Arcade levels and streaks', () => {
  it('uses a quadratic level curve capped at 99', () => {
    expect([1, 2, 3, 4].map(xpForLevel)).toEqual([0, 150, 450, 900])
    expect(levelFor(0)).toMatchObject({ level: 1, title: 'Rookie', xpIntoLevel: 0, xpForNext: 150 })
    expect(levelFor(450)).toMatchObject({ level: 3, title: 'Squire' })
    expect(levelFor(10_000_000).level).toBe(99)
    expect(levelFor(Number.NaN).level).toBe(1)
  })

  it('lets today still be a rest day and finds the longest run', () => {
    expect(computeStreaks(['2026-12-22', '2026-12-23'], '2026-12-24')).toEqual({ current: 2, longest: 2 })
    expect(computeStreaks(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-24'], '2026-12-24')).toEqual({ current: 1, longest: 3 })
    expect(computeStreaks([], '2026-12-24')).toEqual({ current: 0, longest: 0 })
  })
})

describe('Arcade summary', () => {
  it('totals the ledger, ignores unknown kinds and unlocks badges', () => {
    const rows: LedgerRow[] = [
      { ref_key: 's:1', kind: 'strength_slot', xp: 25, earned_on: '2026-12-23', created_at: '2026-12-23T10:00:00Z' },
      { ref_key: 'd:1', kind: 'strength_day', xp: 50, earned_on: '2026-12-23', created_at: '2026-12-23T10:00:01Z' },
      { ref_key: 'r:1', kind: 'run_session', xp: 80, earned_on: '2026-12-24', created_at: '2026-12-24T07:00:00Z' },
      { ref_key: 'x', kind: 'mystery', xp: 999, earned_on: '2026-12-24', created_at: '2026-12-24T07:00:00Z' },
    ]
    const summary = summarise(rows, '2026-12-24')
    expect(summary.xp).toBe(155)
    expect(summary.level.level).toBe(2)
    expect(summary.totals).toMatchObject({ exercises: 1, days: 1, runs: 1, activeDays: 2 })
    expect(summary.streak.current).toBe(2)
    const earned = summary.badges.filter(b => b.earned).map(b => b.id)
    expect(earned).toEqual(['first-step', 'stage-clearer', 'titan-slayer'])
    expect(summary.recent[0].refKey).toBe('r:1')
  })
})
