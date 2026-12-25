import { useSyncExternalStore } from 'react'
import { deviceTimezone } from '../../../lib/running/activityRecord'
import { createRecorder, type Recorder, type RecorderSnapshot } from '../../../lib/running/recorder'
import { setRecordingStatus } from '../../../lib/running/recordingStatus'
import { appendRecordingChunk, clearSavedRecording, saveRecordingMeta } from '../../../lib/offline/recordingStore'
import { browserLocation, browserVisibility, createBrowserWakeLock, newRecordingId } from './browserDeps'

// ─── One recorder per signed-in account, alive across page changes ───────────
// The recorder lives here, not in the /record component, so moving around the
// app keeps recording (as long as the tab stays visible); the shell shows a
// "Recording" pill that leads back. While recording, closing or reloading the
// tab asks for confirmation; if it happens anyway, /record offers recovery.

let current: { owner: string; recorder: Recorder; unsubscribe: () => void } | null = null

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

/** The recorder for this account (created on first use). */
export function getRecorder(owner: string): Recorder {
  if (current && current.owner === owner) return current.recorder
  disposeActiveRecorder()
  const recorder = createRecorder({
    ownerId: owner,
    location: browserLocation,
    wakeLock: createBrowserWakeLock(),
    visibility: browserVisibility,
    persistence: {
      saveMeta: saveRecordingMeta,
      appendChunk: (sessionId, index, fixes) => appendRecordingChunk(owner, sessionId, index, fixes),
      clear: () => clearSavedRecording(owner),
    },
    now: () => performance.now(),
    wall: () => Date.now(),
    newId: newRecordingId,
    timezone: deviceTimezone,
    every: (ms, fn) => {
      const id = setInterval(fn, ms)
      return () => clearInterval(id)
    },
  })
  const unsubscribe = recorder.subscribe(() => mirrorStatus(recorder.getSnapshot()))
  current = { owner, recorder, unsubscribe }
  return recorder
}

/** Stops GPS, timers and the unload guard (sign-out, account switch). Storage is left to account cleanup. */
export function disposeActiveRecorder(): void {
  if (!current) return
  current.unsubscribe()
  current.recorder.dispose()
  current = null
  setRecordingStatus({ active: false, paused: false, startedAtWall: null })
  guardUnload(false)
}

export function useRecorder(owner: string): { recorder: Recorder; snapshot: RecorderSnapshot } {
  const recorder = getRecorder(owner)
  const snapshot = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot, recorder.getSnapshot)
  return { recorder, snapshot }
}
