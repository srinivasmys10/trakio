import { useSyncExternalStore } from 'react'
import { deviceTimezone } from '../../../lib/running/activityRecord'
import { createRecorder, type Recorder, type RecorderSnapshot } from '../../../lib/running/recorder'
import { setRecordingStatus } from '../../../lib/running/recordingStatus'
import { appendRecordingChunk, clearSavedRecording, saveRecordingHeartRate, saveRecordingMeta } from '../../../lib/offline/recordingStore'
import { browserLocation, browserVisibility, createBrowserWakeLock, newRecordingId } from './browserDeps'
import { createAndroidRecorderDeps, type AndroidRecorderDeps } from './androidDeps'
import { TrakioRunRecorder, hasNativeRecorder, nativeRecorderPlatform } from '../../../lib/native/runRecorder'

// ─── One recorder per signed-in account, alive across page changes ───────────
// The recorder lives here, not in the /record component, so moving around the
// app keeps recording (as long as the tab stays visible); the shell shows a
// "Recording" pill that leads back. While recording, closing or reloading the
// tab asks for confirmation; if it happens anyway, /record offers recovery.

let current: { owner: string; recorder: Recorder; unsubscribe: () => void; android: AndroidRecorderDeps | null } | null = null

function onBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = ''
}

let guarding = false
function guardUnload(active: boolean) {
  if (typeof window === 'undefined' || active === guarding) return
  guarding = active
  if (active) window.addEventListener('beforeunload', onBeforeUnload)
  else window.removeEventListener('beforeunload', onBeforeUnload)
}

function mirrorStatus(snapshot: RecorderSnapshot) {
  const active = snapshot.phase === 'recording' || snapshot.phase === 'paused'
  setRecordingStatus({ active, paused: snapshot.phase === 'paused', startedAtWall: snapshot.startedAtWall })
  guardUnload(active || snapshot.phase === 'finished')
}

function every(ms: number, fn: () => void): () => void {
  const id = setInterval(fn, ms)
  return () => clearInterval(id)
}

function onAppResume(listener: () => void): () => void {
  const handler = () => { if (document.visibilityState === 'visible') listener() }
  document.addEventListener('visibilitychange', handler)
  return () => document.removeEventListener('visibilitychange', handler)
}

/** The recorder for this account (created on first use). On Android it drives the native foreground service. */
export function getRecorder(owner: string): Recorder {
  if (current && current.owner === owner) return current.recorder
  disposeActiveRecorder()
  const android = hasNativeRecorder()
    ? createAndroidRecorderDeps({ plugin: TrakioRunRecorder, perfNow: () => performance.now(), every, onResume: onAppResume })
    : null
  const indexedDbPersistence = {
    saveMeta: saveRecordingMeta,
    appendChunk: (sessionId: string, index: number, fixes: Parameters<typeof appendRecordingChunk>[3]) => appendRecordingChunk(owner, sessionId, index, fixes),
    saveHeartRate: (sessionId: string, samples: Parameters<typeof saveRecordingHeartRate>[2]) => saveRecordingHeartRate(owner, sessionId, samples),
    clearOrphans: () => clearSavedRecording(owner),
    onError: (error: unknown) => { console.warn('Recording persistence failed', error) },
  }
  const recorder = android
    ? createRecorder({
      ownerId: owner,
      location: android.location,
      wakeLock: android.wakeLock,
      visibility: android.visibility,
      persistence: {
        ...indexedDbPersistence,
        clear: async () => { await clearSavedRecording(owner); await android.clearNative() },
      },
      now: android.now,
      wall: () => Date.now(),
      newId: newRecordingId,
      timezone: deviceTimezone,
      every,
      platform: nativeRecorderPlatform() ?? 'android',
      provider: android.provider,
      backgroundRecording: true,
      hooks: android.hooks,
      sensors: android.sensors,
    })
    : createRecorder({
      ownerId: owner,
      location: browserLocation,
      wakeLock: createBrowserWakeLock(),
      visibility: browserVisibility,
      persistence: { ...indexedDbPersistence, clear: () => clearSavedRecording(owner) },
      now: () => performance.now(),
      wall: () => Date.now(),
      newId: newRecordingId,
      timezone: deviceTimezone,
      every,
    })
  android?.setHeartRateSink((bpm, tMs) => recorder.addHeartRate(bpm, tMs))
  const unsubscribe = recorder.subscribe(() => mirrorStatus(recorder.getSnapshot()))
  current = { owner, recorder, unsubscribe, android }
  return recorder
}

/** Android: hands barometer samples saved with a found session to the recorder (before restore). */
export function adoptNativeSensors(owner: string, found: { sessionId: string; baro: Parameters<AndroidRecorderDeps['adoptSensors']>[1] } | null): void {
  if (!found || !current || current.owner !== owner || !current.android) return
  current.android.adoptSensors(found.sessionId, found.baro)
}

/** Forgets an unfinished run that the user chose to discard (IndexedDB, and the native files on Android). */
export async function clearSavedRun(owner: string, sessionId: string | null): Promise<void> {
  await clearSavedRecording(owner)
  if (sessionId && hasNativeRecorder()) await TrakioRunRecorder.clearSession({ sessionId }).catch(() => undefined)
}

/** Stops GPS, timers and the unload guard (sign-out, account switch). Storage is left to account cleanup. */
export function disposeActiveRecorder(): void {
  if (!current) return
  current.unsubscribe()
  current.recorder.dispose()
  void current.android?.shutdown()
  current = null
  if (hasNativeRecorder()) void TrakioRunRecorder.disconnectHeartRate?.().catch(() => undefined)
  setRecordingStatus({ active: false, paused: false, startedAtWall: null })
  guardUnload(false)
}

/** Stops the recorder and waits for every in-flight persistence write (account cleanup). */
export async function disposeActiveRecorderAndFlush(): Promise<void> {
  const active = current
  if (!active) return
  current = null
  active.unsubscribe()
  active.recorder.dispose()
  try { await active.recorder.flushed() } catch { /* best-effort */ }
  await active.android?.shutdown().catch(() => undefined)
  if (hasNativeRecorder()) await TrakioRunRecorder.disconnectHeartRate?.().catch(() => undefined)
  setRecordingStatus({ active: false, paused: false, startedAtWall: null })
  guardUnload(false)
}

export function useRecorder(owner: string): { recorder: Recorder; snapshot: RecorderSnapshot } {
  const recorder = getRecorder(owner)
  const snapshot = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot, recorder.getSnapshot)
  return { recorder, snapshot }
}
