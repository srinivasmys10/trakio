import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('./supabase', () => ({ supabase: supabaseMock }))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))

import { loadFavourites, setFavourite } from './favourites'
import { LS_KEYS } from './localStore'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'upsert', 'delete', 'in']) {
    q[method] = vi.fn(() => q)
  }
  q.then = (
    resolve: (value: QueryResult) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject)
  return q
}

function makeStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: (k) => store.get(k) ?? null,
    key: (i) => [...store.keys()][i] ?? null,
    removeItem: (k) => { store.delete(k) },
    setItem: (k, v) => { store.set(k, v) },
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  authIdMock.mockResolvedValue('user-1')
  vi.stubGlobal('localStorage', makeStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('favourites (server-backed)', () => {
  it('loads the user favourites', async () => {
    const q = query({ data: [{ exercise_id: 7 }, { exercise_id: 9 }], error: null })
    supabaseMock.from.mockReturnValueOnce(q)

    expect(await loadFavourites()).toEqual(new Set([7, 9]))
    expect(q.select).toHaveBeenCalledWith('exercise_id')
    expect(q.eq).toHaveBeenCalledWith('user_id', 'user-1')
  })

  it('imports legacy localStorage favourites (only existing exercises) and clears the key', async () => {
    localStorage.setItem(LS_KEYS.favourites, JSON.stringify(['7', '9', '404']))
    const selectQ = query({ data: [], error: null })
    const libraryQ = query({ data: [{ id: 7 }, { id: 9 }], error: null })
    const upsertQ = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(selectQ).mockReturnValueOnce(libraryQ).mockReturnValueOnce(upsertQ)

    expect(await loadFavourites()).toEqual(new Set([7, 9]))
    expect(libraryQ.in).toHaveBeenCalledWith('id', [7, 9, 404])
    expect(upsertQ.upsert).toHaveBeenCalledWith(
      [
        { user_id: 'user-1', exercise_id: 7 },
        { user_id: 'user-1', exercise_id: 9 },
      ],
      { onConflict: 'user_id,exercise_id', ignoreDuplicates: true },
    )
    expect(localStorage.getItem(LS_KEYS.favourites)).toBeNull()
  })

  it('adds and removes favourites with owner-scoped filters', async () => {
    const addQ = query({ data: null, error: null })
    const removeQ = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(addQ).mockReturnValueOnce(removeQ)

    await setFavourite(7, true)
    expect(addQ.upsert).toHaveBeenCalledWith(
      { user_id: 'user-1', exercise_id: 7 },
      { onConflict: 'user_id,exercise_id', ignoreDuplicates: true },
    )

    await setFavourite(7, false)
    expect(removeQ.delete).toHaveBeenCalled()
    expect(removeQ.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(removeQ.eq).toHaveBeenCalledWith('exercise_id', 7)
  })
})
