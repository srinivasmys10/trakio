import { Capacitor, registerPlugin } from '@capacitor/core'
import { setRecordingStatus } from '../running/recordingStatus'

// ─── Native run recorder plugin (Android M5, iOS M12) ────────────────────────
// Java: android/app/src/main/java/com/trakio/app/run/; Swift:
// ios/App/App/TrakioRunRecorderPlugin.swift (same interface). Kept small and free of
// the track engine so the app shell can check for a running recording at
// startup without loading the recorder.

export type NativePermission = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale'
export type NativeMode = 'idle' | 'preview' | 'recording'
export type NativeProvider = 'fused' | 'gps' | 'corelocation'

export interface NativeRecorderStatus {
  mode: NativeMode
  location: NativePermission
  /** Precise (fine) location granted; approximate-only can be kilometres out. */
  precise: boolean
  notifications: NativePermission
  ignoringBatteryOptimizations: boolean
  playServices: boolean
  provider?: NativeProvider
  /** Set while recording. */
  sessionId?: string
  startedAtWall?: number
  /** A session file left behind when the app was killed (not running now). */
  recoverable?: { sessionId: string; startedAtWall: number }
  lastError?: string
  /** M6: the system Location switch. Optional so older native builds still type-check at runtime. */
  locationEnabled?: boolean
  /** M6: battery setting "Restricted" (Android 9+); the system may stop the recording. */
  backgroundRestricted?: boolean
  powerSaveMode?: boolean
  manufacturer?: string
  model?: string
  sdkInt?: number
  fieldTestMode?: boolean
}

export interface NativeFix {
  seq?: number
  tMs?: number
  wallMs?: number
  lat: number
  lon: number
  accM?: number
  speedMps?: number
  bearingDeg?: number
  altMslM?: number
  altEllipsoidM?: number
  vAccM?: number
  mock?: boolean
}

export interface NativeSamples {
  mode: NativeMode
  provider?: NativeProvider
  sessionId?: string
  /** Session time now (recording only), on the same clock as fix tMs. */
  nowMs?: number
  fixes: NativeFix[]
  /** M6: barometer samples after `afterBaroTMs` (hPa, session time). */
  baro?: NativeBaro[]
  /** M6: false while the system Location switch is off. */
  locationEnabled?: boolean
  /** M13: strap heart rate after `afterHrTMs` (Android). */
  hr?: { tMs: number; bpm: number }[]
}

export interface NativeBaro {
  tMs: number
  hPa: number
}

/** A recording whose raw files were kept in field-test mode (M6). */
export interface DiagnosticsSession {
  sessionId: string
  startedAtWall: number
  bytes: number
}

export interface DiagnosticsState {
  fieldTestMode: boolean
  batchScreenOff: boolean
  sessions: DiagnosticsSession[]
  device?: { manufacturer?: string; model?: string; androidRelease?: string; sdkInt?: number }
}

export interface TrakioRunRecorderPlugin {
  getStatus(): Promise<NativeRecorderStatus>
  requestLocation(): Promise<NativeRecorderStatus>
  requestNotifications(): Promise<NativeRecorderStatus>
  startPreview(): Promise<void>
  stopPreview(): Promise<void>
  startRecording(options: { sessionId: string; startedAtWall: number }): Promise<{ provider?: NativeProvider }>
  readSamples(options: { afterSeq?: number; afterTMs?: number; afterBaroTMs?: number; afterHrTMs?: number; sessionId?: string }): Promise<NativeSamples>
  stopRecording(): Promise<void>
  clearSession(options: { sessionId: string }): Promise<void>
  openAppSettings(): Promise<void>
  openBatterySettings(): Promise<void>
  /** M6 field-test mode (docs/m6-field-testing.md). Not used by normal recording. */
  getDiagnostics(): Promise<DiagnosticsState>
  setDiagnostics(options: { fieldTestMode?: boolean; batchScreenOff?: boolean; deleteKept?: boolean }): Promise<DiagnosticsState>
  /** Writes the kept session as spike-format JSONL in the app cache; `uri` is a file:// URI for the share sheet. */
  exportDiagnostics(options: { sessionId: string }): Promise<{ uri: string; fileName: string; bytes: number }>
  /** M13, Android only: Bluetooth heart-rate straps (standard Heart Rate service). */
  scanHeartRate?(options: { timeoutMs?: number }): Promise<{ devices: { id: string; name: string }[] }>
  connectHeartRate?(options: { id: string }): Promise<{ name: string }>
  disconnectHeartRate?(): Promise<void>
}

export const TrakioRunRecorder = registerPlugin<TrakioRunRecorderPlugin>('TrakioRunRecorder')

/** The native app platform recording runs (Android foreground service, iOS background location), or null. */
export function nativeRecorderPlatform(): 'android' | 'ios' | null {
  try {
    const platform = Capacitor.getPlatform()
    if ((platform === 'android' || platform === 'ios') && Capacitor.isPluginAvailable('TrakioRunRecorder')) return platform
  } catch {
    /* web */
  }
  return null
}

/** True in the native apps, where runs keep recording with the screen locked. */
export function hasNativeRecorder(): boolean {
  try {
    return nativeRecorderPlatform() !== null
  } catch {
    return false
  }
}

/**
 * At app start: if the native service is still recording (the app was closed
 * or its WebView recreated mid-run), show the "Recording · Return" pill so the
 * user can reattach on /record.
 */
export async function syncNativeRecordingStatus(plugin: TrakioRunRecorderPlugin = TrakioRunRecorder): Promise<void> {
  if (!hasNativeRecorder()) return
  try {
    const status = await plugin.getStatus()
    if (status.mode === 'recording') {
      setRecordingStatus({ active: true, paused: false, startedAtWall: status.startedAtWall ?? null })
    }
  } catch {
    /* plugin unavailable */
  }
}
