import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('./supabase', () => ({ supabase: supabaseMock }))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))

import {
  loadMarathonProgress, marathonStorageKey, setMarathonDate, toggleMarathonDate,
} from './marathonProgress'
import { clearLocalUserData, LS_KEYS } from './localStore'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'upsert', 'delete']) {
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

describe('marathonProgress (server-backed)', () => {
  it('scopes legacy storage keys per plan and sanitises the id', () => {
    expect(marathonStorageKey('sub-3-30')).toBe('trakio_marathon_v2_sub-3-30')
    expect(marathonStorageKey('../evil')).toBe('trakio_marathon_v2____evil')
    expect(marathonStorageKey('')).toBe('trakio_marathon_v2_default')
  })

  it('loads date-keyed progress per plan and filters invalid dates', async () => {
    const q = query({
      data: [{ date: '2026-10-05' }, { date: '2026-10-06' }, { date: 'not-a-date' }],
      error: null,
    })
    supabaseMock.from.mockReturnValue(q)

    const loaded = await loadMarathonProgress('plan-a', new Set(['2026-10-05']))
    expect([...loaded]).toEqual(['2026-10-05'])
    expect(q.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(q.eq).toHaveBeenCalledWith('plan_id', 'plan-a')
  })

  it('imports legacy localStorage progress once and clears the key', async () => {
    const legacyKey = marathonStorageKey('plan-a')
    localStorage.setItem(legacyKey, JSON.stringify(['2026-10-05', 'bad', '2026-10-07']))
    const selectQ = query({ data: [], error: null })
    const upsertQ = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(selectQ).mockReturnValueOnce(upsertQ)

    const loaded = await loadMarathonProgress('plan-a', new Set(['2026-10-05', '2026-10-07']))
    expect([...loaded].sort()).toEqual(['2026-10-05', '2026-10-07'])
    expect(upsertQ.upsert).toHaveBeenCalledWith(
      [
        { user_id: 'user-1', plan_id: 'plan-a', date: '2026-10-05' },
        { user_id: 'user-1', plan_id: 'plan-a', date: '2026-10-07' },
      ],
      { onConflict: 'user_id,plan_id,date', ignoreDuplicates: true },
    )
    expect(localStorage.getItem(legacyKey)).toBeNull()
  })

  it('keeps the legacy key when importing fails', async () => {
    const legacyKey = marathonStorageKey('plan-a')
    localStorage.setItem(legacyKey, JSON.stringify(['2026-10-05']))
    supabaseMock.from
      .mockReturnValueOnce(query({ data: [], error: null }))
      .mockReturnValueOnce(query({ data: null, error: { status: 403, message: 'denied' } }))

    const loaded = await loadMarathonProgress('plan-a')
    expect([...loaded]).toEqual(['2026-10-05'])
    expect(localStorage.getItem(legacyKey)).not.toBeNull()
  })

  it('adds and removes individual dates with validated inputs', async () => {
    const addQ = query({ data: null, error: null })
    const removeQ = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(addQ).mockReturnValueOnce(removeQ)

    await setMarathonDate('plan-a', '2026-10-05', true)
    expect(addQ.upsert).toHaveBeenCalledWith(
      { user_id: 'user-1', plan_id: 'plan-a', date: '2026-10-05' },
      { onConflict: 'user_id,plan_id,date', ignoreDuplicates: true },
    )

    await setMarathonDate('plan-a', '2026-10-05', false)
    expect(removeQ.delete).toHaveBeenCalled()
    expect(removeQ.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(removeQ.eq).toHaveBeenCalledWith('plan_id', 'plan-a')
    expect(removeQ.eq).toHaveBeenCalledWith('date', '2026-10-05')

    await setMarathonDate('plan-a', 'not-a-date', true)
    await setMarathonDate('', '2026-10-05', true)
    expect(supabaseMock.from).toHaveBeenCalledTimes(2)
  })

  it('toggles dates immutably and validates input', () => {
    const valid = new Set(['2026-10-05', '2026-10-06'])
    const start = new Set<string>()
    const added = toggleMarathonDate(start, '2026-10-05', valid)
    expect(added.has('2026-10-05')).toBe(true)
    expect(start.size).toBe(0)
    const removed = toggleMarathonDate(added, '2026-10-05', valid)
    expect(removed.has('2026-10-05')).toBe(false)
    expect(toggleMarathonDate(added, '2026-12-31', valid).has('2026-12-31')).toBe(false)
    expect(toggleMarathonDate(added, 'bad', valid).size).toBe(1)
  })

  it('clearLocalUserData removes legacy user data but keeps theme', () => {
    localStorage.setItem(LS_KEYS.theme, 'light')
    localStorage.setItem(LS_KEYS.favourites, '[1]')
    localStorage.setItem(LS_KEYS.legacyMarathon, '["w1d1"]')
    localStorage.setItem(marathonStorageKey('plan-a'), '["2026-10-05"]')
    clearLocalUserData()
    expect(localStorage.getItem(LS_KEYS.theme)).toBe('light')
    expect(localStorage.getItem(LS_KEYS.favourites)).toBeNull()
    expect(localStorage.getItem(LS_KEYS.legacyMarathon)).toBeNull()
    expect(localStorage.getItem(marathonStorageKey('plan-a'))).toBeNull()
  })
})
