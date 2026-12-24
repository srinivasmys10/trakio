import { describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn() },
  authIdMock: vi.fn(),
}))
vi.mock('./supabase', () => ({ supabase: supabaseMock, supabaseUrl: 'https://project.supabase.co' }))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))
vi.mock('./db', () => ({
  runDb: async (op: () => PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await op()
    if (error) throw error
    return data
  },
}))
import { DEFAULT_SPLIT, SPLIT_PRESETS, splitFromPreset } from './weekSplit'
import { reconcileSplit, saveAccountSplit } from './weekSplitSync'

const custom = splitFromPreset(SPLIT_PRESETS[1], 3)
const local = (owner?: string) => JSON.stringify(owner === undefined ? { v: 1, days: custom } : { v: 1, days: custom, owner })

describe('reconcileSplit', () => {
  it('uses the account copy when there is one', () => {
    expect(reconcileSplit({ v: 1, days: DEFAULT_SPLIT }, local('a'), 'a')).toEqual({ split: DEFAULT_SPLIT, upload: false })
    expect(reconcileSplit(JSON.stringify({ v: 1, days: custom }), null, 'a').split).toEqual(custom)
  })

  it('uploads this user’s device copy, or a copy from before account sync, when the account has none', () => {
    expect(reconcileSplit(null, local('a'), 'a')).toEqual({ split: custom, upload: true })
    expect(reconcileSplit(null, local(), 'a')).toEqual({ split: custom, upload: true })
    // An unreadable account value is treated as missing.
    expect(reconcileSplit({ v: 9 }, local('a'), 'a').upload).toBe(true)
  })

  it('never takes another user’s device copy', () => {
    expect(reconcileSplit(null, local('b'), 'a')).toEqual({ split: DEFAULT_SPLIT, upload: false })
    expect(reconcileSplit(null, null, 'a')).toEqual({ split: DEFAULT_SPLIT, upload: false })
    expect(reconcileSplit(null, 'garbage', 'a')).toEqual({ split: DEFAULT_SPLIT, upload: false })
  })
})

describe('saveAccountSplit', () => {
  it('refuses to write when the signed-in account changed', async () => {
    authIdMock.mockResolvedValue('user-b')
    await expect(saveAccountSplit('user-a', custom)).rejects.toThrow(/account changed/i)
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('writes only to the captured owner when they are still signed in', async () => {
    authIdMock.mockResolvedValue('user-a')
    const q: Record<string, unknown> = {}
    for (const method of ['update', 'eq']) q[method] = vi.fn(() => q)
    q.then = (resolve: (v: { data: unknown; error: unknown }) => unknown) =>
      Promise.resolve({ data: null, error: null }).then(resolve)
    supabaseMock.from.mockReturnValue(q)

    await saveAccountSplit('user-a', custom)
    expect(q.update).toHaveBeenCalledWith({ week_split: { v: 1, days: custom } })
    expect(q.eq).toHaveBeenCalledWith('id', 'user-a')
  })
})
