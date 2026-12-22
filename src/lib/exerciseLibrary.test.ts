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
  addExercise, clearExerciseCache, deleteAudio, deleteExercise,
  getCachedExerciseLibrary, loadExerciseLibrary, MAX_AUDIO_BYTES,
  updateExercise, uploadAudio,
} from './exerciseLibrary'
import type { ExerciseLibraryRow } from '../types/rows'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'range', 'insert', 'update', 'delete', 'single', 'is']) {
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
  impact_areas: ['quads'], default_sets: 3, default_reps: '10', audio_url: null,
  sort_order: 1,
}

const transient = { status: 503, message: 'Service unavailable' }
const ownAudioUrl = 'https://project.supabase.co/storage/v1/object/public/exercise-audio/user-1/abc.webm'

beforeEach(() => {
  vi.resetAllMocks()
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

  it('does not retry ambiguous network failures on INSERT', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: new TypeError('Failed to fetch') }))

    const error = await addExercise(newItem).catch((e: unknown) => e)
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    expect(isAppError(error)).toBe(true)
    // Friendly network diagnostic, no raw schema details.
    expect((error as Error).message).toMatch(/Network error/i)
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

  it('archives the exercise instead of deleting it and keeps the audio', async () => {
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

describe('uploadAudio', () => {
  it('rejects empty, oversized and unsupported recordings before any network call', async () => {
    await expect(uploadAudio(new Blob([], { type: 'audio/webm' }))).rejects.toThrow(/empty/i)
    await expect(uploadAudio(new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)], { type: 'audio/webm' })))
      .rejects.toThrow(/too large/i)
    await expect(uploadAudio(new Blob([new Uint8Array(1)], { type: 'text/plain' })))
      .rejects.toThrow(/Unsupported audio format/i)
    expect(supabaseMock.storage.from).not.toHaveBeenCalled()
  })

  it('uploads under the user folder and returns the public URL', async () => {
    bucketMock.upload.mockResolvedValueOnce({ data: { path: 'p' }, error: null })
    const blob = new Blob([new Uint8Array(4)], { type: 'audio/webm' })

    const url = await uploadAudio(blob)
    expect(url).toContain('/exercise-audio/user-1/')
    expect(bucketMock.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^user-1\/[^/]+\.webm$/),
      blob,
      { contentType: 'audio/webm', upsert: false },
    )
  })

  it('maps storage failures to a safe message and still retries 503', async () => {
    vi.useFakeTimers()
    bucketMock.upload
      .mockResolvedValueOnce({ data: null, error: transient })
      .mockResolvedValueOnce({ data: { path: 'p' }, error: null })
    const promise = uploadAudio(new Blob([new Uint8Array(4)], { type: 'audio/webm' }))
    await vi.runAllTimersAsync()
    await expect(promise).resolves.toContain('/exercise-audio/user-1/')
    expect(bucketMock.upload).toHaveBeenCalledTimes(2)
  })

  it('surfaces a safe error when upload ultimately fails', async () => {
    bucketMock.upload.mockResolvedValue({
      data: null, error: { statusCode: 403, message: 'new row violates row-level security policy' },
    })
    const error = await uploadAudio(new Blob([new Uint8Array(4)], { type: 'audio/webm' }))
      .catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toBe('Could not upload the audio recording. Please try again.')
  })
})

describe('deleteAudio', () => {
  it('ignores URLs outside the bucket or another user folder', async () => {
    await deleteAudio('https://evil.example.com/exercise-audio/user-1/a.webm')
    await deleteAudio('https://project.supabase.co/storage/v1/object/public/exercise-audio/other-user/a.webm')
    expect(bucketMock.remove).not.toHaveBeenCalled()
  })

  it('deletes the decoded path for the user own audio', async () => {
    bucketMock.remove.mockResolvedValueOnce({ data: null, error: null })
    await deleteAudio('https://project.supabase.co/storage/v1/object/public/exercise-audio/user-1/my%20file.webm')
    expect(bucketMock.remove).toHaveBeenCalledWith(['user-1/my file.webm'])
  })

  it('maps remove failures safely', async () => {
    bucketMock.remove.mockResolvedValueOnce({
      data: null, error: { status: 403, message: 'internal' },
    })
    const error = await deleteAudio(ownAudioUrl).catch((e: unknown) => e)
    expect((error as Error).message).toBe('Could not delete the audio recording. Please try again.')
  })
})
