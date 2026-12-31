import { Capacitor, registerPlugin } from '@capacitor/core'
import type { HcSessionRaw, HealthWritePayload, StrengthHealthWritePayload } from '../health/healthConnectMapping'

// ─── Health Connect plugin (Android, M9/M10) ─────────────────────────────────
// Kotlin: android/app/src/main/java/com/trakio/app/health/. Kept tiny: the
// sync logic is lib/health/healthSync.ts, loaded only on Android.

export type HcAvailability = 'available' | 'update_required' | 'unavailable'

export interface HcStatus {
  availability: HcAvailability
  /** Short names: exercise_write, exercise_read, route_write, route_read, distance_write, … */
  granted: string[]
}

export interface TrakioHealthConnectPlugin {
  getStatus(): Promise<HcStatus>
  /**
   * Opens the Health Connect permission screen for the write and/or read set.
   * (Not `requestPermissions`: that name belongs to Capacitor's own Plugin class.)
   */
  requestAccess(options: { write: boolean; read: boolean }): Promise<HcStatus>
  /** Health Connect's own settings (manage access, delete data), or the Play Store when an update is needed. */
  openHealthConnect(): Promise<void>
  /**
   * Inserts or replaces (by client record id and version) every record of one run.
   * Requires every permission the payload needs; missing permissions reject instead of
   * silently dropping channels.
   */
  writeRun(options: { payload: HealthWritePayload }): Promise<{ written: number }>
  /** Inserts or replaces one strength session (exercise_write permission only). */
  writeStrengthWorkout(options: { payload: StrengthHealthWritePayload }): Promise<{ written: number }>
  deleteRun(options: { clientRecordIds: string[] }): Promise<void>
  /**
   * Running sessions (not Trakio's) between the times, with their metrics from the same app.
   * `truncated` is true when Health Connect returned more sessions or records than the
   * plugin reads in one pass (older sessions or some metrics may be omitted).
   */
  readSessions(options: { startMs: number; endMs: number }): Promise<{ sessions: HcSessionRaw[]; truncated?: boolean }>
}

export const TrakioHealthConnect = registerPlugin<TrakioHealthConnectPlugin>('TrakioHealthConnect')

export function hasHealthConnect(): boolean {
  try {
    return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('TrakioHealthConnect')
  } catch {
    return false
  }
}

export type HealthRunEvent = { kind: 'saved' | 'edited' | 'deleted'; activityId: string }
export type HealthStrengthEvent = { kind: 'saved' | 'edited' | 'deleted'; sessionId: string }

/** Called after a run is saved, edited, deleted or restored. A no-op off Android; never throws. */
export function notifyHealthSync(event: HealthRunEvent): void {
  if (!hasHealthConnect()) return
  void import('../health/healthSync')
    .then(m => m.defaultHealthSync().onRunEvent(event))
    .catch(() => undefined)
}

/** Called after a strength session is saved, edited, deleted or restored. A no-op off Android; never throws. */
export function notifyStrengthHealthSync(event: HealthStrengthEvent): void {
  if (!hasHealthConnect()) return
  void import('../health/healthSync')
    .then(m => m.defaultHealthSync().onStrengthEvent(event))
    .catch(() => undefined)
}

/** At app start (signed in): send pending runs and, when enabled, import new sessions. */
export function startHealthSync(): void {
  if (!hasHealthConnect()) return
  void import('../health/healthSync')
    .then(m => m.defaultHealthSync().onAppOpen())
    .catch(() => undefined)
}
