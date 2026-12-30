import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
  deleteStrengthSession, getCachedStrengthSession, getCachedStrengthSessions, loadStrengthSession,
  loadStrengthSessions, saveStrengthSession,
} from './strengthSessions'
import {
  createEmptySession, finalizeStrengthSession, newStrengthExercise,
} from './strengthModel'
import { listMutations } from './offline/queue'
import { MUTATION_TYPES } from './offline/mutationTypes'
import { resetOfflineStorageForTests } from './offline/storage'
import type { StrengthSession } from '../types'
import type { StrengthSessionRowWithChildren } from '../types/rows'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'range', 'maybeSingle', 'single']) {
    q[method] = vi.fn(() => q)
  }
  q.then = (
    resolve: (value: QueryResult) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject)
  return q
}

function sessionInput(id = '10000000-0000-4000-8000-000000000701') {
  const base = createEmptySession({
    now: new Date('2026-12-31T08:00:00.000Z'),
    timezone: 'UTC',
    localDate: '2026-12-31',
    name: '  Push day  ',
  })
  const exercise = newStrengthExercise(7, 'Bench Press', 0, { sets: 1, reps: 8 })
  exercise.sets[0] = { ...exercise.sets[0], weightKg: 60, rpe: 8, note: '  Easy  ' }
  return {
    ...base,
    id,
    notes: '  felt good  ',
    exercises: [exercise],
  }
}

function sessionRow(overrides: Partial<StrengthSessionRowWithChildren> = {}): StrengthSessionRowWithChildren {
  return {
    id: '10000000-0000-4000-8000-000000000701',
    user_id: 'user-1',
    client_mutation_id: 'mutation-1',
    name: 'Push day',
    notes: 'felt good',
    started_at: '2026-12-31T08:00:00.000Z',
    ended_at: '2026-12-31T08:30:00.000Z',
    duration_s: 1800,
    timezone: 'UTC',
    local_date: '2026-12-31',
    is_deload: false,
    source: 'manual',
    source_uid: null,
    client_updated_at: '2026-12-31T08:30:00.000Z',
    created_at: '2026-12-31T08:00:00.000Z',
    updated_at: '2026-12-31T08:30:00.000Z',
    strength_session_exercises: [{
      id: '10000000-0000-4000-8000-000000000711',
      user_id: 'user-1',
      session_id: '10000000-0000-4000-8000-000000000701',
      exercise_id: 7,
      exercise_name: 'Bench Press',
      position: 0,
      notes: null,
      rest_s: 90,
      created_at: '2026-12-31T08:00:00.000Z',
      strength_sets: [{
        id: '10000000-0000-4000-8000-000000000721',
        user_id: 'user-1',
        session_exercise_id: '10000000-0000-4000-8000-000000000711',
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
        created_at: '2026-12-31T08:00:00.000Z',
      }],
    }],
    ...overrides,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  authIdMock.mockResolvedValue('user-1')
  vi.stubGlobal('navigator', { onLine: false })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('strength sessions offline', () => {
  it('queues a canonical finished session, marks it pending and keeps it in the cached list', async () => {
    const saved = await saveStrengthSession({
      ...sessionInput(),
      endedAt: '2026-12-31T08:30:00.000Z',
      durationSec: 1800,
      clientUpdatedAt: '2026-12-31T08:30:00.000Z',
    })
    expect(saved.pending).toBe(true)
    expect(saved.name).toBe('Push day')
    expect(saved.notes).toBe('felt good')
    expect(saved.exercises[0].sets[0].note).toBe('Easy')
    expect(await getCachedStrengthSession('user-1', saved.id)).toEqual(saved)
    expect(await getCachedStrengthSessions('user-1')).toEqual([saved])

    const queued = await listMutations('user-1')
    expect(queued).toHaveLength(1)
    expect(queued[0].type).toBe(MUTATION_TYPES.strengthSessionSave)
    expect(queued[0].payload).toMatchObject({ session: { id: saved.id, name: 'Push day' } })
    expect(await loadStrengthSessions()).toEqual([saved])
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('deletes offline, removes cached list/detail entries and queues a delete mutation', async () => {
    const saved = await saveStrengthSession({
      ...sessionInput(),
      endedAt: '2026-12-31T08:30:00.000Z',
      durationSec: 1800,
      clientUpdatedAt: '2026-12-31T08:30:00.000Z',
    })
    await deleteStrengthSession(saved.id)
    expect(await getCachedStrengthSession('user-1', saved.id)).toBeNull()
    expect(await getCachedStrengthSessions('user-1')).toEqual([])
    const queued = await listMutations('user-1')
    expect(queued.map(mutation => mutation.type)).toEqual([
      MUTATION_TYPES.strengthSessionSave,
      MUTATION_TYPES.strengthSessionDelete,
    ])
    expect(queued[1].payload).toEqual({ sessionId: saved.id })
  })

  it('validates sessions before queueing even when offline', async () => {
    const invalid = { ...sessionInput(), name: 'x'.repeat(81) }
    await expect(saveStrengthSession(invalid)).rejects.toMatchObject({ code: 'validation' })
    await expect(saveStrengthSession({
      ...sessionInput(),
      exercises: [{ ...sessionInput().exercises[0], sets: [{ ...sessionInput().exercises[0].sets[0], reps: null }] }],
    })).rejects.toMatchObject({ code: 'validation' })
    await expect(deleteStrengthSession('bad')).rejects.toMatchObject({ code: 'validation' })
    expect(await listMutations('user-1')).toEqual([])
    expect(await getCachedStrengthSessions('user-1')).toBeNull()
  })

  it('finalizes with elapsed wall-clock duration and validates', async () => {
    const base = sessionInput()
    const finished = finalizeStrengthSession(base, {
      startedAtWall: Date.parse(base.startedAt),
      now: new Date('2026-12-31T08:42:30.000Z'),
      clientUpdatedAt: '2026-12-31T08:42:30.000Z',
    })
    expect(finished.durationSec).toBe(2550)
    expect(finished.endedAt).toBe('2026-12-31T08:42:30.000Z')
    const pending = await saveStrengthSession(finished)
    expect(pending.durationSec).toBe(2550)
  })
})

describe('strength sessions online', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { onLine: true })
  })

  it('saves online through the replay RPC and caches the synced session', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({
      data: { status: 'saved', id: sessionInput().id, updated_at: '2026-12-31T08:31:00.000Z' },
      error: null,
    })
    const input = {
      ...sessionInput(),
      endedAt: '2026-12-31T08:30:00.000Z',
      durationSec: 1800,
      clientUpdatedAt: '2026-12-31T08:30:00.000Z',
    }
    const saved = await saveStrengthSession(input)
    expect(saved.pending).toBeUndefined()
    expect(saved.updatedAt).toBe('2026-12-31T08:31:00.000Z')
    expect(supabaseMock.rpc).toHaveBeenCalledWith('save_strength_session', {
      p_session: expect.objectContaining({
        id: input.id,
        name: 'Push day',
        notes: 'felt good',
        client_mutation_id: expect.any(String),
        exercises: [expect.objectContaining({
          exercise_id: 7,
          exercise_name: 'Bench Press',
          sets: [expect.objectContaining({ weight_kg: 60, rpe: 8, note: 'Easy' })],
        })],
      }),
    })
    expect(await getCachedStrengthSession('user-1', input.id)).toEqual(saved)
    expect(await listMutations('user-1')).toEqual([])
  })

  it('falls back to the offline queue when the online RPC fails with connectivity', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: null, error: new TypeError('Failed to fetch') })
    const saved = await saveStrengthSession({
      ...sessionInput(),
      endedAt: '2026-12-31T08:30:00.000Z',
      durationSec: 1800,
      clientUpdatedAt: '2026-12-31T08:30:00.000Z',
    })
    expect(saved.pending).toBe(true)
    expect((await listMutations('user-1')).map(mutation => mutation.type))
      .toEqual([MUTATION_TYPES.strengthSessionSave])
  })

  it('surfaces server validation errors without queueing', async () => {
    supabaseMock.rpc.mockResolvedValue({
      data: null,
      error: { message: 'Could not save', code: 'P0001' },
    })
    await expect(saveStrengthSession({
      ...sessionInput(),
      endedAt: '2026-12-31T08:30:00.000Z',
      durationSec: 1800,
      clientUpdatedAt: '2026-12-31T08:30:00.000Z',
    })).rejects.toMatchObject({ code: 'data' })
    expect(await listMutations('user-1')).toEqual([])
  })

  it('loads sessions and detail from the server, merges pending local sessions and caches them', async () => {
    // Seed a pending local session that the server does not know about yet.
    supabaseMock.rpc.mockResolvedValue({ data: null, error: new TypeError('Failed to fetch') })
    const pending = await saveStrengthSession({
      ...sessionInput('10000000-0000-4000-8000-000000000702'),
      startedAt: '2026-12-31T09:00:00.000Z',
      endedAt: '2026-12-31T09:30:00.000Z',
      durationSec: 1800,
      clientUpdatedAt: '2026-12-31T09:30:00.000Z',
    })

    const listQuery = query({ data: [sessionRow()], error: null })
    supabaseMock.from.mockReturnValueOnce(listQuery)
    const list = await loadStrengthSessions()
    expect(list.map(session => session.id)).toEqual([pending.id, sessionRow().id])
    expect(list[0].pending).toBe(true)
    expect(listQuery.select).toHaveBeenCalled()
    expect(listQuery.range).toHaveBeenCalledWith(0, 99)
    expect(await getCachedStrengthSessions('user-1')).toEqual(list)

    const detailQuery = query({ data: sessionRow(), error: null })
    supabaseMock.from.mockReturnValueOnce(detailQuery)
    const detail = await loadStrengthSession(sessionRow().id)
    expect(detail).toMatchObject({ id: sessionRow().id, name: 'Push day' })
    expect(detailQuery.eq).toHaveBeenCalledWith('id', sessionRow().id)
    expect(detailQuery.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(await getCachedStrengthSession('user-1', sessionRow().id)).toEqual(detail)

    // Invalid UUIDs are rejected locally without a query.
    expect(await loadStrengthSession('bad')).toBeNull()
  })

  it('serves stale cache when online reads fail with connectivity and handles deleted detail', async () => {
    const cached: StrengthSession = {
      id: sessionRow().id,
      name: 'Cached',
      notes: null,
      startedAt: '2026-12-31T08:00:00.000Z',
      endedAt: '2026-12-31T08:30:00.000Z',
      durationSec: 1800,
      timezone: 'UTC',
      localDate: '2026-12-31',
      isDeload: false,
      source: 'manual',
      sourceUid: null,
      clientUpdatedAt: '2026-12-31T08:30:00.000Z',
      updatedAt: '2026-12-31T08:30:00.000Z',
      exercises: [],
    }
    vi.stubGlobal('navigator', { onLine: true })
    await import('./strengthCache').then(async cache => {
      await cache.setCachedStrengthSession('user-1', cached)
      await cache.setCachedStrengthSessions('user-1', [cached])
    })
    supabaseMock.from.mockReturnValue(query({ data: null, error: new TypeError('Failed to fetch') }))
    expect(await loadStrengthSessions()).toEqual([cached])
    expect(await loadStrengthSession(cached.id)).toEqual(cached)

    // Successful server response without the row removes the cached detail.
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: null }))
    expect(await loadStrengthSession(cached.id)).toBeNull()
    expect(await getCachedStrengthSession('user-1', cached.id)).toBeNull()
  })

  it('deletes online via RPC and refreshes cache on permanent failure', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'deleted' }, error: null })
    const id = sessionRow().id
    await import('./strengthCache').then(cache => cache.setCachedStrengthSession('user-1', {
      id,
      name: 'Push day',
      notes: null,
      startedAt: '2026-12-31T08:00:00.000Z',
      endedAt: '2026-12-31T08:30:00.000Z',
      durationSec: 1800,
      timezone: 'UTC',
      localDate: '2026-12-31',
      isDeload: false,
      source: 'manual',
      sourceUid: null,
      clientUpdatedAt: '2026-12-31T08:30:00.000Z',
      updatedAt: '2026-12-31T08:30:00.000Z',
      exercises: [],
    }))
    await deleteStrengthSession(id)
    expect(supabaseMock.rpc).toHaveBeenCalledWith('delete_strength_session', { p_session_id: id })
    expect(await getCachedStrengthSession('user-1', id)).toBeNull()

    // Permanent failure refreshes from the server and does not queue a delete.
    supabaseMock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom', code: 'XX000' } })
    supabaseMock.from.mockReturnValueOnce(query({ data: sessionRow(), error: null }))
    await expect(deleteStrengthSession(id)).rejects.toMatchObject({ code: 'data' })
    expect(await listMutations('user-1')).toEqual([])
    expect(await getCachedStrengthSession('user-1', id)).toMatchObject({ id, name: 'Push day' })
  })
})
