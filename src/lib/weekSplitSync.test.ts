import { describe, expect, it, vi } from 'vitest'
vi.mock('./supabase', () => ({ supabase: {}, supabaseUrl: 'https://project.supabase.co' }))
vi.mock('./auth', () => ({ getAuthUserId: vi.fn() }))
import { DEFAULT_SPLIT, SPLIT_PRESETS, splitFromPreset } from './weekSplit'
import { reconcileSplit } from './weekSplitSync'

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
