import type { LocationErrorKind, WakeLockStatus } from '../../../lib/running/recorder'
import type { LiveTrackState, GpsSignal } from '../../../lib/running/trackTypes'
import { getUnits, METERS_PER_MILE } from '../../../lib/units'
import type { RecordingBlocker } from './browserDeps'
import type { NativeRecorderStatus } from '../../../lib/native/runRecorder'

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
  /** A button that fixes it (Android: ask for location, or open app settings). */
  action?: { label: string; kind: 'requestLocation' | 'openSettings' }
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
  if (locationError === 'off') {
    return { title: 'Location is switched off', body: 'Turn on Location in your phone’s quick settings, then come back to this screen.' }
  }
  if (locationError === 'unavailable') {
    return { title: 'GPS stopped unexpectedly', body: 'Location updates stopped. Check permissions and the Location switch, then try again.' }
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

/** Android: what stops recording before GPS can even start (location permission), or null. */
export function androidPermissionProblem(status: NativeRecorderStatus | null): Problem | null {
  if (!status) return null
  if (status.location !== 'granted') {
    const blocked = status.location === 'denied'
    return {
      title: 'Allow location to record',
      body: blocked
        ? 'Location is turned off for Trakio. Open settings and allow location “While using the app” with precise location on.'
        : 'Trakio uses precise location while you record. Choose “While using the app” and keep “Use precise location” on. Trakio never asks for “Allow all the time”.',
      action: blocked ? { label: 'Open settings', kind: 'openSettings' } : { label: 'Allow location', kind: 'requestLocation' },
    }
  }
  if (!status.precise) {
    return {
      title: 'Precise location is off',
      body: 'Trakio only has your approximate location, which can be kilometres out. In settings, open Location and turn on “Use precise location”.',
      action: { label: 'Open settings', kind: 'openSettings' },
    }
  }
  return null
}

/** The note shown while recording. */
export function recordingNote(backgroundRecording: boolean, wakeLock: WakeLockStatus, notificationsOff: boolean, platform: 'android' | 'ios' | 'web' = 'android'): { text: string; warn: boolean } {
  if (backgroundRecording && platform === 'ios') {
    return { text: 'Recording continues with the screen locked. iPhone shows the location indicator while Trakio records.', warn: false }
  }
  if (backgroundRecording) {
    return {
      text: notificationsOff
        ? 'Recording continues with the screen locked. Notifications are off for Trakio, so there’s no recording notification.'
        : 'Recording continues with the screen locked. A notification shows while Trakio records.',
      warn: false,
    }
  }
  return { text: wakeLockNote(wakeLock), warn: wakeLock !== 'held' }
}

/** While recording: the phone's Location switch was turned off (Android). */
export function locationOffNote(locationError: LocationErrorKind | null): string | null {
  if (locationError === 'off') {
    return 'Location is switched off, so nothing is being recorded. Turn it back on in quick settings; the time without GPS isn’t counted.'
  }
  if (locationError === 'unavailable') {
    return 'Location updates stopped unexpectedly. Your run is kept; check permissions or the Location switch.'
  }
  return null
}

/** Taps on the "Before you start" heading that open the field-test diagnostics (Android). */
export const DIAGNOSTICS_TAPS = 7

// ─── Live recorder display helpers (pure) ────────────────────────────────────

const pad2 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, '0')

/** Start card clock: "00:00", or "1:02:03" after an hour. */
export function formatShortClock(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`
}

/** Big live timer: fixed-width "HH:MM:SS" (the sample shows 00:00:04 at four seconds). */
export function formatLiveClock(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  return `${pad2(Math.floor(total / 3600))}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`
}

/** Pace without its unit, for labels that already say "(/km)" or "(/mi)". */
export function paceValue(secondsPerKm: number | null): string {
  if (secondsPerKm === null || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return '--:--'
  const imperial = getUnits() === 'imperial'
  const s = Math.round(imperial ? secondsPerKm * (METERS_PER_MILE / 1000) : secondsPerKm)
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`
}

/** Distance without its unit, for labels that already carry the unit. */
export function distanceValue(metres: number): string {
  const safe = Number.isFinite(metres) ? Math.max(0, metres) : 0
  return (getUnits() === 'imperial' ? safe / METERS_PER_MILE : safe / 1000).toFixed(2)
}

export function paceUnitLabel(): string {
  return getUnits() === 'imperial' ? '/mi' : '/km'
}

export function distanceUnitLabel(): string {
  return getUnits() === 'imperial' ? 'mi' : 'km'
}

export type SplitBarState = 'done' | 'current' | 'upcoming'

export interface SplitBar {
  key: string
  index: number
  state: SplitBarState
  /** Split pace without unit; "upcoming" slots have none. */
  pace: string | null
}

/**
 * Horizontal split strip: one bar per completed kilometre/mile, the one in
 * progress (even at 0 m, as on the sample start of a run), then placeholders
 * until there are at least `minSlots` bars.
 */
export function splitBarModel(live: LiveTrackState, minSlots = 3): SplitBar[] {
  const bars: SplitBar[] = live.completedSplits.map(sp => ({
    key: `done-${sp.index}`,
    index: sp.index,
    state: 'done',
    pace: paceValue(sp.paceSPerKm),
  }))
  const currentIndex = bars.length + 1
  bars.push({
    key: `current-${currentIndex}`,
    index: currentIndex,
    state: 'current',
    pace: paceValue(live.currentSplit?.paceSPerKm ?? null),
  })
  while (bars.length < Math.max(1, minSlots)) {
    const index = bars.length + 1
    bars.push({ key: `upcoming-${index}`, index, state: 'upcoming', pace: null })
  }
  return bars
}

/** Screen-reader summary for the split strip. */
export function splitBarsSummary(live: LiveTrackState): string {
  const unit = distanceUnitLabel()
  const name = unit === 'mi' ? 'Mile' : 'Kilometre'
  const done = live.completedSplits.map(sp => `${name} ${sp.index}: ${paceValue(sp.paceSPerKm)} per ${unit}`)
  const current = `${name} ${live.completedSplits.length + 1} in progress`
  return done.length ? `${done.join('. ')}. ${current}.` : `${current}.`
}
