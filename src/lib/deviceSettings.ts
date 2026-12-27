import { LS_KEYS, readString, writeString } from './localStore'

// ─── Device settings ────────────────────────────────────────────────────────
// Display preferences that belong to this device (not the account), so they
// survive sign-out and work offline. The Settings menu edits these.

/** Route replay enters full screen when Play is pressed. On by default. */
export const REPLAY_FULLSCREEN_DEFAULT = true

export function readReplayFullscreen(): boolean {
  const stored = readString(LS_KEYS.replayFullscreen)
  if (stored === 'true') return true
  if (stored === 'false') return false
  return REPLAY_FULLSCREEN_DEFAULT
}

export function writeReplayFullscreen(enabled: boolean): void {
  writeString(LS_KEYS.replayFullscreen, enabled ? 'true' : 'false')
}
