import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearLocalUserData, LS_KEYS } from '../../../lib/localStore'
import { DEFAULT_REPLAY_CLIP_PARTS } from './replayClipModel'
import { readReplayClipParts, writeReplayClipParts } from './replayClipPrefs'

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

describe('remembered replay clip parts', () => {
  it('shows every part by default and persists the selection on this device', () => {
    vi.stubGlobal('localStorage', makeStorage())
    expect(readReplayClipParts()).toEqual(DEFAULT_REPLAY_CLIP_PARTS)

    const chosen = { ...DEFAULT_REPLAY_CLIP_PARTS, summary: false, extras: false, date: false }
    writeReplayClipParts(chosen)
    expect(JSON.parse(localStorage.getItem(LS_KEYS.replayClipParts) ?? 'null')).toEqual(chosen)
    expect(readReplayClipParts()).toEqual(chosen)
    expect(DEFAULT_REPLAY_CLIP_PARTS.summary).toBe(true)
    expect(DEFAULT_REPLAY_CLIP_PARTS.date).toBe(true)
  })

  it('normalises partial or corrupt stored values back to usable parts', () => {
    vi.stubGlobal('localStorage', makeStorage())
    localStorage.setItem(LS_KEYS.replayClipParts, JSON.stringify({ title: false, pace: false }))
    expect(readReplayClipParts()).toEqual({
      ...DEFAULT_REPLAY_CLIP_PARTS, title: false, pace: false,
    })
    // Parts saved before header/footer existed default to visible.
    expect(readReplayClipParts().header).toBe(true)
    expect(readReplayClipParts().footer).toBe(true)
    localStorage.setItem(LS_KEYS.replayClipParts, JSON.stringify({ header: false, footer: false, source: false }))
    expect(readReplayClipParts()).toEqual({
      ...DEFAULT_REPLAY_CLIP_PARTS, header: false, footer: false, source: false,
    })
    localStorage.setItem(LS_KEYS.replayClipParts, '{not json')
    expect(readReplayClipParts()).toEqual(DEFAULT_REPLAY_CLIP_PARTS)
    localStorage.setItem(LS_KEYS.replayClipParts, JSON.stringify({ title: 'nope', progress: false }))
    expect(readReplayClipParts()).toEqual({
      ...DEFAULT_REPLAY_CLIP_PARTS, progress: false,
    })
  })

  it('is kept across sign-out like the other display preferences', () => {
    vi.stubGlobal('localStorage', makeStorage())
    writeReplayClipParts({ ...DEFAULT_REPLAY_CLIP_PARTS, source: false, extras: false })
    clearLocalUserData()
    expect(readReplayClipParts()).toEqual({
      ...DEFAULT_REPLAY_CLIP_PARTS, source: false, extras: false,
    })
  })

  it('never throws when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      ...makeStorage(),
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('QuotaExceededError') },
    })
    expect(readReplayClipParts()).toEqual(DEFAULT_REPLAY_CLIP_PARTS)
    expect(() => writeReplayClipParts({ ...DEFAULT_REPLAY_CLIP_PARTS, summary: false })).not.toThrow()
  })
})
