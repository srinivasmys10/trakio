import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isAppError } from './errors'

const { supabaseMock, authIdMock, bucketMock } = vi.hoisted(() => {
  const bucketMock = {
    upload: vi.fn(),
    remove: vi.fn(),
    getPublicUrl: vi.fn(),
  }
  return {
    bucketMock,
    supabaseMock: {
      from: vi.fn(),
      storage: { from: vi.fn() },
    },
    authIdMock: vi.fn(),
  }
})

vi.mock('./supabase', () => ({
  supabase: supabaseMock,
  supabaseUrl: 'https://project.supabase.co',
}))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))

import {
  addExercise, clearExerciseCache, deleteExercise,
  getCachedExerciseLibrary, LIBRARY_PAGE_SIZE, loadExerciseLibrary, restoreExercise, subscribeExerciseLibrary, updateExercise,
} from './exerciseLibrary'
import { listLibraryDrafts } from './offline/drafts'
import { resetOfflineStorageForTests } from './offline/storage'
import type { ExerciseLibraryRow } from '../types/rows'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'range', 'insert', 'update', 'delete', 'single', 'is', 'not']) {
    q[method] = vi.fn(() => q)
  }
  q.then = (
    resolve: (value: QueryResult) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject)
  return q
}

const exRow: ExerciseLibraryRow = {
  id: 7, name: 'Squat', description: 'Bend', exercise_type: 'lower_body',
  impact_areas: ['quads'], default_sets: 3, default_reps: '10', audio_url: null,
  sort_order: 1, created_by: 'user-1', archived_at: null, created_at: '2026-01-01T00:00:00Z',
}

const newItem = {
  name: 'Squat', description: 'Bend', exercise_type: 'lower_body' as const,
  impact_areas: ['quads'], default_sets: 3, default_reps: '10',
  sort_order: 1,
}

const transient = { status: 503, message: 'Service unavailable' }

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  clearExerciseCache()
  authIdMock.mockResolvedValue('user-1')
  bucketMock.getPublicUrl.mockReturnValue({
    data: { publicUrl: 'https://project.supabase.co/storage/v1/object/public/exercise-audio/user-1/new.webm' },
  })
  supabaseMock.storage.from.mockReturnValue(bucketMock)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('loadExerciseLibrary', () => {
  it('caches successful loads and deduplicates concurrent requests', async () => {
    const q = query({ data: [exRow], error: null })
    supabaseMock.from.mockReturnValue(q)

    const [a, b] = await Promise.all([loadExerciseLibrary(), loadExerciseLibrary()])
    expect(a).toHaveLength(1)
    expect(a).toBe(b)
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    // Only active exercises are listed; archived rows stay resolvable in plans.
    expect(q.is).toHaveBeenCalledWith('archived_at', null)

    const c = await loadExerciseLibrary()
    expect(c).toBe(a)
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
  })

  it('retries transient failures and maps exhausted errors safely', async () => {
    vi.useFakeTimers()
    supabaseMock.from
      .mockReturnValueOnce(query({ data: null, error: transient }))
      .mockReturnValueOnce(query({ data: [exRow], error: null }))

    const promise = loadExerciseLibrary()
    await vi.runAllTimersAsync()
    await expect(promise).resolves.toHaveLength(1)
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)

    clearExerciseCache()
    supabaseMock.from.mockImplementation(() =>
      query({ data: null, error: { code: '42P01', message: 'relation "exercise_library" does not exist' } }))
    const error = await loadExerciseLibrary().catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toBe('Could not load the exercise library. Please try again.')
  })

  it('clears the inflight promise after a failure so the next call retries', async () => {
    supabaseMock.from
      .mockReturnValueOnce(query({ data: null, error: { status: 403, message: 'permission denied' } }))
      .mockReturnValueOnce(query({ data: [exRow], error: null }))

    await expect(loadExerciseLibrary()).rejects.toThrow(/Could not load/)
    const items = await loadExerciseLibrary()
    expect(items).toHaveLength(1)
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)
  })

  it('does not cache paginated pages (offset > 0)', async () => {
    supabaseMock.from.mockReturnValue(query({ data: [exRow], error: null }))
    await loadExerciseLibrary(10, 0)
    await loadExerciseLibrary(10, 10)
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)
  })

  it('loads every page so shared libraries larger than one page are complete', async () => {
    const rows: ExerciseLibraryRow[] = Array.from({ length: LIBRARY_PAGE_SIZE + 7 }, (_, i) => ({
      ...exRow, id: i + 1, name: `Exercise ${i + 1}`, sort_order: i,
    }))
    const ranges: Array<[number, number]> = []
    supabaseMock.from.mockImplementation(() => {
      let start = 0
      let end = LIBRARY_PAGE_SIZE - 1
      const q: Record<string, unknown> = {}
      for (const method of ['select', 'eq', 'order', 'is']) q[method] = vi.fn(() => q)
      q.range = vi.fn((from: number, to: number) => { start = from; end = to; ranges.push([from, to]); return q })
      q.then = (resolve: (v: QueryResult) => unknown) =>
        Promise.resolve({ data: rows.slice(start, end + 1), error: null }).then(resolve)
      return q
    })

    const items = await loadExerciseLibrary()
    expect(items).toHaveLength(LIBRARY_PAGE_SIZE + 7)
    expect(items[items.length - 1].name).toBe(`Exercise ${LIBRARY_PAGE_SIZE + 7}`)
    expect(ranges).toEqual([[0, LIBRARY_PAGE_SIZE - 1], [LIBRARY_PAGE_SIZE, LIBRARY_PAGE_SIZE * 2 - 1]])

    const cached = await loadExerciseLibrary()
    expect(cached).toBe(items)
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)
  })

  it('ignores an older in-flight load after clearExerciseCache', async () => {
    function deferredQuery() {
      let resolve!: (value: QueryResult) => void
      const result = new Promise<QueryResult>(r => { resolve = r })
      const q: Record<string, unknown> = {}
      for (const method of ['select', 'eq', 'order', 'range', 'is']) q[method] = vi.fn(() => q)
      q.then = (
        onFulfilled: (value: QueryResult) => unknown,
        onRejected: (reason: unknown) => unknown,
      ) => result.then(onFulfilled, onRejected)
      return { q, resolve }
    }

    const first = deferredQuery()
    const second = deferredQuery()
    supabaseMock.from.mockReturnValueOnce(first.q).mockReturnValueOnce(second.q)

    const oldPromise = loadExerciseLibrary()
    clearExerciseCache()
    const newPromise = loadExerciseLibrary()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)

    first.resolve({ data: [{ ...exRow, id: 1, name: 'Old' }], error: null })
    await expect(oldPromise).resolves.toEqual([expect.objectContaining({ id: 1 })])
    // The cleared load must not repopulate the cache, and must not detach the
    // newer in-flight request (calling again should still reuse it).
    expect(getCachedExerciseLibrary()).toBeNull()
    const joined = loadExerciseLibrary()
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)

    second.resolve({ data: [{ ...exRow, id: 2, name: 'New' }], error: null })
    await expect(newPromise).resolves.toEqual([expect.objectContaining({ id: 2, name: 'New' })])
    await expect(joined).resolves.toEqual([expect.objectContaining({ id: 2, name: 'New' })])
    expect(getCachedExerciseLibrary()).toEqual([expect.objectContaining({ id: 2, name: 'New' })])
  })
})

describe('addExercise', () => {
  it('inserts the sanitized fields and clears the cache on success', async () => {
    const q = query({ data: exRow, error: null })
    supabaseMock.from.mockReturnValue(q)

    const created = await addExercise({
      ...newItem,
      name: `  ${'x'.repeat(200)}  `,
      default_sets: 999,
      default_reps: '',
    })
    expect(created.id).toBe(7)
    expect(q.insert).toHaveBeenCalledWith(expect.objectContaining({
      created_by: 'user-1',
      name: 'x'.repeat(120),
      default_sets: 20,
      default_reps: '10',
    }))
  })

  it('keeps an ambiguous failed INSERT as an on-device draft without retrying', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: new TypeError('Failed to fetch') }))

    const created = await addExercise(newItem)
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    expect(created.id).toBeLessThan(0)
    expect(created.is_draft).toBe(true)
    expect(created).toMatchObject({ name: 'Squat', created_by: 'user-1' })
    const drafts = await listLibraryDrafts('user-1')
    expect(drafts).toHaveLength(1)
    expect(drafts[0].id).toBe(created.id)
  })

  it('retries a 503 on INSERT and succeeds', async () => {
    vi.useFakeTimers()
    supabaseMock.from
      .mockReturnValueOnce(query({ data: null, error: transient }))
      .mockReturnValueOnce(query({ data: exRow, error: null }))

    const promise = addExercise(newItem)
    await vi.runAllTimersAsync()
    await expect(promise).resolves.toMatchObject({ id: 7 })
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)
  })
})

describe('updateExercise', () => {
  it('maps update failures to the safe ownership message', async () => {
    supabaseMock.from.mockReturnValueOnce(query({
      data: null, error: { code: 'PGRST116', message: '0 rows returned' },
    }))
    const error = await updateExercise(7, {}).catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toBe('Could not update the exercise. You can only edit exercises you created.')
  })
})

describe('deleteExercise', () => {
  it('throws a forbidden error when no row was archived', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: [], error: null }))
    const error = await deleteExercise(7).catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toMatch(/only delete exercises you created/i)
  })

  it('archives the exercise instead of deleting it', async () => {
    const q = query({ data: [{ id: 7 }], error: null })
    supabaseMock.from.mockReturnValueOnce(q)

    await expect(deleteExercise(7)).resolves.toBeUndefined()
    expect(q.update).toHaveBeenCalledWith({ archived_at: expect.any(String) })
    expect(q.eq).toHaveBeenCalledWith('id', 7)
    expect(q.eq).toHaveBeenCalledWith('created_by', 'user-1')
    expect(q.is).toHaveBeenCalledWith('archived_at', null)
    expect(q.delete).not.toHaveBeenCalled()
    expect(bucketMock.remove).not.toHaveBeenCalled()
  })
})

describe('restoreExercise', () => {
  it('un-archives only your own archived exercise', async () => {
    const q = query({ data: [{ id: 7 }], error: null })
    supabaseMock.from.mockReturnValueOnce(q)

    await expect(restoreExercise(7)).resolves.toBeUndefined()
    expect(q.update).toHaveBeenCalledWith({ archived_at: null })
    expect(q.eq).toHaveBeenCalledWith('id', 7)
    expect(q.eq).toHaveBeenCalledWith('created_by', 'user-1')
    expect(q.not).toHaveBeenCalledWith('archived_at', 'is', null)
  })

  it('fails clearly when nothing was restored', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: [], error: null }))
    const error = await restoreExercise(7).catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toMatch(/could not be restored/i)
  })
})

describe('library change notifications', () => {
  it('tells every subscribed screen after a delete or restore, and stops after unsubscribing', async () => {
    const listener = vi.fn()
    const unsubscribe = subscribeExerciseLibrary(listener)

    supabaseMock.from.mockReturnValueOnce(query({ data: [{ id: 7 }], error: null }))
    await deleteExercise(7)
    supabaseMock.from.mockReturnValueOnce(query({ data: [{ id: 7 }], error: null }))
    await restoreExercise(7)
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    supabaseMock.from.mockReturnValueOnce(query({ data: [{ id: 7 }], error: null }))
    await deleteExercise(7)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('does not notify when the delete is refused', async () => {
    const listener = vi.fn()
    const unsubscribe = subscribeExerciseLibrary(listener)
    supabaseMock.from.mockReturnValueOnce(query({ data: [], error: null }))
    await deleteExercise(7).catch(() => undefined)
    expect(listener).not.toHaveBeenCalled()
    unsubscribe()
  })
})

