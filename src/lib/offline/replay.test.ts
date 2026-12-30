import { beforeEach, describe, expect, it, vi } from 'vitest'
import { appError, isAppError } from '../errors'

const { supabaseMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn(), rpc: vi.fn() },
}))

vi.mock('../supabase', () => ({ supabase: supabaseMock }))

import { replayMutation } from './replay'
import { MUTATION_TYPES } from './mutationTypes'
import type { OfflineMutation } from './queue'
import { getTempId, setTempId } from './tempIds'
import { getCachedValue, setCachedValue } from './readCache'
import { resetOfflineStorageForTests } from './storage'

interface Op {
  method: string
  args: unknown[]
}

interface Call {
  table: string
  ops: Op[]
}

const responses: Array<{ table?: string; data: unknown; error?: unknown }> = []

function mockSupabase() {
  supabaseMock.from.mockImplementation((table: string) => {
    const call: Call = { table, ops: [] }
    const proxy: unknown = new Proxy({}, {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined
        if (prop === 'then') {
          return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
            const index = responses.findIndex(entry => !entry.table || entry.table === table)
            const response = index >= 0 ? responses.splice(index, 1)[0] : { data: [], error: null }
            return Promise.resolve({
              data: response.data,
              error: response.error ?? null,
            }).then(resolve, reject)
          }
        }
        if (prop === 'single') {
          call.ops.push({ method: 'single', args: [] })
          return () => proxy
        }
        return (...args: unknown[]) => {
          call.ops.push({ method: prop, args })
          return proxy
        }
      },
    })
    calls.push(call)
    return proxy
  })
}

let calls: Call[] = []

function callsFor(table: string, method: string): Call[] {
  return calls.filter(call => call.table === table && call.ops.some(op => op.method === method))
}

function opsFor(call: Call, method: string): unknown[][] {
  return call.ops.filter(op => op.method === method).map(op => op.args)
}

async function mutation(type: string, payload: unknown, id = 'mutation-1'): Promise<OfflineMutation> {
  return {
    id,
    userId: 'user-1',
    type,
    payload,
    createdAt: 1,
    attempts: 0,
    status: 'pending',
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  calls = []
  responses.length = 0
  supabaseMock.rpc.mockResolvedValue({ data: { status: 'saved', revision: 1 }, error: null })
  mockSupabase()
})

describe('queued slot replay', () => {
  it('resolves temp exercise IDs, upserts idempotently and records the server slot ID', async () => {
    await setTempId('user-1', 'exercise', -4, 77)
    responses.push({
      table: 'workout_plans',
      data: [{ id: 500, client_mutation_id: 'slot-mutation:0' }],
    })
    const queued = await mutation(MUTATION_TYPES.slotAdd, {
      entries: [{
        localId: -1, weekStart: '2026-10-05', weekday: 'Monday', exerciseId: -4,
        customSets: 4, customReps: '8', notes: 'tempo', sortOrder: 2,
        completedAt: null,
      }],
    }, 'slot-mutation')

    await replayMutation('user-1', queued)
    const firstCall = callsFor('workout_plans', 'upsert')[0]
    const [rows, options] = opsFor(firstCall, 'upsert')[0] as [Array<Record<string, unknown>>, Record<string, unknown>]
    expect(options).toEqual({ onConflict: 'user_id,client_mutation_id' })
    expect(rows).toEqual([{
      user_id: 'user-1',
      week_start: '2026-10-05',
      weekday: 'Monday',
      exercise_id: 77,
      custom_sets: 4,
      custom_reps: '8',
      notes: 'tempo',
      sort_order: 2,
      completed_at: null,
      client_mutation_id: 'slot-mutation:0',
    }])
    await expect(getTempId('user-1', 'slot', -1)).resolves.toBe(500)

    // Replaying the same mutation sends the same client_mutation_id so the
    // unique constraint makes it a no-op instead of creating a duplicate row.
    responses.push({
      table: 'workout_plans',
      data: [{ id: 500, client_mutation_id: 'slot-mutation:0' }],
    })
    await replayMutation('user-1', queued)
    const secondCall = callsFor('workout_plans', 'upsert')[1]
    const [secondRows] = opsFor(secondCall, 'upsert')[0] as [Array<Record<string, unknown>>]
    expect(secondRows[0].client_mutation_id).toBe('slot-mutation:0')
    await expect(getTempId('user-1', 'slot', -1)).resolves.toBe(500)
  })

  it('maps multiple inserted slots to their server IDs and leaves unresolved entries alone', async () => {
    responses.push({
      table: 'workout_plans',
      data: [
        { id: 10, client_mutation_id: 'm2:1' },
        { id: 11, client_mutation_id: 'm2:0' },
      ],
    })
    await replayMutation('user-1', await mutation(MUTATION_TYPES.slotAdd, {
      entries: [
        { localId: -1, weekStart: '2026-10-05', weekday: 'Monday', exerciseId: 5, customSets: null, customReps: null, notes: '', sortOrder: 1 },
        { localId: -2, weekStart: '2026-10-05', weekday: 'Monday', exerciseId: 6, customSets: null, customReps: null, notes: '', sortOrder: 2 },
      ],
    }, 'm2'))
    // Rows are matched by client_mutation_id, not response order.
    await expect(getTempId('user-1', 'slot', -1)).resolves.toBe(11)
    await expect(getTempId('user-1', 'slot', -2)).resolves.toBe(10)
  })

  it('resolves temp slot IDs for completion, update and removal', async () => {
    await setTempId('user-1', 'slot', -1, 500)
    await replayMutation('user-1', await mutation(MUTATION_TYPES.slotComplete, {
      ids: [-1, 12], completed: true, completedAt: '2026-12-25T10:00:00.000Z',
    }))
    const completeCall = callsFor('workout_plans', 'update')[0]
    expect(opsFor(completeCall, 'update')[0][0]).toEqual({ completed_at: '2026-12-25T10:00:00.000Z' })
    expect(opsFor(completeCall, 'in')[0]).toEqual(['id', [500, 12]])
    expect(opsFor(completeCall, 'eq')[0]).toEqual(['user_id', 'user-1'])

    await replayMutation('user-1', await mutation(MUTATION_TYPES.slotComplete, {
      ids: [-1], completed: false, completedAt: '2026-12-25T10:00:00.000Z',
    }))
    const uncompleteCall = callsFor('workout_plans', 'update')[1]
    expect(opsFor(uncompleteCall, 'update')[0][0]).toEqual({ completed_at: null })

    await replayMutation('user-1', await mutation(MUTATION_TYPES.slotUpdate, {
      id: -1, fields: { custom_sets: 5, custom_reps: '6-8', notes: 'heavy' },
    }))
    const updateCall = callsFor('workout_plans', 'update')[2]
    expect(opsFor(updateCall, 'update')[0][0]).toEqual({ custom_sets: 5, custom_reps: '6-8', notes: 'heavy' })
    expect(opsFor(updateCall, 'eq')[0]).toEqual(['id', 500])

    await replayMutation('user-1', await mutation(MUTATION_TYPES.slotRemove, { id: -1 }))
    const removeCall = callsFor('workout_plans', 'delete')[0]
    expect(opsFor(removeCall, 'eq')[0]).toEqual(['id', 500])
    expect(opsFor(removeCall, 'eq')[1]).toEqual(['user_id', 'user-1'])
  })
})

describe('queued planner and running replay', () => {
  it('replays day completion and day clear against both day tables', async () => {
    await replayMutation('user-1', await mutation(MUTATION_TYPES.dayComplete, {
      weekStart: '2026-10-05', weekday: 'Monday', completed: true,
    }))
    const tableNames = calls.map(call => call.table)
    expect(tableNames).toEqual(['workout_day_completions'])
    const undoCall = calls[0]
    const [upserted, options] = opsFor(undoCall, 'upsert')[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(options).toEqual({ onConflict: 'user_id,week_start,weekday' })
    expect(upserted).toMatchObject({ user_id: 'user-1', week_start: '2026-10-05', weekday: 'Monday' })
    expect(typeof upserted.completed_at).toBe('string')

    calls = []
    await replayMutation('user-1', await mutation(MUTATION_TYPES.dayComplete, {
      weekStart: '2026-10-05', weekday: 'Tuesday', completed: false,
    }))
    expect(calls[0].table).toBe('workout_day_completions')
    expect(opsFor(calls[0], 'delete')).toHaveLength(1)

    calls = []
    await replayMutation('user-1', await mutation(MUTATION_TYPES.dayClear, {
      weekStart: '2026-10-05', weekday: 'Wednesday',
    }))
    expect(calls.map(call => call.table).sort()).toEqual(['workout_day_completions', 'workout_plans'])
    expect(calls.every(call => opsFor(call, 'delete').length === 1)).toBe(true)
  })

  it('upserts free runs by ref, records the server ID and resolves later run edits', async () => {
    const ref = '0b6f5e10-5f20-4f52-9c19-2e1f8a0a1b2c'
    responses.push({ table: 'free_runs', data: { id: 900 } })
    await replayMutation('user-1', await mutation(MUTATION_TYPES.freeRunAdd, {
      localId: -3, ref, activityType: 'walk', date: '2026-12-25', distanceM: 5000, durationS: 1500, notes: 'easy',
    }))
    const addCall = callsFor('free_runs', 'upsert')[0]
    const [row, options] = opsFor(addCall, 'upsert')[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(options).toEqual({ onConflict: 'user_id,ref' })
    expect(row).toMatchObject({ user_id: 'user-1', ref, activity_type: 'walk', run_date: '2026-12-25', distance_m: 5000 })
    await expect(getTempId('user-1', 'run', -3)).resolves.toBe(900)

    await replayMutation('user-1', await mutation(MUTATION_TYPES.freeRunUpdate, {
      id: -3,
      input: { date: '2026-12-26', distanceM: 6000, durationS: 1800, notes: 'steady' },
    }))
    const updateCall = callsFor('free_runs', 'update')[0]
    expect(opsFor(updateCall, 'update')[0][0]).toMatchObject({
      run_date: '2026-12-26', distance_m: 6000, duration_s: 1800, notes: 'steady',
    })
    expect(opsFor(updateCall, 'update')[0][0]).not.toHaveProperty('activity_type')
    expect(opsFor(updateCall, 'eq')[0]).toEqual(['id', 900])

    await replayMutation('user-1', await mutation(MUTATION_TYPES.freeRunDelete, { id: -3 }))
    expect(opsFor(callsFor('free_runs', 'delete')[0], 'eq')[0]).toEqual(['id', 900])
  })

  it('archives an existing enrolment and upserts the new plan idempotently', async () => {
    responses.push({ table: 'running_enrollments', data: [] })
    responses.push({ table: 'running_enrollments', data: { id: 44 } })
    await replayMutation('user-1', await mutation(MUTATION_TYPES.enrollmentStart, {
      planId: 'sub-3-30', startDate: '2026-10-05', progressKey: 'sub-3-30',
    }))
    const updateCall = callsFor('running_enrollments', 'update')[0]
    expect(opsFor(updateCall, 'update')[0][0]).toMatchObject({ status: 'archived' })
    expect(opsFor(updateCall, 'eq')[0]).toEqual(['user_id', 'user-1'])
    expect(opsFor(updateCall, 'eq')[1]).toEqual(['status', 'active'])
    const upsertCall = callsFor('running_enrollments', 'upsert')[0]
    const [row, options] = opsFor(upsertCall, 'upsert')[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(options).toEqual({ onConflict: 'user_id,progress_key' })
    expect(row).toMatchObject({
      user_id: 'user-1', plan_id: 'sub-3-30', start_date: '2026-10-05',
      progress_key: 'sub-3-30', status: 'active', archived_at: null,
    })

    calls = []
    await replayMutation('user-1', await mutation(MUTATION_TYPES.enrollmentStop, {}))
    expect(opsFor(calls[0], 'update')[0][0]).toMatchObject({ status: 'archived' })
  })

  it('replays run logs and marathon progress idempotently', async () => {
    const log = { date: '2026-12-25', distanceM: 10000, durationS: 2700, notes: 'long' }
    await replayMutation('user-1', await mutation(MUTATION_TYPES.runLogSave, { planId: 'sub-3-30', log }))
    const saveCall = callsFor('marathon_run_logs', 'upsert')[0]
    expect(opsFor(saveCall, 'upsert')[0][1]).toEqual({ onConflict: 'user_id,plan_id,date' })
    expect(opsFor(saveCall, 'upsert')[0][0]).toMatchObject({
      user_id: 'user-1', plan_id: 'sub-3-30', date: '2026-12-25', distance_m: 10000, duration_s: 2700, notes: 'long',
    })

    await replayMutation('user-1', await mutation(MUTATION_TYPES.runLogDelete, { planId: 'sub-3-30', date: '2026-12-25' }))
    const deleteCall = callsFor('marathon_run_logs', 'delete')[0]
    expect(opsFor(deleteCall, 'eq')[0]).toEqual(['user_id', 'user-1'])
    expect(opsFor(deleteCall, 'eq')[1]).toEqual(['plan_id', 'sub-3-30'])
    expect(opsFor(deleteCall, 'eq')[2]).toEqual(['date', '2026-12-25'])

    await replayMutation('user-1', await mutation(MUTATION_TYPES.marathonSet, {
      planId: 'sub-3-30', date: '2026-12-25', completed: true,
    }))
    const setCall = callsFor('marathon_completions', 'upsert')[0]
    expect(opsFor(setCall, 'upsert')[0][1]).toEqual({ onConflict: 'user_id,plan_id,date', ignoreDuplicates: true })

    await replayMutation('user-1', await mutation(MUTATION_TYPES.marathonSet, {
      planId: 'sub-3-30', date: '2026-12-25', completed: false,
    }))
    expect(callsFor('marathon_completions', 'delete')[0].ops.some(op => op.method === 'delete')).toBe(true)
  })
})

describe('queued preferences and mode state replay', () => {
  it('resolves temp exercise IDs for favourites and hidden exercises', async () => {
    await setTempId('user-1', 'exercise', -2, 31)
    await replayMutation('user-1', await mutation(MUTATION_TYPES.favouriteSet, {
      exerciseId: -2, favourite: true,
    }))
    const favUpsert = callsFor('exercise_favourites', 'upsert')[0]
    expect(opsFor(favUpsert, 'upsert')[0][0]).toEqual({ user_id: 'user-1', exercise_id: 31 })
    expect(opsFor(favUpsert, 'upsert')[0][1]).toEqual({ onConflict: 'user_id,exercise_id', ignoreDuplicates: true })

    await replayMutation('user-1', await mutation(MUTATION_TYPES.favouriteSet, {
      exerciseId: -2, favourite: false,
    }))
    const favDelete = callsFor('exercise_favourites', 'delete')[0]
    expect(opsFor(favDelete, 'eq')[1]).toEqual(['exercise_id', 31])

    await replayMutation('user-1', await mutation(MUTATION_TYPES.hiddenSet, {
      exerciseId: -2, hide: true,
    }))
    expect(opsFor(callsFor('hidden_exercises', 'upsert')[0], 'upsert')[0][0]).toEqual({
      user_id: 'user-1', exercise_id: 31,
    })
    await replayMutation('user-1', await mutation(MUTATION_TYPES.hiddenSet, {
      exerciseId: -2, hide: false,
    }))
    expect(opsFor(callsFor('hidden_exercises', 'delete')[0], 'eq')[1]).toEqual(['exercise_id', 31])
  })

  it('saves versioned mode state via RPC, reports conflicts and deletes only the requested mode', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'saved', revision: 2 }, error: null })
    await replayMutation('user-1', await mutation(MUTATION_TYPES.modeStateSave, {
      modeId: 'gauge', payload: { v: 2, checkIns: { monday: true } }, expectedRevision: 1,
    }))
    expect(supabaseMock.rpc).toHaveBeenCalledWith('save_user_mode_state', {
      p_mode_id: 'gauge', p_payload: { v: 2, checkIns: { monday: true } }, p_expected_revision: 1,
    })

    supabaseMock.rpc.mockResolvedValueOnce({
      data: { status: 'conflict', revision: 3, payload: { v: 3 } }, error: null,
    })
    const conflict = await replayMutation('user-1', await mutation(MUTATION_TYPES.modeStateSave, {
      modeId: 'gauge', payload: { v: 2 }, expectedRevision: 1,
    }, 'mutation-2')).catch((error: unknown) => error)
    expect(isAppError(conflict)).toBe(true)
    expect((conflict as Error).message).toMatch(/changed on another device/)

    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'deleted' }, error: null })
    await replayMutation('user-1', await mutation(MUTATION_TYPES.modeStateDelete, {
      modeId: 'gauge', expectedRevision: 3,
    }, 'mutation-3').then(m => m))
    expect(supabaseMock.rpc).toHaveBeenLastCalledWith('delete_user_mode_state', {
      p_mode_id: 'gauge', p_expected_revision: 3,
    })
  })

  it('rejects oversized mode payloads without touching the network or unknown mutation types', async () => {
    const error = await replayMutation('user-1', await mutation(MUTATION_TYPES.modeStateSave, {
      modeId: 'gauge', payload: { note: 'x'.repeat(70_000) },
    })).catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toMatch(/too large/i)
    expect(calls).toHaveLength(0)

    const unknown = await replayMutation('user-1', await mutation('not.a.mutation', {})).catch((e: unknown) => e)
    expect(unknown).toEqual(appError('validation', 'Unknown offline change: not.a.mutation'))
  })
})

describe('queued body measurement replay', () => {
  it('upserts a saved measurement idempotently and clears its pending flag in cache', async () => {
    const id = '10000000-0000-4000-8000-000000000401'
    await setCachedValue('user-1', 'body:measurements', [
      { id, measured_on: '2026-12-31', metric: 'bodyweight', value: 72.5, secondary_value: null, unit: 'kg', side: null, note: null, created_at: '2026-12-31T08:00:00.000Z', pending: true },
    ])
    await replayMutation('user-1', await mutation(MUTATION_TYPES.bodyMeasurementSave, {
      id,
      measured_on: '2026-12-31',
      metric: 'bodyweight',
      value: 72.5,
      secondary_value: null,
      unit: 'kg',
      side: null,
      note: 'Morning',
    }))
    const saveCall = callsFor('body_measurements', 'upsert')[0]
    const [row, options] = opsFor(saveCall, 'upsert')[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(options).toEqual({ onConflict: 'id' })
    expect(row).toEqual({
      id,
      user_id: 'user-1',
      measured_on: '2026-12-31',
      metric: 'bodyweight',
      value: 72.5,
      secondary_value: null,
      unit: 'kg',
      side: null,
      note: 'Morning',
      client_mutation_id: id,
    })
    const cached = await getCachedValue<Array<{ id: string; pending?: boolean }>>('user-1', 'body:measurements')
    expect(cached).toEqual([expect.objectContaining({ id, pending: false })])
  })

  it('deletes only the owner row and removes it from the cache', async () => {
    const id = '10000000-0000-4000-8000-000000000402'
    await setCachedValue('user-1', 'body:measurements', [
      { id, measured_on: '2026-12-31', metric: 'waist', value: 82, secondary_value: null, unit: 'cm', side: null, note: null, created_at: '2026-12-31T08:00:00.000Z' },
    ])
    await replayMutation('user-1', await mutation(MUTATION_TYPES.bodyMeasurementDelete, { id }))
    const deleteCall = callsFor('body_measurements', 'delete')[0]
    expect(opsFor(deleteCall, 'eq')[0]).toEqual(['id', id])
    expect(opsFor(deleteCall, 'eq')[1]).toEqual(['user_id', 'user-1'])
    expect(await getCachedValue('user-1', 'body:measurements')).toEqual([])
  })
})

describe('queued strength session replay', () => {
  const SESSION_ID = '10000000-0000-4000-8000-000000000901'
  const EX_ID = '10000000-0000-4000-8000-000000000911'
  const SET_ID = '10000000-0000-4000-8000-000000000921'

  function session() {
    return {
      id: SESSION_ID,
      name: 'Push day',
      notes: null,
      startedAt: '2026-12-31T07:00:00.000Z',
      endedAt: '2026-12-31T07:30:00.000Z',
      durationSec: 1800,
      timezone: 'UTC',
      localDate: '2026-12-31',
      isDeload: false,
      source: 'manual',
      sourceUid: null,
      clientUpdatedAt: '2026-12-31T07:30:00.000Z',
      exercises: [{
        id: EX_ID,
        exerciseId: 7,
        exerciseName: 'Bench Press',
        position: 0,
        notes: null,
        restSec: 90,
        sets: [{
          id: SET_ID,
          position: 0,
          reps: 8,
          weightKg: 60,
          setKind: 'working',
          rpe: 8,
          rir: null,
          durationSec: null,
          distanceM: null,
          repsLeft: null,
          repsRight: null,
          note: null,
        }],
      }],
    }
  }

  function serverRow(overrides: Record<string, unknown> = {}) {
    return {
      id: SESSION_ID,
      user_id: 'user-1',
      client_mutation_id: 'server-mutation',
      name: 'Server copy',
      notes: null,
      started_at: '2026-12-31T07:00:00.000Z',
      ended_at: '2026-12-31T07:30:00.000Z',
      duration_s: 1800,
      timezone: 'UTC',
      local_date: '2026-12-31',
      is_deload: false,
      source: 'manual',
      source_uid: null,
      client_updated_at: '2026-12-31T07:40:00.000Z',
      created_at: '2026-12-31T07:00:00.000Z',
      updated_at: '2026-12-31T07:40:00.000Z',
      strength_session_exercises: [{
        id: EX_ID,
        user_id: 'user-1',
        session_id: SESSION_ID,
        exercise_id: 7,
        exercise_name: 'Bench Press snapshot',
        position: 0,
        notes: null,
        rest_s: 120,
        created_at: '2026-12-31T07:00:00.000Z',
        strength_sets: [{
          id: SET_ID,
          user_id: 'user-1',
          session_exercise_id: EX_ID,
          position: 0,
          reps: 9,
          weight_kg: 62.5,
          set_kind: 'working',
          rpe: 8.5,
          rir: null,
          duration_s: null,
          distance_m: null,
          reps_left: null,
          reps_right: null,
          note: null,
          created_at: '2026-12-31T07:00:00.000Z',
        }],
      }],
      ...overrides,
    }
  }

  it('saves through the RPC with canonical JSON and clears the pending cache marker', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({
      data: { status: 'saved', id: SESSION_ID, updated_at: '2026-12-31T07:31:00.000Z' },
      error: null,
    })
    const cached = await import('../strengthCache')
    await cached.saveStrengthSessionToCache('user-1', session() as never, { pending: true })

    await replayMutation('user-1', await mutation(MUTATION_TYPES.strengthSessionSave, { session: session() }, 'queued-1'))
    expect(supabaseMock.rpc).toHaveBeenCalledWith('save_strength_session', {
      p_session: {
        id: SESSION_ID,
        client_mutation_id: 'queued-1',
        name: 'Push day',
        notes: null,
        started_at: '2026-12-31T07:00:00.000Z',
        ended_at: '2026-12-31T07:30:00.000Z',
        duration_s: 1800,
        timezone: 'UTC',
        local_date: '2026-12-31',
        is_deload: false,
        source: 'manual',
        source_uid: null,
        client_updated_at: '2026-12-31T07:30:00.000Z',
        exercises: [{
          id: EX_ID,
          exercise_id: 7,
          exercise_name: 'Bench Press',
          position: 0,
          notes: null,
          rest_s: 90,
          sets: [{
            id: SET_ID,
            position: 0,
            reps: 8,
            weight_kg: 60,
            set_kind: 'working',
            rpe: 8,
            rir: null,
            duration_s: null,
            distance_m: null,
            reps_left: null,
            reps_right: null,
            note: null,
          }],
        }],
      },
    })
    const stored = await cached.getCachedStrengthSession('user-1', SESSION_ID)
    expect(stored).toMatchObject({
      id: SESSION_ID,
      name: 'Push day',
      updatedAt: '2026-12-31T07:31:00.000Z',
    })
    expect(stored?.pending).toBeUndefined()
    expect((await cached.getCachedStrengthSessions('user-1'))?.map(item => item.id)).toEqual([SESSION_ID])
  })

  it('refreshes the server copy and emits a notice when a queued save is stale', async () => {
    const listeners: string[] = []
    const target = new EventTarget()
    target.addEventListener('trakio:strength-notice', event => {
      listeners.push((event as CustomEvent<{ userId: string; message: string }>).detail.message)
    })
    vi.stubGlobal('window', {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    })
    const cached = await import('../strengthCache')
    await cached.saveStrengthSessionToCache('user-1', session() as never, { pending: true })
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'stale' }, error: null })
    responses.push({ table: 'strength_sessions', data: serverRow() })

    await replayMutation('user-1', await mutation(MUTATION_TYPES.strengthSessionSave, { session: session() }))
    const stored = await cached.getCachedStrengthSession('user-1', SESSION_ID)
    expect(stored?.name).toBe('Server copy')
    expect(stored?.pending).toBeUndefined()
    expect(stored?.exercises[0].sets[0]).toMatchObject({ reps: 9, weightKg: 62.5, rpe: 8.5 })
    expect(listeners).toEqual([
      'A newer version of that workout was saved on another device. Showing the latest copy.',
    ])
    vi.unstubAllGlobals()
  })

  it('removes the session from cache when the server reports deleted or malformed results throw', async () => {
    const cached = await import('../strengthCache')
    await cached.saveStrengthSessionToCache('user-1', session() as never, { pending: true })
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'deleted' }, error: null })
    await replayMutation('user-1', await mutation(MUTATION_TYPES.strengthSessionSave, { session: session() }))
    expect(await cached.getCachedStrengthSession('user-1', SESSION_ID)).toBeNull()
    expect(await cached.getCachedStrengthSessions('user-1')).toEqual([])

    for (const data of [null, {}, { status: 'mystery' }, { status: 5 }]) {
      supabaseMock.rpc.mockResolvedValueOnce({ data, error: null })
      await expect(replayMutation('user-1', await mutation(
        MUTATION_TYPES.strengthSessionSave, { session: session() },
      ))).rejects.toMatchObject({ code: 'server' })
    }

    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'deleted' }, error: null })
    await replayMutation('user-1', await mutation(MUTATION_TYPES.strengthSessionDelete, { sessionId: SESSION_ID }))
    expect(supabaseMock.rpc).toHaveBeenLastCalledWith('delete_strength_session', { p_session_id: SESSION_ID })
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'saved' }, error: null })
    await expect(replayMutation('user-1', await mutation(
      MUTATION_TYPES.strengthSessionDelete, { sessionId: SESSION_ID },
    ))).rejects.toMatchObject({ code: 'server' })
  })
})
