import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isAppError } from './errors'
import { listMutations } from './offline/queue'
import { MUTATION_TYPES } from './offline/mutationTypes'
import { resetOfflineStorageForTests } from './offline/storage'
import type { WorkoutPlanRowWithExercise } from '../types/rows'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn(), rpc: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('./supabase', () => ({
  supabase: supabaseMock,
  supabaseUrl: 'https://example.supabase.co',
}))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))

import {
  addWorkoutSlot, addWorkoutSlots, clearActivityCache, clearLastPerformedCache,
  clearWorkoutDay, getLastPerformedCache, loadActivityRange, loadAllLastPerformed,
  loadWeekWorkout, recordLastPerformed, setDayCompletion, setWorkoutSlotsCompleted,
} from './workoutPlan'
import { registerStrengthCacheInvalidation } from './workoutActivity'

type QueryResult = { data: unknown; error: unknown; count?: number | null }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of [
    'select', 'eq', 'order', 'insert', 'update', 'delete', 'upsert',
    'in', 'not', 'gte', 'lte', 'limit', 'range', 'single',
  ]) {
    q[method] = vi.fn(() => q)
  }
  q.then = (
    resolve: (value: QueryResult) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject)
  return q
}

const exRow = {
  id: 7, name: 'Squat', description: 'Bend', exercise_type: 'lower_body',
  impact_areas: ['quads'], default_sets: 3, default_reps: '10',
  sort_order: 1, created_by: 'user-1', archived_at: null, created_at: '2026-01-01T00:00:00Z',
  slug: null, primary_muscles: null, secondary_muscles: null, equipment: null,
  difficulty: null, instructions: null, aliases: null, is_starter: false,
}

const slotRow: WorkoutPlanRowWithExercise = {
  id: 1, user_id: 'user-1', week_start: '2026-10-05', weekday: 'Monday',
  exercise_id: 7, custom_sets: null, custom_reps: null, notes: '',
  sort_order: 1, completed_at: null,
  created_at: '2026-01-01T00:00:00Z', exercise_library: exRow,
}

const transient = { status: 503, message: 'Service unavailable' }

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  authIdMock.mockResolvedValue('user-1')
  clearLastPerformedCache()
  clearActivityCache()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('loadWeekWorkout', () => {
  it('maps joined slot rows', async () => {
    const q = query({ data: [slotRow], error: null })
    supabaseMock.from.mockReturnValueOnce(q)

    const slots = await loadWeekWorkout('2026-10-05')
    expect(slots).toHaveLength(1)
    expect(slots[0]).toMatchObject({ id: 1, exercise: { name: 'Squat' } })
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
  })

  it('retries a transient failure and succeeds', async () => {
    vi.useFakeTimers()
    supabaseMock.from
      .mockReturnValueOnce(query({ data: null, error: transient }))
      .mockReturnValueOnce(query({ data: [slotRow], error: null }))

    const promise = loadWeekWorkout('2026-10-05')
    await vi.runAllTimersAsync()
    const slots = await promise

    expect(slots).toHaveLength(1)
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)
  })

  it('gives up after retries and returns a safe AppError', async () => {
    vi.useFakeTimers()
    supabaseMock.from.mockImplementation(() =>
      query({ data: null, error: { status: 503, message: 'relation "x" does not exist' } }))

    const promise = loadWeekWorkout('2026-10-05')
    const settled = promise.catch((e: unknown) => e)
    await vi.runAllTimersAsync()
    const error = await settled

    expect(supabaseMock.from).toHaveBeenCalledTimes(3)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toBe('Could not load your workout plan. Please try again.')
    expect((error as Error).message).not.toMatch(/relation/)
  })

  it('does not retry permanent errors', async () => {
    supabaseMock.from.mockImplementation(() =>
      query({ data: null, error: { status: 403, message: 'permission denied for table workout_plans' } }))

    const error = await loadWeekWorkout('2026-10-05').catch((e: unknown) => e)
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    expect((error as Error).message).toBe('Could not load your workout plan. Please try again.')
  })
})

describe('addWorkoutSlot', () => {
  const newSlot = {
    week_start: '2026-10-05', weekday: 'Monday' as const, exercise_id: 7,
    custom_sets: null, custom_reps: null, notes: '',
  }

  it('counts existing slots, retries transient failures and inserts with the next order', async () => {
    vi.useFakeTimers()
    const countQuery = query({ data: null, error: transient })
    const countQuery2 = query({ data: null, error: null, count: 2 })
    const insertQuery = query({ data: slotRow, error: null })
    supabaseMock.from
      .mockReturnValueOnce(countQuery)
      .mockReturnValueOnce(countQuery2)
      .mockReturnValueOnce(insertQuery)

    const promise = addWorkoutSlot(newSlot)
    await vi.runAllTimersAsync()
    const slot = await promise

    expect(slot.id).toBe(1)
    expect(insertQuery.insert).toHaveBeenCalledWith(expect.objectContaining({
      user_id: 'user-1', sort_order: 3,
    }))
    const insertedRow = (insertQuery.insert as ReturnType<typeof vi.fn>).mock.calls[0][0]
    expect(insertedRow).not.toHaveProperty('completed')
    expect(insertedRow).not.toHaveProperty('completed_at')
    expect(supabaseMock.from).toHaveBeenCalledTimes(3)
  })

  it('queues a local slot on an ambiguous INSERT without retrying (no duplicates)', async () => {
    supabaseMock.from
      .mockReturnValueOnce(query({ data: null, error: null, count: 0 }))
      .mockReturnValueOnce(query({ data: null, error: new TypeError('Failed to fetch') }))

    const slot = await addWorkoutSlot(newSlot)
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)
    expect(slot.id).toBeLessThan(0)
    expect(slot).toMatchObject({
      week_start: '2026-10-05', weekday: 'Monday', exercise_id: 7, custom_sets: null,
      custom_reps: null, notes: '', sort_order: 1, completed: false,
    })
    const queued = await listMutations('user-1')
    expect(queued).toHaveLength(1)
    expect(queued[0].type).toBe(MUTATION_TYPES.slotAdd)
    expect(queued[0].payload).toMatchObject({
      entries: [expect.objectContaining({ localId: slot.id, exerciseId: 7, sortOrder: 1 })],
    })
  })

  it('retries an explicit 503 on INSERT and succeeds', async () => {
    vi.useFakeTimers()
    const insertRecovered = query({ data: slotRow, error: null })
    supabaseMock.from
      .mockReturnValueOnce(query({ data: null, error: transient }))
      .mockReturnValueOnce(insertRecovered)

    const promise = addWorkoutSlot({ ...newSlot }, 5)
    await vi.runAllTimersAsync()
    const slot = await promise

    expect(slot.id).toBe(1)
    expect(insertRecovered.insert).toHaveBeenCalledWith(expect.objectContaining({ sort_order: 5 }))
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)
  })
})

describe('addWorkoutSlots', () => {
  it('inserts all generated exercises in a single request with explicit day order', async () => {
    const q = query({ data: [slotRow, { ...slotRow, id: 2, sort_order: 2 }], error: null })
    supabaseMock.from.mockReturnValueOnce(q)

    const slots = await addWorkoutSlots('2026-10-05', [
      { weekday: 'Monday', exerciseId: 7, sortOrder: 1 },
      { weekday: 'Monday', exerciseId: 8, sortOrder: 2 },
    ])
    expect(slots).toHaveLength(2)
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    expect(q.insert).toHaveBeenCalledWith([
      expect.objectContaining({
        user_id: 'user-1', week_start: '2026-10-05', weekday: 'Monday',
        exercise_id: 7, sort_order: 1,
      }),
      expect.objectContaining({
        user_id: 'user-1', week_start: '2026-10-05', weekday: 'Monday',
        exercise_id: 8, sort_order: 2,
      }),
    ])
    const rows = (q.insert as ReturnType<typeof vi.fn>).mock.calls[0][0] as Array<Record<string, unknown>>
    for (const row of rows) {
      expect(row).not.toHaveProperty('completed')
      expect(row).not.toHaveProperty('completed_at')
    }
  })

  it('preserves template sets, reps and notes on inserted and queued slots', async () => {
    const q = query({ data: [{ ...slotRow, custom_sets: 4, custom_reps: '8', notes: 'Tempo 3-1-1' }], error: null })
    supabaseMock.from.mockReturnValueOnce(q)

    await addWorkoutSlots('2026-10-05', [{
      weekday: 'Monday', exerciseId: 7, sortOrder: 1,
      customSets: 4, customReps: '8', notes: 'Tempo 3-1-1',
    }])
    expect(q.insert).toHaveBeenCalledWith([
      expect.objectContaining({
        custom_sets: 4, custom_reps: '8', notes: 'Tempo 3-1-1',
      }),
    ])

    // Offline path keeps the same editable values in the queued mutation.
    const original = globalThis.navigator
    Object.defineProperty(globalThis, 'navigator', { value: { ...original, onLine: false }, configurable: true })
    try {
      const created = await addWorkoutSlots('2026-10-12', [{
        weekday: 'Tuesday', exerciseId: 7, sortOrder: 2,
        customSets: 5, customReps: '5', notes: 'Pause at bottom',
      }])
      expect(created[0]).toMatchObject({
        week_start: '2026-10-12', weekday: 'Tuesday', sort_order: 2,
        custom_sets: 5, custom_reps: '5', notes: 'Pause at bottom',
      })
      const queued = await listMutations('user-1')
      expect(queued[0]).toMatchObject({
        type: MUTATION_TYPES.slotAdd,
        payload: { entries: [expect.objectContaining({
          customSets: 5, customReps: '5', notes: 'Pause at bottom',
        })] },
      })
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: original, configurable: true })
    }
  })

  it('skips the database call when there is nothing to add', async () => {
    await expect(addWorkoutSlots('2026-10-05', [])).resolves.toEqual([])
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })
})

describe('setWorkoutSlotsCompleted', () => {
  it('treats missing rows as a safe not-found error without retrying', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: [], error: null }))
    const error = await setWorkoutSlotsCompleted([1], true).catch((e: unknown) => e)
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toMatch(/not found/i)
  })

  it('writes only completed_at when completing and clears it when un-completing', async () => {
    const q1 = query({ data: [{ id: 1 }], error: null })
    const q2 = query({ data: [{ id: 1 }], error: null })
    supabaseMock.from.mockReturnValueOnce(q1).mockReturnValueOnce(q2)

    await setWorkoutSlotsCompleted([1], true, '2026-10-05T10:00:00.000Z')
    expect(q1.update).toHaveBeenCalledWith({ completed_at: '2026-10-05T10:00:00.000Z' })
    expect((q1.update as ReturnType<typeof vi.fn>).mock.calls[0][0]).not.toHaveProperty('completed')

    await setWorkoutSlotsCompleted([1], false, '2026-10-05T10:00:00.000Z')
    expect(q2.update).toHaveBeenCalledWith({ completed_at: null })
    expect((q2.update as ReturnType<typeof vi.fn>).mock.calls[0][0]).not.toHaveProperty('completed')
  })
})

describe('setDayCompletion', () => {
  it('upserts completed_at only and returns the canonical server row', async () => {
    const q = query({
      data: {
        id: 4, user_id: 'user-1', week_start: '2026-10-05', weekday: 'Monday',
        completed_at: '2026-10-05T10:00:00.000Z',
      },
      error: null,
    })
    supabaseMock.from.mockReturnValueOnce(q)

    const row = await setDayCompletion('2026-10-05', 'Monday', true)
    expect(row).toMatchObject({ id: 4, completed: true })
    expect(q.upsert).toHaveBeenCalledTimes(1)
    const payload = (q.upsert as ReturnType<typeof vi.fn>).mock.calls[0][0]
    expect(payload).toMatchObject({ completed_at: expect.any(String) })
    expect(payload).not.toHaveProperty('completed')
  })

  it('deletes the day row when clearing instead of writing a null timestamp', async () => {
    const clearQ = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(clearQ)

    const cleared = await setDayCompletion('2026-10-05', 'Monday', false)
    expect(cleared).toBeNull()
    expect(clearQ.delete).toHaveBeenCalledTimes(1)
    expect(clearQ.upsert).not.toHaveBeenCalled()
    expect(clearQ.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(clearQ.eq).toHaveBeenCalledWith('week_start', '2026-10-05')
    expect(clearQ.eq).toHaveBeenCalledWith('weekday', 'Monday')
  })

  it('surfaces a safe error when deleting the day row fails', async () => {
    const clearQ = query({ data: null, error: { status: 403, message: 'permission denied' } })
    supabaseMock.from.mockReturnValueOnce(clearQ)

    const error = await setDayCompletion('2026-10-05', 'Monday', false).catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toBe('Could not update day completion. Please try again.')
  })
})

describe('clearWorkoutDay', () => {
  it('deletes the day exercises and clears the day-completion row without upserting', async () => {
    const plansQuery = query({ data: null, error: null })
    const daysQuery = query({ data: null, error: null })
    supabaseMock.from.mockImplementation((table: string) =>
      table === 'workout_plans' ? plansQuery : daysQuery)

    await clearWorkoutDay('2026-10-05', 'Monday')

    expect(plansQuery.delete).toHaveBeenCalledTimes(1)
    expect(daysQuery.delete).toHaveBeenCalledTimes(1)
    expect(daysQuery.upsert).not.toHaveBeenCalled()
    expect(supabaseMock.from).toHaveBeenCalledWith('workout_plans')
    expect(supabaseMock.from).toHaveBeenCalledWith('workout_day_completions')
  })
})

describe('last performed cache', () => {
  it('loads from the aggregate RPC', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({
      data: [{ exercise_id: 7, last_performed: '2026-10-01T10:00:00.000Z' }],
      error: null,
    })
    await expect(loadAllLastPerformed()).resolves.toEqual(
      new Map([[7, '2026-10-01T10:00:00.000Z']]),
    )
    expect(supabaseMock.rpc).toHaveBeenCalledWith('get_exercise_last_performed')
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('deduplicates concurrent loads', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({
      data: [{ exercise_id: 7, last_performed: '2026-10-01T10:00:00.000Z' }],
      error: null,
    })
    const [a, b] = await Promise.all([loadAllLastPerformed(), loadAllLastPerformed()])
    expect(a).toBe(b)
    expect(supabaseMock.rpc).toHaveBeenCalledTimes(1)
  })

  it('does not repopulate the cache when cleared while a load is in flight', async () => {
    let resolveRpc: (value: unknown) => void = () => {}
    const pending = new Promise((resolve) => { resolveRpc = resolve })
    supabaseMock.rpc.mockReturnValueOnce(pending)

    const load = loadAllLastPerformed()
    clearLastPerformedCache()
    resolveRpc({ data: [{ exercise_id: 7, last_performed: '2026-10-01T10:00:00.000Z' }], error: null })
    await load

    expect(getLastPerformedCache()).toBeNull()
  })

  it('recordLastPerformed keeps the newest timestamp only', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({
      data: [{ exercise_id: 7, last_performed: '2026-10-01T10:00:00.000Z' }],
      error: null,
    })
    await loadAllLastPerformed()

    recordLastPerformed(7, '2026-09-01T10:00:00.000Z')
    expect(getLastPerformedCache()?.get(7)).toBe('2026-10-01T10:00:00.000Z')
    recordLastPerformed(7, '2026-10-03T10:00:00.000Z')
    expect(getLastPerformedCache()?.get(7)).toBe('2026-10-03T10:00:00.000Z')
  })

  it('surfaces a safe error when the RPC fails (no REST fallback)', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({
      data: null, error: { status: 404, message: 'function not found' },
    })

    const error = await loadAllLastPerformed().catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toBe('Could not load last performed dates. Please try again.')
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })
})

function strengthRow(
  id: string,
  localDate: string,
  exerciseIds: number[],
): Record<string, unknown> {
  return {
    id,
    user_id: 'user-1',
    client_mutation_id: `mut-${id}`,
    name: 'Strength session',
    notes: null,
    started_at: `${localDate}T08:00:00.000Z`,
    ended_at: `${localDate}T08:30:00.000Z`,
    duration_s: 1800,
    timezone: 'UTC',
    local_date: localDate,
    is_deload: false,
    source: 'manual',
    source_uid: null,
    client_updated_at: `${localDate}T08:30:00.000Z`,
    created_at: `${localDate}T08:00:00.000Z`,
    updated_at: `${localDate}T08:30:00.000Z`,
    strength_session_exercises: exerciseIds.map((exerciseId, index) => ({
      id: `${id}-ex-${index}`,
      user_id: 'user-1',
      session_id: id,
      exercise_id: exerciseId,
      exercise_name: `Exercise ${exerciseId}`,
      position: index,
      notes: null,
      rest_s: null,
      created_at: `${localDate}T08:00:00.000Z`,
      strength_sets: [],
    })),
  }
}

const emptyStrengthQuery = () => query({ data: [], error: null })

describe('loadActivityRange', () => {
  it('aggregates schedule and completion rows within the requested range', async () => {
    const planQ = query({
      data: [
        { week_start: '2026-10-05', weekday: 'Monday', completed_at: '2026-10-05T10:00:00Z', exercise_id: 7 },
        { week_start: '2026-10-05', weekday: 'Monday', completed_at: null, exercise_id: 8 },
        { week_start: '2026-10-12', weekday: 'Monday', completed_at: '2026-10-12T10:00:00Z', exercise_id: 9 },
      ],
      error: null,
    })
    const dayQ = query({
      data: [{ week_start: '2026-10-05', weekday: 'Monday', completed_at: '2026-10-05T10:00:00Z' }],
      error: null,
    })
    supabaseMock.from.mockReturnValueOnce(planQ).mockReturnValueOnce(dayQ).mockReturnValueOnce(emptyStrengthQuery())

    const activity = await loadActivityRange('2026-10-05', '2026-10-11')
    expect(activity).toEqual([{
      date: '2026-10-05', exerciseCount: 2, completedCount: 1, dayFullyDone: true, strengthCount: 0,
    }])
  })

  it('merges strength sessions, dedupes exercise ids and marks rest days active', async () => {
    const planQ = query({
      data: [
        { week_start: '2026-10-05', weekday: 'Monday', completed_at: null, exercise_id: 7 },
        { week_start: '2026-10-05', weekday: 'Monday', completed_at: '2026-10-05T10:00:00Z', exercise_id: 8 },
        { week_start: '2026-10-05', weekday: 'Monday', completed_at: null, exercise_id: 10 },
      ],
      error: null,
    })
    const strengthQ = query({
      data: [
        strengthRow('10000000-0000-4000-8000-000000000801', '2026-10-05', [7, 9]),
        strengthRow('10000000-0000-4000-8000-000000000802', '2026-10-07', []),
      ],
      error: null,
    })
    supabaseMock.from
      .mockReturnValueOnce(planQ)
      .mockReturnValueOnce(query({ data: [], error: null }))
      .mockReturnValueOnce(strengthQ)

    const activity = await loadActivityRange('2026-10-05', '2026-10-11')
    expect(activity).toEqual([
      { date: '2026-10-05', exerciseCount: 4, completedCount: 3, dayFullyDone: true, strengthCount: 1 },
      { date: '2026-10-07', exerciseCount: 0, completedCount: 0, dayFullyDone: true, strengthCount: 1 },
    ])
  })

  it('uses cached strength sessions offline without querying strength_sessions', async () => {
    const { setCachedStrengthSessions } = await import('./strengthCache')
    await setCachedStrengthSessions('user-1', [{
      id: '10000000-0000-4000-8000-000000000803',
      name: 'Offline workout',
      notes: null,
      startedAt: '2026-10-06T08:00:00.000Z',
      endedAt: '2026-10-06T08:30:00.000Z',
      durationSec: 1800,
      timezone: 'UTC',
      localDate: '2026-10-06',
      isDeload: false,
      source: 'manual',
      sourceUid: null,
      clientUpdatedAt: '2026-10-06T08:30:00.000Z',
      pending: true,
      exercises: [{
        id: '10000000-0000-4000-8000-000000000811',
        exerciseId: 11,
        exerciseName: 'Exercise 11',
        position: 0,
        notes: null,
        restSec: null,
        sets: [],
      }],
    }])

    const original = globalThis.navigator
    Object.defineProperty(globalThis, 'navigator', {
      value: { ...original, onLine: false },
      configurable: true,
    })
    try {
      supabaseMock.from
        .mockReturnValueOnce(query({ data: [], error: null }))
        .mockReturnValueOnce(query({ data: [], error: null }))
      const activity = await loadActivityRange('2026-10-05', '2026-10-11')
      expect(activity).toEqual([{
        date: '2026-10-06', exerciseCount: 1, completedCount: 1, dayFullyDone: true, strengthCount: 1,
      }])
      expect(supabaseMock.from).toHaveBeenCalledTimes(2)
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: original, configurable: true })
    }
  })

  it('retries each query independently on transient failures', async () => {
    vi.useFakeTimers()
    supabaseMock.from
      .mockReturnValueOnce(query({ data: null, error: transient }))
      .mockReturnValueOnce(query({ data: null, error: transient }))
      .mockReturnValueOnce(query({ data: null, error: transient }))
      .mockReturnValueOnce(query({ data: [], error: null }))
      .mockReturnValueOnce(query({ data: [], error: null }))
      .mockReturnValueOnce(query({ data: [], error: null }))

    const promise = loadActivityRange('2026-10-05', '2026-10-11')
    await vi.runAllTimersAsync()
    await expect(promise).resolves.toEqual([])
    expect(supabaseMock.from).toHaveBeenCalledTimes(6)
  })

  it('caches a range until cleared or strength data changes', async () => {
    const rows = [{ week_start: '2026-10-05', weekday: 'Monday', completed_at: null, exercise_id: 7 }]
    supabaseMock.from
      .mockReturnValueOnce(query({ data: rows, error: null }))
      .mockReturnValueOnce(query({ data: [], error: null }))
      .mockReturnValueOnce(emptyStrengthQuery())

    const first = await loadActivityRange('2026-10-05', '2026-10-11')
    const second = await loadActivityRange('2026-10-05', '2026-10-11')
    expect(second).toBe(first)
    expect(supabaseMock.from).toHaveBeenCalledTimes(3)

    const target = new EventTarget()
    const detach = registerStrengthCacheInvalidation(target)
    try {
      target.dispatchEvent(new Event('trakio:strength-changed'))
      supabaseMock.from
        .mockReturnValueOnce(query({ data: rows, error: null }))
        .mockReturnValueOnce(query({ data: [], error: null }))
        .mockReturnValueOnce(emptyStrengthQuery())
      const secondAfterEvent = await loadActivityRange('2026-10-05', '2026-10-11')
      expect(secondAfterEvent).toEqual(first)
      expect(secondAfterEvent).not.toBe(first)
      expect(supabaseMock.from).toHaveBeenCalledTimes(6)
    } finally {
      detach()
    }

    clearActivityCache()
    supabaseMock.from
      .mockReturnValueOnce(query({ data: rows, error: null }))
      .mockReturnValueOnce(query({ data: [], error: null }))
      .mockReturnValueOnce(emptyStrengthQuery())
    const third = await loadActivityRange('2026-10-05', '2026-10-11')
    expect(third).toEqual(first)
    expect(third).not.toBe(first)
    expect(supabaseMock.from).toHaveBeenCalledTimes(9)
  })
})
