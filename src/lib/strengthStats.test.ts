import { describe, expect, it } from 'vitest'
import {
  computePRs, formatRelativeStrength, muscleSets, oneRm, previousExerciseHint, prForExercise,
  relativeStrength, sessionPRFlags, sessionSetCounts, sessionVolumeKg, setVolumeKg, summarizeSession,
  totalStats, trendSeries,
} from './strengthStats'
import type { ExerciseLibraryItem, StrengthSession, StrengthSet } from '../types'

let seq = 0
function set(overrides: Partial<StrengthSet> = {}): StrengthSet {
  seq += 1
  return {
    id: `20000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    position: seq,
    reps: 8,
    weightKg: 100,
    setKind: 'working',
    rpe: null,
    rir: null,
    durationSec: null,
    distanceM: null,
    repsLeft: null,
    repsRight: null,
    note: null,
    ...overrides,
  }
}

function session(id: string, startedAt: string, localDate: string, sets: StrengthSet[], overrides: Partial<StrengthSession> = {}): StrengthSession {
  return {
    id,
    name: 'Workout',
    notes: null,
    startedAt,
    endedAt: startedAt,
    durationSec: 3600,
    timezone: 'UTC',
    localDate,
    isDeload: false,
    source: 'manual',
    sourceUid: null,
    clientUpdatedAt: startedAt,
    exercises: [{
      id: `exercise-${id}`,
      exerciseId: 1,
      exerciseName: 'Bench Press',
      position: 0,
      notes: null,
      restSec: 120,
      sets,
    }],
    ...overrides,
  }
}

describe('strength formula helpers', () => {
  it('computes Epley 1RM for working reps 1–12 only', () => {
    expect(oneRm(100, 1)).toBe(100)
    expect(oneRm(100, 5)).toBeCloseTo(116.6667, 3)
    expect(oneRm(100, 12)).toBeCloseTo(140, 6)
    expect(oneRm(100, 0)).toBeNull()
    expect(oneRm(100, 13)).toBeNull()
    expect(oneRm(100, 5.5)).toBeNull()
    expect(oneRm(0, 5)).toBeNull()
    expect(oneRm(-10, 5)).toBeNull()
    expect(oneRm(Number.NaN, 5)).toBeNull()
  })

  it('counts volume for working, drop and failure sets with weight only', () => {
    expect(setVolumeKg(set({ reps: 8, weightKg: 100, setKind: 'working' }))).toBe(800)
    expect(setVolumeKg(set({ reps: 8, weightKg: 100, setKind: 'drop' }))).toBe(800)
    expect(setVolumeKg(set({ reps: 8, weightKg: 100, setKind: 'failure' }))).toBe(800)
    expect(setVolumeKg(set({ reps: 10, weightKg: 100, setKind: 'warmup' }))).toBe(0)
    expect(setVolumeKg(set({ reps: 10, weightKg: null, setKind: 'working' }))).toBe(0)
    expect(setVolumeKg(set({ reps: 0, weightKg: 100, setKind: 'working' }))).toBe(0)
    expect(setVolumeKg(set({ reps: 10, weightKg: 0, setKind: 'working' }))).toBe(0)
  })

  it('aggregates session and all-time totals', () => {
    const first = session('a', '2026-12-29T08:00:00Z', '2026-12-29', [
      set({ reps: 10, weightKg: 60, setKind: 'warmup' }),
      set({ reps: 8, weightKg: 100 }),
      set({ reps: 8, weightKg: 80, setKind: 'drop' }),
    ])
    const second = session('b', '2026-12-30T08:00:00Z', '2026-12-30', [
      set({ reps: 6, weightKg: 110, setKind: 'working' }),
      set({ reps: 5, weightKg: 110, setKind: 'failure' }),
    ], { durationSec: 1800 })
    expect(sessionSetCounts(first)).toEqual({ total: 3, working: 1, warmup: 1, drop: 1, failure: 0 })
    expect(sessionVolumeKg(first)).toBe(8 * 100 + 8 * 80)
    expect(summarizeSession(first)).toEqual({
      exercises: 1, workingSets: 1, totalSets: 3, volumeKg: 1440, durationSec: 3600,
    })
    const totals = totalStats([first, second])
    expect(totals.sessions).toBe(2)
    expect(totals.activeDays).toBe(2)
    expect(totals.exercises).toBe(2)
    expect(totals.workingSets).toBe(2)
    expect(totals.totalSets).toBe(5)
    expect(totals.volumeKg).toBe(1440 + 660 + 550)
    expect(totals.durationSec).toBe(5400)
  })
})

describe('personal records and history hints', () => {
  it('uses working sets only, keeps earliest ties and latest snapshot name', () => {
    const old = session('old', '2026-12-01T08:00:00Z', '2026-12-01', [
      set({ reps: 5, weightKg: 100 }),
      set({ reps: 3, weightKg: 120, setKind: 'warmup' }),
    ])
    const newer = session('newer', '2026-12-10T08:00:00Z', '2026-12-10', [
      set({ reps: 5, weightKg: 100 }),
      set({ reps: 8, weightKg: 110 }),
      set({ reps: 1, weightKg: 130, setKind: 'failure' }),
    ], {
      exercises: [{
        id: 'exercise-newer', exerciseId: 1, exerciseName: 'Barbell Bench Press', position: 0,
        notes: null, restSec: null, sets: [
          set({ reps: 5, weightKg: 100 }),
          set({ reps: 8, weightKg: 110 }),
          set({ reps: 1, weightKg: 130, setKind: 'failure' }),
        ],
      }],
    })

    const prs = computePRs([newer, old])
    expect(prs).toHaveLength(1)
    const pr = prs[0]
    expect(pr.exerciseName).toBe('Barbell Bench Press')
    expect(pr.heaviestWeightKg).toBe(110)
    expect(pr.heaviestReps).toBe(8)
    expect(pr.heaviestSessionId).toBe('newer')
    expect(pr.heaviestDate).toBe('2026-12-10')
    // 110 × 8 gives the best e1RM; the 130 × 1 failure set is ignored.
    expect(pr.bestE1Rm).toBeCloseTo(110 * (1 + 8 / 30), 3)
    expect(pr.bestE1RmWeightKg).toBe(110)
    expect(pr.bestE1RmSessionId).toBe('newer')
    expect(prForExercise([old, newer], 1)?.heaviestWeightKg).toBe(110)
    expect(prForExercise([old, newer], 999)).toBeNull()

    const tieOld = session('tie-old', '2026-12-02T08:00:00Z', '2026-12-02', [set({ reps: 5, weightKg: 100 })])
    const tieNew = session('tie-new', '2026-12-03T08:00:00Z', '2026-12-03', [set({ reps: 5, weightKg: 100 })])
    const tiePr = computePRs([tieNew, tieOld])[0]
    expect(tiePr.heaviestSessionId).toBe('tie-old')
    expect(tiePr.heaviestDate).toBe('2026-12-02')
    expect(tiePr.bestE1RmSessionId).toBe('tie-old')
  })

  it('computes session PR flags and previous-exercise hints', () => {
    const first = session('first', '2026-12-01T08:00:00Z', '2026-12-01', [set({ reps: 5, weightKg: 100 })])
    const second = session('second', '2026-12-05T08:00:00Z', '2026-12-05', [set({ reps: 6, weightKg: 105 })])
    const flags = sessionPRFlags([first, second], 'first')
    expect(flags.get(1)).toEqual({ heaviestWeight: false, bestE1Rm: false })
    const secondFlags = sessionPRFlags([first, second], 'second')
    expect(secondFlags.get(1)).toEqual({ heaviestWeight: true, bestE1Rm: true })

    const hint = previousExerciseHint([first, second], 1)
    expect(hint).toMatchObject({
      sessionId: 'second',
      date: '2026-12-05',
      heaviestWeightKg: 105,
    })
    expect(hint?.sets[0]).toEqual({ reps: 6, weightKg: 105, setKind: 'working', rpe: null })
    expect(previousExerciseHint([first, second], 1, 'second')?.sessionId).toBe('first')
    expect(previousExerciseHint([first, second], 999)).toBeNull()
  })

  it('keeps archived exercise snapshots visible in history and PRs', () => {
    const archived = session('archived', '2026-12-01T08:00:00Z', '2026-12-01', [set({ reps: 5, weightKg: 90 })])
    expect(computePRs([archived])[0].exerciseName).toBe('Bench Press')
    expect(archived.exercises[0].exerciseId).toBe(1)
    expect(sessionPRFlags([archived], 'archived').get(1)?.heaviestWeight).toBe(true)
  })

  it('computes muscle sets using primary 1 and secondary 0.5 weights', () => {
    const first = session('a', '2026-12-01T08:00:00Z', '2026-12-01', [
      set({ setKind: 'working' }),
      set({ setKind: 'working' }),
      set({ setKind: 'warmup' }),
      set({ setKind: 'drop' }),
    ])
    const library = new Map<number, Pick<ExerciseLibraryItem, 'primary_muscles' | 'secondary_muscles'>>([
      [1, { primary_muscles: ['chest'], secondary_muscles: ['triceps', 'chest'] }],
      [2, { primary_muscles: ['chest', 'triceps'], secondary_muscles: [] }],
    ])
    const second = session('b', '2026-12-02T08:00:00Z', '2026-12-02', [set({ setKind: 'working' })], {
      exercises: [{ id: 'ex2', exerciseId: 2, exerciseName: 'Dip', position: 0, notes: null, restSec: null, sets: [set({ setKind: 'working' })] }],
    })
    const third = session('c', '2026-12-03T08:00:00Z', '2026-12-03', [set({ setKind: 'working' })], {
      exercises: [{ id: 'ex3', exerciseId: 3, exerciseName: 'Mystery', position: 0, notes: null, restSec: null, sets: [set({ setKind: 'working' })] }],
    })
    const muscles = muscleSets([first, second, third], library)
    // chest: 2 (working) + 1 (exercise 2) = 3; triceps: 2×0.5 + 1 = 2.
    expect(muscles).toEqual([
      { muscle: 'chest', sets: 3 },
      { muscle: 'triceps', sets: 2 },
    ])
  })

  it('builds per-day trends and relative strength safely', () => {
    const day1 = session('a', '2026-12-01T08:00:00Z', '2026-12-01', [set({ reps: 5, weightKg: 100 })])
    const day1b = session('b', '2026-12-01T18:00:00Z', '2026-12-01', [set({ reps: 5, weightKg: 50 })])
    const day2 = session('c', '2026-12-02T08:00:00Z', '2026-12-02', [set({ reps: 5, weightKg: 110 })], { durationSec: 1800 })
    expect(trendSeries([day2, day1, day1b])).toEqual([
      { date: '2026-12-01', volumeKg: 750, workingSets: 2, durationSec: 7200, sessions: 2 },
      { date: '2026-12-02', volumeKg: 550, workingSets: 1, durationSec: 1800, sessions: 1 },
    ])
    expect(relativeStrength(100, 80)).toBe(1.25)
    expect(relativeStrength(100, null)).toBeNull()
    expect(relativeStrength(100, 0)).toBeNull()
    expect(relativeStrength(0, 80)).toBeNull()
    expect(relativeStrength(Number.NaN, 80)).toBeNull()
    expect(formatRelativeStrength(1.25)).toBe('1.25× bodyweight')
    expect(formatRelativeStrength(null)).toBe('—')
  })
})
