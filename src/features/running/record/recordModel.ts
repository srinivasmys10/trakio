import type { LocationErrorKind, WakeLockStatus } from '../../../lib/running/recorder'
import type { GpsSignal } from '../../../lib/running/trackTypes'
import type { RecordingBlocker } from './browserDeps'

// ─── Recorder screen text (pure) ──────────────────────────────────────────────

export interface Chip {
  tone: 'ready' | 'weak' | 'searching' | 'lost'
  text: string
}

export function gpsChip(signal: GpsSignal, accuracyM: number | null): Chip {
  const acc = accuracyM === null ? '' : ` · ±${Math.round(accuracyM)} m`
  switch (signal) {
    case 'ready': return { tone: 'ready', text: `GPS ready${acc}` }
    case 'weak': return { tone: 'weak', text: `Weak GPS${acc}` }
    case 'lost': return { tone: 'lost', text: 'GPS signal lost' }
    default: return { tone: 'searching', text: accuracyM === null ? 'Searching for GPS…' : `Searching for GPS${acc}` }
  }
}

export interface Problem {
  title: string
  body: string
}

/** Why recording can't start here, or null. */
export function recordingProblem(blocker: RecordingBlocker | null, locationError: LocationErrorKind | null, approximate: boolean): Problem | null {
  if (blocker === 'insecure') return { title: 'Recording needs a secure page', body: 'Open Trakio over https:// to use GPS.' }
  if (blocker === 'unsupported') return { title: 'GPS isn’t available', body: 'This browser can’t share your location. Try Chrome or Safari on your phone.' }
  if (blocker === 'desktop') {
    return { title: 'Record on your phone', body: 'Computers find their location from Wi-Fi, which is too rough to measure a run. Open Trakio on your phone to record; everything else works here.' }
  }
  if (locationError === 'denied') {
    return { title: 'Location is turned off for Trakio', body: 'Allow location for this site in your browser’s settings, then come back to this page.' }
  }
  if (approximate) {
    return { title: 'Precise location is off', body: 'Your phone is only sharing an approximate location, which can be kilometres out. Turn on precise location for your browser, then try again.' }
  }
  return null
}

export function wakeLockNote(status: WakeLockStatus): string {
  switch (status) {
    case 'held': return 'Keep Trakio open and the screen on. Your browser stops GPS when the screen locks.'
    case 'unsupported':
    case 'denied':
    case 'released':
      return 'Keep this screen on: your browser can’t do it for you. Raise the auto-lock time or tap the screen now and then.'
    default: return 'Keep Trakio open and the screen on while you run.'
  }
}

/** "3 min ago", "at 06:42" — when a recovered recording last saved. */
export function recoveredWhen(startedAtWall: number, nowWall: number): string {
  const minutes = Math.floor((nowWall - startedAtWall) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours} h ${minutes % 60} min ago` : `${Math.floor(hours / 24)} days ago`
}
