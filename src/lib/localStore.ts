// ─── Typed localStorage helpers ───────────────────────────────────────────────
// Every localStorage access goes through these helpers with validation, so a
// corrupt or stale value can never crash a component or leak between accounts.

export const LS_KEYS = {
  theme: 'run14k_theme',
  favourites: 'trakio_exercise_favourites_v1',
  marathonPrefix: 'trakio_marathon_v2_',
  legacyMarathon: 'marathon_completed_v1',
  preferredMode: 'trakio_mode_v1',
  /** A default-mode choice the server has not accepted yet (kept on this device only). */
  preferredModePending: 'trakio_mode_pending_v1',
  /** Running stats chart range in weeks (a device display preference, kept on sign-out). */
  runStatsRange: 'trakio_run_stats_range_v1',
  /** Running stats activity filter: all, run or walk (a device display preference). */
  runStatsActivity: 'trakio_run_stats_activity_v1',
  /** Route replay enters full screen when Play is pressed (a device display preference). */
  replayFullscreen: 'trakio_replay_fullscreen_v1',
  /** Which parts the shared route replay clip shows (a device display preference). */
  replayClipParts: 'trakio_replay_clip_parts_v1',
  /** Build-my-week split (a device preference, kept on sign-out). */
  weekSplit: 'trakio_week_split_v1',
  /** Gym place selected for filters and the plate calculator (device preference). */
  gymPlaceSelected: 'trakio_gym_place_selected_v1',
  /** Saved copy of the planner screen, painted before the app loads (screenSnapshot.ts). */
  screenSnapshot: 'trakio_screen_v1',
  /** Set to '1' to turn the screen snapshot off on this device. */
  snapshotOff: 'trakio_snapshot_off',
  /** Mode-native data caches (account-scoped, cleared on sign-out). */
  fieldlabPrefix: 'trakio:fieldlab:',
  relayPrefix: 'trakio:relay:',
  gaugePrefix: 'trakio:gauge:',
} as const

export function readStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((v): v is string => typeof v === 'string')
  } catch {
    return []
  }
}

export function writeStringArray(key: string, values: string[]): void {
  try { localStorage.setItem(key, JSON.stringify(values)) } catch { /* ignore quota/privacy errors */ }
}

export function readNumberSet(key: string): Set<number> {
  return new Set(readStringArray(key).map(Number).filter(Number.isFinite))
}

export function writeNumberSet(key: string, values: Set<number>): void {
  writeStringArray(key, [...values].map(String))
}

export function readString(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

export function writeString(key: string, value: string): void {
  try { localStorage.setItem(key, value) } catch { /* ignore */ }
}

/** Remove device-local data that must not survive sign-out. */
export function clearLocalUserData(): void {
  try {
    localStorage.removeItem(LS_KEYS.favourites)
    localStorage.removeItem(LS_KEYS.legacyMarathon)
    localStorage.removeItem(LS_KEYS.preferredMode)
    localStorage.removeItem(LS_KEYS.preferredModePending)
    localStorage.removeItem(LS_KEYS.screenSnapshot)
    localStorage.removeItem(LS_KEYS.gymPlaceSelected)
    const userPrefixes = [
      LS_KEYS.marathonPrefix,
      LS_KEYS.fieldlabPrefix,
      LS_KEYS.relayPrefix,
      LS_KEYS.gaugePrefix,
    ]
    const toRemove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && userPrefixes.some(prefix => key.startsWith(prefix))) toRemove.push(key)
    }
    for (const key of toRemove) localStorage.removeItem(key)
  } catch { /* ignore */ }
}
