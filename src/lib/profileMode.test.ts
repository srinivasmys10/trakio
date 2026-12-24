import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LS_KEYS } from './localStore'

vi.mock('./db', () => ({
  runDb: vi.fn(async () => { throw new Error('constraint violation') }),
}))
vi.mock('./auth', () => ({
  getAuthUserId: vi.fn(async () => 'user-1'),
}))
vi.mock('./supabase', () => ({ supabase: {} }))

import { loadPreferredMode, savePreferredMode } from './profileMode'

const store = new Map<string, string>()
const memoryStorage = {
  get length() { return store.size },
  clear: () => store.clear(),
  getItem: (key: string) => store.get(key) ?? null,
  key: (index: number) => [...store.keys()][index] ?? null,
  removeItem: (key: string) => { store.delete(key) },
  setItem: (key: string, value: string) => { store.set(key, value) },
}

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', memoryStorage)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('profileMode local fallback', () => {
  it('keeps a default on this device when the server rejects it', async () => {
    await expect(savePreferredMode('camp')).rejects.toThrow('constraint violation')
    expect(store.get(LS_KEYS.preferredMode)).toBe('camp')
    expect(store.get(LS_KEYS.preferredModePending)).toBe('camp')

    // On reload the pending local default opens before asking the server.
    await expect(loadPreferredMode()).resolves.toBe('camp')
  })

  it('ignores an invalid pending value and falls back to the server', async () => {
    store.set(LS_KEYS.preferredModePending, 'not-a-mode')
    await expect(loadPreferredMode()).rejects.toThrow('constraint violation')
  })

  it('clears the local default immediately when exiting to the standard app', async () => {
    await expect(savePreferredMode('camp')).rejects.toThrow('constraint violation')
    await expect(savePreferredMode(null)).rejects.toThrow('constraint violation')
    expect(store.get(LS_KEYS.preferredMode)).toBeUndefined()
    expect(store.get(LS_KEYS.preferredModePending)).toBeUndefined()
  })
})
