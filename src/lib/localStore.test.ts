import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearLocalUserData, readNumberSet, readString, readStringArray,
  writeNumberSet, writeString, writeStringArray, LS_KEYS,
} from './localStore'

function makeStorage(overrides: Partial<Storage> = {}): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: (k) => store.get(k) ?? null,
    key: (i) => [...store.keys()][i] ?? null,
    removeItem: (k) => { store.delete(k) },
    setItem: (k, v) => { store.set(k, v) },
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('localStore error handling', () => {
  it('returns safe defaults for missing or corrupt JSON', () => {
    vi.stubGlobal('localStorage', makeStorage())
    expect(readStringArray('missing')).toEqual([])
    localStorage.setItem('bad', '{not json')
    expect(readStringArray('bad')).toEqual([])
    localStorage.setItem('object', '{"a":1}')
    expect(readStringArray('object')).toEqual([])
    localStorage.setItem('mixed', JSON.stringify(['a', 1, null, 'b']))
    expect(readStringArray('mixed')).toEqual(['a', 'b'])
  })

  it('round-trips string arrays and finite number sets', () => {
    vi.stubGlobal('localStorage', makeStorage())
    writeStringArray('arr', ['x', 'y'])
    expect(readStringArray('arr')).toEqual(['x', 'y'])
    writeNumberSet('nums', new Set([1, 2, 3]))
    expect(readNumberSet('nums')).toEqual(new Set([1, 2, 3]))
    expect(readString('missing')).toBeNull()
    writeString('key', 'value')
    expect(readString('key')).toBe('value')
  })

  it('never throws when localStorage is blocked or quota is exceeded', () => {
    const throwing = makeStorage({
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => { throw new Error('SecurityError') },
    })
    vi.stubGlobal('localStorage', throwing)

    expect(readStringArray('k')).toEqual([])
    expect(readNumberSet('k')).toEqual(new Set())
    expect(readString('k')).toBeNull()
    expect(() => writeStringArray('k', ['a'])).not.toThrow()
    expect(() => writeString('k', 'v')).not.toThrow()
    expect(() => clearLocalUserData()).not.toThrow()
  })

  it('clears only user-scoped keys', () => {
    vi.stubGlobal('localStorage', makeStorage())
    localStorage.setItem(LS_KEYS.theme, 'dark')
    localStorage.setItem(LS_KEYS.favourites, '[1]')
    localStorage.setItem(LS_KEYS.preferredMode, 'paper')
    localStorage.setItem(LS_KEYS.preferredModePending, 'camp')
    localStorage.setItem(LS_KEYS.legacyMarathon, '["2026-10-05"]')
    localStorage.setItem(`${LS_KEYS.marathonPrefix}plan-a`, '["2026-10-05"]')
    localStorage.setItem(`${LS_KEYS.fieldlabPrefix}v1:user-1`, '{"experiments":[]}')
    localStorage.setItem(`${LS_KEYS.relayPrefix}v1:user-1`, '{"members":[]}')
    localStorage.setItem(`${LS_KEYS.gaugePrefix}checkin:user-1:2026-12-25`, '{"date":"2026-12-25"}')
    localStorage.setItem('other_app_key', 'keep')

    clearLocalUserData()
    expect(localStorage.getItem(LS_KEYS.theme)).toBe('dark')
    expect(localStorage.getItem('other_app_key')).toBe('keep')
    expect(localStorage.getItem(LS_KEYS.favourites)).toBeNull()
    expect(localStorage.getItem(LS_KEYS.preferredMode)).toBeNull()
    expect(localStorage.getItem(LS_KEYS.preferredModePending)).toBeNull()
    expect(localStorage.getItem(LS_KEYS.legacyMarathon)).toBeNull()
    expect(localStorage.getItem(`${LS_KEYS.marathonPrefix}plan-a`)).toBeNull()
    expect(localStorage.getItem(`${LS_KEYS.fieldlabPrefix}v1:user-1`)).toBeNull()
    expect(localStorage.getItem(`${LS_KEYS.relayPrefix}v1:user-1`)).toBeNull()
    expect(localStorage.getItem(`${LS_KEYS.gaugePrefix}checkin:user-1:2026-12-25`)).toBeNull()
  })
})
