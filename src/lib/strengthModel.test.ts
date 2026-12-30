import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REST_SEC, STRENGTH_LIMITS, createEmptySession, deviceTimezone, emptySet, finalizeStrengthSession,
  formatClock, formatDuration, isStrengthSessionInput, localISODate, newStrengthExercise, parseRepsHint,
  parseSetsHint, reindexSession, sanitizeSession, validateStrengthSessionInput,
} from './strengthModel'
import type { StrengthSessionInput } from '../types'

const ID = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function validSession(overrides: Partial<StrengthSessionInput> = {}): StrengthSessionInput {
  const base = createEmptySession({
    now: new Date('2026-12-31T08:00:00.000Z'),
    timezone: 'Australia/Sydney',
    localDate: '2026-12-31',
    name: 'Upper body',
  })
  base.endedAt = '2026-12-31T09:00:00.000Z'
  base.durationSec = 3600
  base.exercises = [newStrengthExercise(7, 'Bench Press', 0, { sets: 2, reps: 8, restSec: 120 })]
  return { ...base, ...overrides }
}

describe('strength session constructors and helpers', () => {
  it('creates empty sessions and exercises with canonical defaults', () => {
    const session = createEmptySession({ now: new Date(2026, 11, 31, 9, 5), timezone: 'UTC', localDate: '2026-12-31' })
    expect(session).toMatchObject({
      name: 'Workout',
      source: 'manual',
      sourceUid: null,
      isDeload: false,
      durationSec: 0,
      timezone: 'UTC',
      localDate: '2026-12-31',
      exercises: [],
    })
    expect(session.startedAt).toBe(session.endedAt)
    expect(session.clientUpdatedAt).toBe(session.startedAt)

    const exercise = newStrengthExercise(12, ' Squat ', 2, { sets: 4, reps: 5, restSec: 150, notes: '  paused  ' })
    expect(exercise).toMatchObject({ exerciseId: 12, exerciseName: ' Squat ', position: 2, restSec: 150, notes: 'paused' })
    expect(exercise.sets).toHaveLength(4)
    expect(exercise.sets.map(set => set.position)).toEqual([0, 1, 2, 3])
    expect(exercise.sets.every(set => set.reps === 5 && set.weightKg === null && set.setKind === 'working')).toBe(true)
    expect(new Set(exercise.sets.map(set => set.id)).size).toBe(4)

    expect(DEFAULT_REST_SEC).toBe(90)
  })

  it('parses planner hints safely', () => {
    expect(parseRepsHint('8-12')).toBe(8)
    expect(parseRepsHint('30 sec')).toBe(30)
    expect(parseRepsHint('AMRAP', 7)).toBe(7)
    expect(parseRepsHint(null, 10)).toBe(10)
    expect(parseSetsHint(5)).toBe(5)
    expect(parseSetsHint(0)).toBe(1)
    expect(parseSetsHint(999)).toBe(STRENGTH_LIMITS.maxSetsPerExercise)
    expect(parseSetsHint(null, 3)).toBe(3)
  })

  it('formats local dates, timezones and durations', () => {
    expect(localISODate(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(deviceTimezone().length).toBeGreaterThan(0)
    expect(formatDuration(0)).toBe('0s')
    expect(formatDuration(65)).toBe('1m 05s')
    expect(formatDuration(3660)).toBe('1h 1m')
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(89.2)).toBe('1:30')
  })

  it('reindexes and sanitizes session data', () => {
    const session = validSession({ name: '  Upper  ', notes: '  good session  ' })
    session.exercises[0].position = 4
    session.exercises[0].sets[0].position = 9
    session.exercises[0].notes = '   '
    session.exercises[0].sets[0].note = '  felt easy  '
    const reindexed = reindexSession(session)
    expect(reindexed.exercises[0].position).toBe(0)
    expect(reindexed.exercises[0].sets.map(set => set.position)).toEqual([0, 1])
    const clean = sanitizeSession({
      ...session,
      exercises: [{ ...session.exercises[0], exerciseName: '  Bench Press  ' }],
    })
    expect(clean.name).toBe('Upper')
    expect(clean.notes).toBe('good session')
    expect(clean.exercises[0].exerciseName).toBe('Bench Press')
    expect(clean.exercises[0].notes).toBeNull()
    expect(clean.exercises[0].sets[0].note).toBe('felt easy')
  })

  it('finalizes elapsed time from the wall-clock draft start', () => {
    const session = createEmptySession({
      now: new Date('2026-12-31T08:00:00.000Z'),
      timezone: 'UTC',
      localDate: '2026-12-31',
    })
    const startedWall = Date.parse('2026-12-31T08:00:00.000Z')
    const finalized = finalizeStrengthSession(session, {
      startedAtWall: startedWall,
      now: new Date('2026-12-31T09:30:15.000Z'),
    })
    expect(finalized.endedAt).toBe('2026-12-31T09:30:15.000Z')
    expect(finalized.durationSec).toBe(5415)
    expect(finalized.clientUpdatedAt).toBe('2026-12-31T09:30:15.000Z')

    const clamped = finalizeStrengthSession(session, {
      startedAtWall: startedWall,
      now: new Date('2026-12-31T08:00:00.000Z'),
    })
    expect(clamped.durationSec).toBe(0)
    expect(clamped.endedAt).toBe('2026-12-31T08:00:00.000Z')
  })
})

describe('validateStrengthSessionInput', () => {
  it('accepts a valid canonical session', () => {
    const session = validSession()
    expect(validateStrengthSessionInput(session)).toBeNull()
    expect(isStrengthSessionInput(session)).toBe(true)
  })

  it('rejects scalar and structural errors', () => {
    expect(validateStrengthSessionInput(null)).toBe('Session payload must be an object.')
    expect(validateStrengthSessionInput({ ...validSession(), id: 'nope' })).toMatch(/Session id/)
    expect(validateStrengthSessionInput({ ...validSession(), name: '   ' })).toMatch(/Session name/)
    expect(validateStrengthSessionInput({ ...validSession(), name: 'x'.repeat(81) })).toMatch(/Session name/)
    expect(validateStrengthSessionInput({ ...validSession(), notes: 'x'.repeat(1001) })).toMatch(/notes/)
    expect(validateStrengthSessionInput({ ...validSession(), startedAt: 'bad' })).toMatch(/Start time/)
    expect(validateStrengthSessionInput({ ...validSession(), endedAt: '2026-12-31T07:00:00.000Z' })).toMatch(/end before/)
    expect(validateStrengthSessionInput({ ...validSession(), durationSec: -1 })).toMatch(/duration/)
    expect(validateStrengthSessionInput({ ...validSession(), timezone: '' })).toMatch(/Timezone/)
    expect(validateStrengthSessionInput({ ...validSession(), localDate: '2026-02-30' })).toMatch(/Local date/)
    expect(validateStrengthSessionInput({ ...validSession(), source: 'garmin' })).toMatch(/source/)
    expect(validateStrengthSessionInput({ ...validSession(), sourceUid: 'x'.repeat(201) })).toMatch(/source id/)
    expect(validateStrengthSessionInput({ ...validSession(), clientUpdatedAt: 'nope' })).toMatch(/Updated time/)
    expect(validateStrengthSessionInput({ ...validSession(), isDeload: 'yes' })).toMatch(/Deload/)
  })

  it('rejects invalid exercises, sets, duplicates and limits', () => {
    const base = validSession()
    const exercise = base.exercises[0]
    const set = exercise.sets[0]

    expect(validateStrengthSessionInput({ ...base, exercises: 'nope' })).toMatch(/list/)
    expect(validateStrengthSessionInput({ ...base, exercises: [{ ...exercise, id: 'bad' }] })).toMatch(/Exercise 1: id/)
    expect(validateStrengthSessionInput({ ...base, exercises: [{ ...exercise, exerciseId: 0 }] })).toMatch(/valid exercise/)
    expect(validateStrengthSessionInput({ ...base, exercises: [{ ...exercise, exerciseName: ' ' }] })).toMatch(/exercise name/)
    expect(validateStrengthSessionInput({ ...base, exercises: [{ ...exercise, position: 100 }] })).toMatch(/position/)
    expect(validateStrengthSessionInput({ ...base, exercises: [{ ...exercise, restSec: 3601 }] })).toMatch(/rest/)
    expect(validateStrengthSessionInput({ ...base, exercises: [{ ...exercise, notes: 'x'.repeat(1001) }] })).toMatch(/notes/)
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [exercise, { ...exercise, sets: [{ ...set, id: ID(99) }] }],
    })).toMatch(/duplicate exercise id/)

    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [{ ...set, id: 'bad' }] }],
    })).toMatch(/set id/)
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [{ ...set, reps: 1001 }] }],
    })).toMatch(/reps/)
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [{ ...set, weightKg: -1 }] }],
    })).toMatch(/weight/)
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [{ ...set, rpe: 11 }] }],
    })).toMatch(/RPE/)
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [{ ...set, setKind: 'amrap' }] }],
    })).toMatch(/set kind/)
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [{ ...set, reps: null }] }],
    })).toMatch(/record reps, duration or distance/)
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [{ ...set, reps: null }] }],
    }, { allowEmptySets: true })).toBeNull()
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [{ ...set, durationSec: 45, reps: null, distanceM: null }] }],
    })).toBeNull()
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [set, { ...set, position: 1 }] }],
    })).toMatch(/duplicate set id/)
    expect(validateStrengthSessionInput({
      ...base,
      exercises: [{ ...exercise, sets: [set, { ...set, id: ID(2) }] }],
    })).toMatch(/duplicate set position/)

    const tooManyExercises = Array.from({ length: 101 }, (_, index) => ({
      ...exercise,
      id: ID(1000 + index),
      position: index,
    }))
    expect(validateStrengthSessionInput({ ...base, exercises: tooManyExercises })).toMatch(/at most 100 exercises/)

    const tooManySets = [{ ...exercise, sets: Array.from({ length: 51 }, (_, index) => ({ ...set, id: ID(2000 + index), position: index })) }]
    expect(validateStrengthSessionInput({ ...base, exercises: tooManySets })).toMatch(/at most 50 sets/)

    const totalExceeded = Array.from({ length: 21 }, (_, exIndex) => ({
      ...exercise,
      id: ID(3000 + exIndex),
      position: exIndex,
      sets: Array.from({ length: 50 }, (_, setIndex) => ({
        ...set,
        id: ID(10000 + exIndex * 50 + setIndex),
        position: setIndex,
      })),
    }))
    expect(validateStrengthSessionInput({ ...base, exercises: totalExceeded })).toMatch(/at most 1000 sets/)
    expect(emptySet(3).position).toBe(3)
  })
})
