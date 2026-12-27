import { afterEach, describe, expect, it, vi } from 'vitest'
import { REPLAY_FULLSCREEN_DEFAULT, readReplayFullscreen, writeReplayFullscreen } from './deviceSettings'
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

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('device settings: replay full screen', () => {
  it('is on by default and persists the choice on this device', () => {
    vi.stubGlobal('localStorage', makeStorage())
    expect(REPLAY_FULLSCREEN_DEFAULT).toBe(true)
    expect(readReplayFullscreen()).toBe(true)

    writeReplayFullscreen(false)
    expect(localStorage.getItem(LS_KEYS.replayFullscreen)).toBe('false')
    expect(readReplayFullscreen()).toBe(false)

    writeReplayFullscreen(true)
    expect(readReplayFullscreen()).toBe(true)
  })

  it('treats an unknown stored value as the default', () => {
    vi.stubGlobal('localStorage', makeStorage())
    localStorage.setItem(LS_KEYS.replayFullscreen, 'maybe')
    expect(readReplayFullscreen()).toBe(REPLAY_FULLSCREEN_DEFAULT)
  })

  it('is kept across sign-out like the other display preferences', () => {
    vi.stubGlobal('localStorage', makeStorage())
    writeReplayFullscreen(false)
    clearLocalUserData()
    expect(localStorage.getItem(LS_KEYS.replayFullscreen)).toBe('false')
    expect(readReplayFullscreen()).toBe(false)
  })

  it('never throws when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      ...makeStorage(),
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('QuotaExceededError') },
    })
    expect(readReplayFullscreen()).toBe(REPLAY_FULLSCREEN_DEFAULT)
    expect(() => writeReplayFullscreen(false)).not.toThrow()
  })
})
