import {
  createTrackProcessor, detectApproximateLocation, gpsSignalState, replayTrace,
  type AccuracySample, type TrackProcessor,
} from './trackProcessing'
import type {
  GpsSignal, KnownInterruption, LiveTrackState, ManualPause, ProcessedTrack, RawFix, RawTrace, TrackPoint,
} from './trackTypes'
import type { RecordingMeta, SavedRecording } from '../offline/recordingStore'

// ─── Run recorder (milestone M4; web now, the native recorders reuse it) ─────
// Owns one recording: GPS warm-up and status, the live track (through the same
// engine that saves the run), manual pause, hidden-page gaps, the screen wake
// lock, crash-safe persistence and recovery. No DOM or React: every platform
// API comes in through `RecorderDeps`, so it is unit-tested with fakes and the
// Android recorder (M5) can drive the same state machine.
//
// Times are milliseconds from Start on a monotonic clock. After a reload the
// monotonic clock restarts, so a recovered session measures elapsed time from
// the wall-clock start instead, and the time the page was gone becomes a gap.

export type LocationErrorKind = 'denied' | 'unavailable' | 'timeout'
export type LocationFix = Omit<RawFix, 'tMs'>

export interface LocationSource {
  /** Starts high-accuracy updates; returns a stop function. */
  start: (onFix: (fix: LocationFix) => void, onError: (kind: LocationErrorKind) => void) => () => void
}

export type WakeLockStatus = 'off' | 'held' | 'released' | 'unsupported' | 'denied'

export interface WakeLockControl {
  acquire: (onChange: (status: WakeLockStatus) => void) => void
  release: () => void
}

export interface VisibilitySource {
  isHidden: () => boolean
  subscribe: (listener: (hidden: boolean) => void) => () => void
}

export interface RecorderPersistence {
  saveMeta: (meta: RecordingMeta) => Promise<void>
  appendChunk: (sessionId: string, index: number, fixes: readonly RawFix[]) => Promise<void>
  clear: () => Promise<void>
}

export interface RecorderDeps {
  ownerId: string
  location: LocationSource
  wakeLock: WakeLockControl
  visibility: VisibilitySource
  persistence: RecorderPersistence
  /** Monotonic milliseconds (performance.now in browsers). */
  now: () => number
  /** Wall-clock epoch milliseconds. */
  wall: () => number
  /** A new RFC 4122 v4 UUID (becomes the activity id). */
  newId: () => string
  timezone: () => string
  /** Repeating timer; returns a cancel function. */
  every: (ms: number, fn: () => void) => () => void
}

export type RecorderPhase = 'idle' | 'warming' | 'recording' | 'paused' | 'finished'

export interface FinishedRecording {
  sessionId: string
  startedAtWall: number
  timezone: string
  processed: ProcessedTrack
  trace: RawTrace
}

export interface RecorderSnapshot {
  phase: RecorderPhase
  sessionId: string | null
  startedAtWall: number | null
  signal: GpsSignal
  accuracyM: number | null
  /** Approximate (or desktop Wi-Fi/IP) location: recording must not start. */
  approximate: boolean
  locationError: LocationErrorKind | null
  wakeLock: WakeLockStatus
  hidden: boolean
  autoPause: boolean
  live: LiveTrackState | null
  /** Accepted points for the live route. */
  points: readonly TrackPoint[]
  /** Hidden-page interruptions in this recording. */
  interruptions: number
  /** True when this session was restored after a reload or crash. */
  recovered: boolean
  /** The latest message for the screen reader live region. */
  announcement: { id: number; text: string } | null
  result: FinishedRecording | null
}

/** Flush buffered fixes at least this often, and after this many. */
export const FLUSH_EVERY_MS = 5_000
export const FLUSH_EVERY_FIXES = 5

function paceText(secondsPerKm: number | null): string {
  if (secondsPerKm === null || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return ''
  const s = Math.round(secondsPerKm)
  return `${Math.floor(s / 60)} minutes ${s % 60} seconds per kilometre`
}

export interface Recorder {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => RecorderSnapshot
  /** Starts GPS before Start so the signal is ready (and approximate location is caught). */
  warmUp: () => void
  /** Stops a warm-up that never started recording (leaving the page). */
  stopWarmUp: () => void
  setAutoPause: (enabled: boolean) => void
  start: () => boolean
  pause: () => void
  resume: () => void
  finish: () => FinishedRecording | null
  /** Restores a saved session; `resume` continues recording, otherwise it finishes at its last saved point. */
  restore: (saved: SavedRecording, options: { resume: boolean }) => FinishedRecording | null
  /** After the run is saved as an activity: forget the recording. */
  complete: () => Promise<void>
  discard: () => Promise<void>
  /** Resolves when everything buffered so far is persisted. */
  flushed: () => Promise<void>
  /** Stops all platform activity without touching storage (sign-out, account switch). */
  dispose: () => void
  /** Recomputes the snapshot now (tests; the 1 s timer does this while recording). */
  refresh: () => void
}

export function createRecorder(deps: RecorderDeps): Recorder {
  const listeners = new Set<() => void>()
  let phase: RecorderPhase = 'idle'
  let disposed = false
  let autoPause = true
  let recovered = false
  let sessionId: string | null = null
  let startedAtWall: number | null = null
  let timezone = deps.timezone()
  let t0 = 0
  let processor: TrackProcessor | null = null
  let result: FinishedRecording | null = null

  let stopLocation: (() => void) | null = null
  let stopVisibility: (() => void) | null = null
  let stopTimer: (() => void) | null = null
  let wakeLock: WakeLockStatus = 'off'
  let hidden = deps.visibility.isHidden()
  let locationError: LocationErrorKind | null = null

  // GPS status (warm-up and recording)
  const recentAccuracy: number[] = []
  const accuracySamples: AccuracySample[] = []
  let warmStart = 0
  let lastFixMono: number | null = null
  let everReady = false

  // Session data
  let allFixes: RawFix[] = []
  let manualPauses: ManualPause[] = []
  let pauseStartMs: number | null = null
  let interruptions: KnownInterruption[] = []
  let hiddenStartMs: number | null = null
  let hiddenCount = 0

  // Persistence
  let buffer: RawFix[] = []
  let chunkIndex = 0
  let lastFlushMono = 0
  let lastPersistedT = 0
  let chain: Promise<void> = Promise.resolve()

  // Announcements
  let announcement: RecorderSnapshot['announcement'] = null
  let announceSeq = 0
  let lastSplits = 0
  let lastAutoPaused = false

  let snapshot: RecorderSnapshot = build()

  const tNow = () => deps.now() - t0

  function signal(): GpsSignal {
    return gpsSignalState({
      nowMs: deps.now(), lastFixMs: lastFixMono, recentAccuracyM: recentAccuracy, everReady,
    })
  }

  function build(): RecorderSnapshot {
    const live = processor && (phase === 'recording' || phase === 'paused') ? processor.snapshot(tNow()) : null
    return {
      phase,
      sessionId,
      startedAtWall,
      signal: phase === 'idle' || phase === 'finished' ? 'searching' : signal(),
      accuracyM: recentAccuracy.length ? recentAccuracy[recentAccuracy.length - 1] : null,
      approximate: detectApproximateLocation(accuracySamples),
      locationError,
      wakeLock,
      hidden,
      autoPause,
      live,
      points: processor ? [...processor.points()] : [],
      interruptions: hiddenCount,
      recovered,
      announcement,
      result,
    }
  }

  function announce(text: string) {
    announcement = { id: ++announceSeq, text }
  }

  function emit() {
    if (disposed) return
    const next = build()
    const live = next.live
    if (live) {
      if (live.completedSplits.length > lastSplits) {
        const split = live.completedSplits[live.completedSplits.length - 1]
        announce(`Kilometre ${split.index} complete. ${paceText(split.paceSPerKm)}`.trim())
        next.announcement = announcement
      }
      if (phase === 'recording' && live.autoPaused !== lastAutoPaused) {
        announce(live.autoPaused ? 'Auto-paused' : 'Moving again')
        next.announcement = announcement
      }
      lastSplits = live.completedSplits.length
      lastAutoPaused = live.autoPaused
    }
    snapshot = next
    for (const listener of [...listeners]) listener()
  }

  // ─── Persistence ──────────────────────────────────────────────────────────

  function meta(): RecordingMeta | null {
    if (!sessionId || startedAtWall === null) return null
    return {
      id: sessionId,
      ownerId: deps.ownerId,
      startedAtWall,
      timezone,
      autoPause,
      paused: phase === 'paused',
      pauseStartMs,
      manualPauses: manualPauses.map(p => ({ ...p })),
      interruptions: interruptions.map(i => ({ ...i })),
      hiddenStartMs,
      chunkCount: chunkIndex,
      lastTMs: lastPersistedT,
      savedAtWall: deps.wall(),
    }
  }

  function persist() {
    if (disposed || !sessionId) return
    const batch = buffer
    buffer = []
    lastFlushMono = deps.now()
    const id = sessionId
    const index = batch.length ? chunkIndex++ : chunkIndex
    if (batch.length) lastPersistedT = Math.max(lastPersistedT, batch[batch.length - 1].tMs)
    lastPersistedT = Math.max(lastPersistedT, Math.max(0, tNow()))
    const m = meta()
    chain = chain.then(async () => {
      if (disposed) return
      if (batch.length) await deps.persistence.appendChunk(id, index, batch)
      if (m && !disposed) await deps.persistence.saveMeta(m)
    }).catch(() => { /* storage failures must never stop a recording */ })
  }

  // ─── Platform wiring ──────────────────────────────────────────────────────

  function onFix(fix: LocationFix) {
    if (disposed) return
    lastFixMono = deps.now()
    if (locationError !== 'denied') locationError = null
    if (typeof fix.accM === 'number' && Number.isFinite(fix.accM)) {
      recentAccuracy.push(fix.accM)
      if (recentAccuracy.length > 3) recentAccuracy.shift()
      if (recentAccuracy.length === 3 && recentAccuracy.every(a => a <= 20)) everReady = true
      const t = phase === 'warming' ? deps.now() - warmStart : tNow()
      accuracySamples.push({ tMs: t, accM: fix.accM })
      if (accuracySamples.length > 120) accuracySamples.shift()
    }
    if ((phase === 'recording' || phase === 'paused') && processor) {
      const raw: RawFix = { ...fix, tMs: Math.max(0, Math.round(tNow())) }
      allFixes.push(raw)
      buffer.push(raw)
      processor.pushFix(raw)
      if (buffer.length >= FLUSH_EVERY_FIXES) persist()
    }
    emit()
  }

  function onLocationError(kind: LocationErrorKind) {
    if (disposed) return
    locationError = kind
    if (kind === 'denied') {
      stopLocation?.()
      stopLocation = null
    }
    emit()
  }

  function startLocation() {
    if (!stopLocation) stopLocation = deps.location.start(onFix, onLocationError)
  }

  function acquireWakeLock() {
    deps.wakeLock.acquire((status) => {
      wakeLock = status
      emit()
    })
  }

  function onVisibility(isHidden: boolean) {
    hidden = isHidden
    if (phase !== 'recording' && phase !== 'paused') {
      emit()
      return
    }
    const t = Math.max(0, Math.round(tNow()))
    if (isHidden) {
      if (hiddenStartMs === null) hiddenStartMs = t
      persist()
    } else {
      if (hiddenStartMs !== null && t > hiddenStartMs) {
        const gap: KnownInterruption = { startMs: hiddenStartMs, endMs: t, reason: 'hidden_tab' }
        interruptions.push(gap)
        processor?.addInterruption(gap)
        hiddenCount++
        announce('Back in the app. The time the screen was off is not counted.')
      }
      hiddenStartMs = null
      acquireWakeLock()
      persist()
    }
    emit()
  }

  function beginSession() {
    stopVisibility = deps.visibility.subscribe(onVisibility)
    stopTimer = deps.every(1000, () => {
      if (phase === 'recording' && buffer.length && deps.now() - lastFlushMono >= FLUSH_EVERY_MS) persist()
      emit()
    })
    acquireWakeLock()
    startLocation()
  }

  function stopPlatform() {
    stopLocation?.()
    stopLocation = null
    stopVisibility?.()
    stopVisibility = null
    stopTimer?.()
    stopTimer = null
    deps.wakeLock.release()
    wakeLock = 'off'
  }

  function resetSession() {
    sessionId = null
    startedAtWall = null
    processor = null
    result = null
    recovered = false
    allFixes = []
    manualPauses = []
    pauseStartMs = null
    interruptions = []
    hiddenStartMs = null
    hiddenCount = 0
    buffer = []
    chunkIndex = 0
    lastPersistedT = 0
    lastSplits = 0
    lastAutoPaused = false
  }

  function finishNow(endMs: number): FinishedRecording | null {
    if (!processor || !sessionId || startedAtWall === null) return null
    const end = Math.max(0, Math.round(endMs))
    const closedPauses = [...manualPauses]
    if (pauseStartMs !== null && end > pauseStartMs) closedPauses.push({ startMs: pauseStartMs, endMs: end })
    const processed = processor.finish(end)
    stopPlatform()
    persist()
    result = {
      sessionId,
      startedAtWall,
      timezone,
      processed,
      trace: {
        fixes: [...allFixes],
        manualPauses: closedPauses,
        interruptions: interruptions.map(i => ({ ...i })),
        endMs: end,
        platform: 'web',
        provider: 'browser',
      },
    }
    phase = 'finished'
    announce('Run finished')
    emit()
    return result
  }

  // ─── Public API ───────────────────────────────────────────────────────────

  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    getSnapshot: () => snapshot,
    refresh: emit,

    warmUp: () => {
      if (disposed || phase !== 'idle') return
      phase = 'warming'
      warmStart = deps.now()
      locationError = null
      accuracySamples.length = 0
      startLocation()
      stopTimer = deps.every(1000, emit)
      emit()
    },

    stopWarmUp: () => {
      if (phase !== 'warming') return
      stopPlatform()
      phase = 'idle'
      emit()
    },

    setAutoPause: (enabled) => {
      if (phase === 'idle' || phase === 'warming') {
        autoPause = enabled
        emit()
      }
    },

    start: () => {
      if (disposed || (phase !== 'idle' && phase !== 'warming')) return false
      if (locationError === 'denied' || detectApproximateLocation(accuracySamples)) return false
      stopTimer?.()
      stopTimer = null
      resetSession()
      sessionId = deps.newId()
      startedAtWall = deps.wall()
      timezone = deps.timezone()
      t0 = deps.now()
      processor = createTrackProcessor({ autoPause })
      phase = 'recording'
      beginSession()
      announce('Recording started')
      persist()
      emit()
      return true
    },

    pause: () => {
      if (phase !== 'recording' || !processor) return
      const t = Math.max(0, Math.round(tNow()))
      processor.pause(t)
      pauseStartMs = t
      phase = 'paused'
      announce('Paused')
      persist()
      emit()
    },

    resume: () => {
      if (phase !== 'paused' || !processor) return
      const t = Math.max(0, Math.round(tNow()))
      if (pauseStartMs !== null && t > pauseStartMs) manualPauses.push({ startMs: pauseStartMs, endMs: t })
      processor.resume(t)
      pauseStartMs = null
      phase = 'recording'
      announce('Resumed')
      persist()
      emit()
    },

    finish: () => {
      if (phase !== 'recording' && phase !== 'paused') return null
      return finishNow(tNow())
    },

    restore: (saved, options) => {
      if (disposed || (phase !== 'idle' && phase !== 'warming')) return null
      stopPlatform()
      resetSession()
      const m = saved.meta
      sessionId = m.id
      startedAtWall = m.startedAtWall
      timezone = m.timezone
      autoPause = m.autoPause
      recovered = true
      allFixes = [...saved.fixes]
      manualPauses = m.manualPauses.map(p => ({ ...p }))
      interruptions = m.interruptions.map(i => ({ ...i }))
      hiddenCount = interruptions.filter(i => i.reason === 'hidden_tab').length
      chunkIndex = Math.max(m.chunkCount, saved.nextChunk ?? 0)
      const lastFix = allFixes.length ? allFixes[allFixes.length - 1].tMs : 0
      lastPersistedT = Math.max(m.lastTMs, lastFix)
      processor = createTrackProcessor({ autoPause })
      replayTrace(processor, { fixes: allFixes, manualPauses, interruptions, endMs: lastPersistedT })
      if (m.paused && m.pauseStartMs !== null) {
        processor.pause(m.pauseStartMs)
        pauseStartMs = m.pauseStartMs
      }
      if (!options.resume) {
        t0 = deps.now() - lastPersistedT
        phase = 'paused'
        return finishNow(lastPersistedT)
      }
      // Elapsed time continues from the wall-clock start; the time the page was gone is a gap.
      const elapsed = Math.max(lastPersistedT, deps.wall() - m.startedAtWall)
      t0 = deps.now() - elapsed
      if (!m.paused && elapsed > lastPersistedT) {
        const gap: KnownInterruption = { startMs: m.hiddenStartMs ?? lastPersistedT, endMs: Math.round(elapsed), reason: 'process_killed' }
        interruptions.push(gap)
        processor.addInterruption(gap)
      }
      phase = m.paused ? 'paused' : 'recording'
      lastSplits = processor.snapshot(elapsed).completedSplits.length
      beginSession()
      announce(m.paused ? 'Recovered your run. It is paused.' : 'Recovered your run. Recording again.')
      persist()
      emit()
      return null
    },

    complete: async () => {
      await chain
      await deps.persistence.clear().catch(() => undefined)
      resetSession()
      phase = 'idle'
      announcement = null
      emit()
    },

    discard: async () => {
      stopPlatform()
      await chain
      await deps.persistence.clear().catch(() => undefined)
      resetSession()
      phase = 'idle'
      announce('Run discarded')
      emit()
    },

    flushed: () => chain,

    dispose: () => {
      stopPlatform()
      disposed = true
      listeners.clear()
    },
  }
}
