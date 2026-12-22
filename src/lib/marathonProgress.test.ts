import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  loadMarathonProgress, marathonStorageKey, saveMarathonProgress,
  toggleMarathonDate,
} from './marathonProgress'
import { clearLocalUserData, LS_KEYS } from './localStore'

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
  vi.stubGlobal('localStorage', makeStorage())
})

describe('marathonProgress', () => {
  it('scopes storage keys per plan and sanitises the id', () => {
    expect(marathonStorageKey('sub-3-30')).toBe('trakio_marathon_v2_sub-3-30')
    expect(marathonStorageKey('../evil')).toBe('trakio_marathon_v2____evil')
    expect(marathonStorageKey('')).toBe('trakio_marathon_v2_default')
  })

  it('persists and reloads date-keyed progress per plan', () => {
    saveMarathonProgress('plan-a', ['2026-10-06', '2026-10-05'])
    expect([...loadMarathonProgress('plan-a')]).toEqual(['2026-10-05', '2026-10-06'])
    expect([...loadMarathonProgress('plan-b')]).toEqual([])
  })

  it('ignores malformed and out-of-plan dates', () => {
    localStorage.setItem(marathonStorageKey('plan-a'), JSON.stringify([
      '2026-10-05', 'not-a-date', '2026-02-30', 42,
    ]))
    expect([...loadMarathonProgress('plan-a')]).toEqual(['2026-10-05'])

    const valid = new Set(['2026-10-05'])
    expect([...loadMarathonProgress('plan-a', valid)]).toEqual(['2026-10-05'])
    expect(loadMarathonProgress('plan-a', new Set())).toEqual(new Set())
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

  it('clearLocalUserData removes user data and legacy keys but keeps theme', () => {
    localStorage.setItem(LS_KEYS.theme, 'light')
    localStorage.setItem(LS_KEYS.favourites, '[1]')
    localStorage.setItem(LS_KEYS.legacyMarathon, '["w1d1"]')
    saveMarathonProgress('plan-a', ['2026-10-05'])
    clearLocalUserData()
    expect(localStorage.getItem(LS_KEYS.theme)).toBe('light')
    expect(localStorage.getItem(LS_KEYS.favourites)).toBeNull()
    expect(localStorage.getItem(LS_KEYS.legacyMarathon)).toBeNull()
    expect(localStorage.getItem(marathonStorageKey('plan-a'))).toBeNull()
  })
})
