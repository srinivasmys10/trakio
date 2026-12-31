import { describe, expect, it } from 'vitest'
import { groupStrengthForWeek, strengthDraftTargetDate, strengthWeekdayForDate } from './plannerStrength'
import type { StrengthDraft } from './offline/strengthDraftStore'
import { createEmptySession, newStrengthExercise } from './strengthModel'
import type { StrengthSession, Weekday } from '../types'

function session(id: string, localDate: string, startedAt: string): StrengthSession {
  const base = createEmptySession({ now: new Date(startedAt), timezone: 'UTC', localDate, name: id })
  return {
    ...base,
    id,
    exercises: [newStrengthExercise(7, 'Squat', 0, { sets: 1, reps: 5 })],
  }
}

function draft(localDate: string, origin?: { weekStart: string; weekday: Weekday }): StrengthDraft {
  const base = createEmptySession({ now: new Date('2026-10-01T10:00:00Z'), timezone: 'UTC', localDate, name: 'Draft' })
  return {
    v: 1,
    ownerId: 'user-1',
    id: base.id,
    startedAtWall: 1,
    timezone: 'UTC',
    localDate,
    savedAtWall: 2,
    session: base,
    ...(origin ? { originWeekStart: origin.weekStart, originWeekday: origin.weekday } : {}),
  }
}

describe('planner strength grouping', () => {
  it('maps ISO dates to weekdays and resolves draft target dates', () => {
    expect(strengthWeekdayForDate('2026-10-05')).toBe('Monday')
    expect(strengthWeekdayForDate('2026-10-11')).toBe('Sunday')
    expect(strengthWeekdayForDate('not-a-date')).toBeNull()
    expect(strengthDraftTargetDate(draft('2026-10-01', { weekStart: '2026-10-05', weekday: 'Monday' })))
      .toBe('2026-10-05')
    expect(strengthDraftTargetDate(draft('2026-10-07'))).toBe('2026-10-07')
  })

  it('buckets sessions in the week, sorts them newest first and places the draft by origin', () => {
    const result = groupStrengthForWeek('2026-10-05', [
      session('old', '2026-10-05', '2026-10-05T08:00:00Z'),
      session('new', '2026-10-05', '2026-10-05T18:00:00Z'),
      session('wednesday', '2026-10-07', '2026-10-07T08:00:00Z'),
      session('outside', '2026-10-12', '2026-10-12T08:00:00Z'),
    ], draft('2026-10-01', { weekStart: '2026-10-05', weekday: 'Thursday' }))

    expect(result.sessionsByDay.Monday.map(item => item.id)).toEqual(['new', 'old'])
    expect(result.sessionsByDay.Wednesday.map(item => item.id)).toEqual(['wednesday'])
    expect(result.sessionsByDay.Sunday).toEqual([])
    expect(result.draftDay).toBe('Thursday')
  })

  it('hides a draft from a different week', () => {
    const result = groupStrengthForWeek('2026-10-05', [], draft('2026-10-01'))
    expect(result.draftDay).toBeNull()
  })
})
