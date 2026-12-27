import { LS_KEYS, readString, writeString } from '../../../lib/localStore'
import {
  DEFAULT_REPLAY_CLIP_PARTS, normalizeReplayClipParts, type ReplayClipParts,
} from './replayClipModel'

// ─── Remembered replay-clip parts (device-local) ─────────────────────────────
// Which parts of the shared replay clip to show is a display preference for
// this device: it survives sign-out like the fullscreen replay setting.

export function readReplayClipParts(): ReplayClipParts {
  const stored = readString(LS_KEYS.replayClipParts)
  return stored ? normalizeReplayClipParts(stored) : { ...DEFAULT_REPLAY_CLIP_PARTS }
}

export function writeReplayClipParts(parts: ReplayClipParts): void {
  writeString(LS_KEYS.replayClipParts, JSON.stringify(normalizeReplayClipParts(parts)))
}
