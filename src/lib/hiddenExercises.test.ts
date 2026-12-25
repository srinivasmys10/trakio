import { beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn() },
  authIdMock: vi.fn(),
}))
vi.mock('./supabase', () => ({ supabase: supabaseMock, supabaseUrl: 'https://project.supabase.co' }))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))
// No retries in these tests: failures surface straight away.
vi.mock('./db', () => ({
  runDb: async (op: () => PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await op()
    if (error) throw error
    return data
  },
}))

import {
  clearHiddenExercises, getHiddenExercises, hideExercise, loadHiddenExercises, subscribeHiddenExercises,
  unhideExercise, withoutHidden,
} from './hiddenExercises'
import type { ExerciseLibraryItem } from '../types'

type Result = { data: unknown; error: unknown }
function query(result: Result) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'upsert', 'delete']) q[method] = vi.fn(() => q)
  q.then = (resolve: (v: Result) => unknown, reject: (r: unknown) => unknown) => Promise.resolve(result).then(resolve, reject)
  return q
}

const ex = (id: number) => ({ id, name: `E${id}` }) as ExerciseLibraryItem

beforeEach(() => {
  vi.resetAllMocks()
  clearHiddenExercises()
  authIdMock.mockResolvedValue('user-1')
})

describe('withoutHidden', () => {
  it('drops hidden exercises and keeps the same array when nothing is hidden', () => {
    const list = [ex(1), ex(2), ex(3)]
    expect(withoutHidden(list, new Set([2])).map(e => e.id)).toEqual([1, 3])
    expect(withoutHidden(list, new Set())).toBe(list)
    expect(withoutHidden(list, null)).toBe(list)
  })
})

describe('loadHiddenExercises', () => {
  it('loads once per user and shares concurrent requests', async () => {
    supabaseMock.from.mockReturnValue(query({ data: [{ exercise_id: 4 }, { exercise_id: 9 }], error: null }))
    const [a, b] = await Promise.all([loadHiddenExercises(), loadHiddenExercises()])
    expect([...a]).toEqual([4, 9])
    expect(b).toBe(a)
    await loadHiddenExercises()
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
    expect(getHiddenExercises()).toBe(a)
  })

  it('starts empty again after sign-out', async () => {
    supabaseMock.from.mockReturnValue(query({ data: [{ exercise_id: 4 }], error: null }))
    await loadHiddenExercises()
    clearHiddenExercises()
    expect(getHiddenExercises()).toBeNull()
  })
})

describe('hide and unhide', () => {
  it('hides at once, saves for this user, and tells every screen', async () => {
    const listener = vi.fn()
    const stop = subscribeHiddenExercises(listener)
    const q = query({ data: null, error: null })
    supabaseMock.from.mockReturnValue(q)

    await hideExercise(5)
    expect(getHiddenExercises()?.has(5)).toBe(true)
    expect(q.upsert).toHaveBeenCalledWith({ user_id: 'user-1', exercise_id: 5 }, { onConflict: 'user_id,exercise_id', ignoreDuplicates: true })
    expect(listener).toHaveBeenCalled()

    await unhideExercise(5)
    expect(getHiddenExercises()?.has(5)).toBe(false)
    expect(q.delete).toHaveBeenCalled()
    expect(q.eq).toHaveBeenCalledWith('exercise_id', 5)
    stop()
  })

  it('puts things back when the request fails', async () => {
    supabaseMock.from.mockReturnValue(query({ data: null, error: { message: 'offline' } }))
    await expect(hideExercise(5)).rejects.toBeTruthy()
    expect(getHiddenExercises()?.has(5)).toBe(false)

    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: null }))
    await hideExercise(6)
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: { message: 'offline' } }))
    await expect(unhideExercise(6)).rejects.toBeTruthy()
    expect(getHiddenExercises()?.has(6)).toBe(true)
  })

  it('does not roll back into the next account’s hidden set', async () => {
    let resolveHide!: (value: Result) => void
    let markStarted!: () => void
    const started = new Promise<void>(resolve => { markStarted = resolve })
    const result = new Promise<Result>(resolve => { resolveHide = resolve })
    const hideQuery: Record<string, unknown> = {}
    hideQuery.upsert = vi.fn(() => hideQuery)
    hideQuery.then = (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => {
      markStarted()
      return result.then(resolve, reject)
    }
    supabaseMock.from
      .mockReturnValueOnce(hideQuery)
      .mockReturnValueOnce(query({ data: [{ exercise_id: 7 }], error: null }))

    const pending = hideExercise(5)
    await started
    expect(getHiddenExercises()?.has(5)).toBe(true)

    // User 1 signs out and user 2 loads their hidden set while user 1's request is in flight.
    authIdMock.mockResolvedValue('user-2')
    clearHiddenExercises()
    await loadHiddenExercises()
    expect([...(getHiddenExercises() ?? [])]).toEqual([7])

    resolveHide({ data: null, error: { message: 'offline' } })
    await expect(pending).rejects.toBeTruthy()
    expect([...(getHiddenExercises() ?? [])]).toEqual([7])
  })
})
