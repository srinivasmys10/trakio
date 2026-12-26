import {
  createTrackProcessor, detectApproximateLocation, gpsSignalState, replayTrace,
  type AccuracySample, type TrackProcessor,
} from './trackProcessing'
import type {
  GpsSignal, KnownInterruption, LiveTrackState, LocationProvider, ManualPause, ProcessedTrack, RawFix, RawTrace,
  TimedValue, TrackPlatform, TrackPoint,
} from './trackTypes'
import type { RecordingMeta, SavedRecording } from '../offline/recordingStore'
import type { ActivityType } from './activityRecord'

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

/** `off`: the phone's Location switch is off (native only); fixes resume when it's back on. */
export type LocationErrorKind = 'denied' | 'unavailable' | 'timeout' | 'off'

/**
 * A fix from a location source. Browsers deliver fixes live and leave `tMs`
 * out (the recorder stamps them on arrival). Native recorders keep collecting
 * while the WebView is suspended and deliver late batches, so they set `tMs`
 * (ms from Start on their monotonic clock) and the recorder uses it as is.
 */
export type LocationFix = Omit<RawFix, 'tMs'> & { tMs?: number }

export interface LocationSource {
  /** Starts high-accuracy updates; returns a stop function. Fixes may arrive one at a time or in batches. */
  start: (onFixes: (fixes: readonly LocationFix[]) => void, onError: (kind: LocationErrorKind) => void) => () => void
  /** Delivers anything collected but not yet delivered (native sources; before Finish). */
  sync?: () => Promise<void>
}

/** Lets a native recorder run its own service alongside the state machine. */
export interface RecorderHooks {
  /** Recording began (`resumed` after recovery or reattaching). `elapsedMs` is the session time now. */
  onRecordingStart?: (info: { sessionId: string; startedAtWall: number; elapsedMs: number; lastFixTMs: number; resumed: boolean }) => void | Promise<void>
  /** Recording finished (the run is reviewed next; storage is cleared later by `persistence.clear`). */
  onRecordingFinish?: () => void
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
  saveHeartRate?: (sessionId: string, samples: readonly TimedValue[]) => Promise<void>
  /** Removes leftovers from a previous session before starting a fresh recording. */
  clearOrphans?: () => Promise<void>
  clear: () => Promise<void>
  /** Called when a background storage write fails (recording continues). */
  onError?: (error: unknown) => void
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
  /** Defaults to 'web'. */
  platform?: TrackPlatform
  /** Location provider in use (defaults to 'browser'). */
  provider?: () => LocationProvider
  /** True when recording continues with the screen locked (native foreground service). */
  backgroundRecording?: boolean
  hooks?: RecorderHooks
  /**
   * Sensor channels collected outside the location stream (Android barometer),
   * read once at Finish and added to the trace. Times are session ms.
   */
  sensors?: () => Pick<RawTrace, 'baroRelAltM'>
}

export type RecorderPhase = 'idle' | 'warming' | 'recording' | 'paused' | 'finished'

export interface FinishedRecording {
  sessionId: string
  activityType: ActivityType
  startedAtWall: number
  timezone: string
  processed: ProcessedTrack
  trace: RawTrace
}

export interface RecorderSnapshot {
  phase: RecorderPhase
  /** Chosen before Start; carried through recovery. */
  activityType: ActivityType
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
  /** Latest location fix, kept during warm-up too so the recorder map can centre on the user. */
  lastFix: { lat: number; lon: number } | null
  /** Latest strap heart rate (within 10 s), or null. */
  heartRateBpm: number | null
  /** True when this session was restored after a reload or crash. */
  recovered: boolean
  /** The latest message for the screen reader live region. */
  announcement: { id: number; text: string } | null
  result: FinishedRecording | null
  platform: TrackPlatform
  backgroundRecording: boolean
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
  start: (options?: { activityType?: ActivityType }) => boolean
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
  /** Pulls in fixes a native source collected but has not delivered yet (call before `finish`). */
  catchUp: () => Promise<void>
  /** Stops all platform activity without touching storage (sign-out, account switch). */
  dispose: () => void
  /** Recomputes the snapshot now (tests; the 1 s timer does this while recording). */
  refresh: () => void
  /** A heart-rate reading from a Bluetooth strap (M13); `tMs` for native batches, else now. Ignored unless recording. */
  addHeartRate: (bpm: number, tMs?: number) => void
}

export function createRecorder(deps: RecorderDeps): Recorder {
  const listeners = new Set<() => void>()
  let phase: RecorderPhase = 'idle'
  let disposed = false
  let autoPause = true
  let recovered = false
  let sessionId: string | null = null
  let activityType: ActivityType = 'run'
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
  /** Latest reported position (warm-up or recording) for the live map. */
  let lastFix: { lat: number; lon: number } | null = null

  // Session data
  let allFixes: RawFix[] = []
  let manualPauses: ManualPause[] = []
  let pauseStartMs: number | null = null
  let interruptions: KnownInterruption[] = []
  let hiddenStartMs: number | null = null
  let hiddenCount = 0
  /** Heart rate from a Bluetooth strap (M13), session ms. */
  let heartRate: TimedValue[] = []
  let lastHeartRateMono: number | null = null

  // Persistence
  let buffer: RawFix[] = []
  /** Number of chunks whose write has completed and is reflected in metadata. */
  let chunkIndex = 0
  /** Next chunk index to reserve for a queued write (advances synchronously). */
  let nextChunkIndex = 0
  let lastFlushMono = 0
  let lastPersistedT = 0
  /** Number of HR samples whose write has completed. */
  let lastSavedHrCount = 0
  /** Number of HR samples handed to a queued write. */
  let scheduledHrCount = 0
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
      activityType,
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
      lastFix: lastFix ? { ...lastFix } : null,
      heartRateBpm: lastHeartRateMono !== null && deps.now() - lastHeartRateMono <= 10_000 && heartRate.length ? heartRate[heartRate.length - 1].value : null,
      recovered,
      announcement,
      result,
      platform: deps.platform ?? 'web',
      backgroundRecording: deps.backgroundRecording ?? false,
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
      activityType,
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
    const index = batch.length ? nextChunkIndex++ : 0
    const eventT = Math.max(lastPersistedT, Math.max(0, Math.floor(tNow())))
    const hrSnapshot = heartRate.map(h => ({ ...h }))
    const hrBefore = scheduledHrCount
    if (hrSnapshot.length !== hrBefore) scheduledHrCount = hrSnapshot.length
    chain = chain.then(async () => {
      if (batch.length) {
        await deps.persistence.appendChunk(id, index, batch)
        if (sessionId === id) {
          // Advance chunk metadata only after the write succeeded.
          chunkIndex = Math.max(chunkIndex, index + 1)
          lastPersistedT = Math.max(lastPersistedT, batch[batch.length - 1].tMs)
        }
      }
      if (sessionId === id) lastPersistedT = Math.max(lastPersistedT, eventT)
      if (hrSnapshot.length !== hrBefore && deps.persistence.saveHeartRate) {
        await deps.persistence.saveHeartRate(id, hrSnapshot)
        if (sessionId === id) lastSavedHrCount = Math.max(lastSavedHrCount, hrSnapshot.length)
      }
      const m = meta()
      if (m && m.id === id) await deps.persistence.saveMeta(m)
    }).catch((error) => {
      // Storage failures must never stop a recording, but surface them to the host.
      deps.persistence.onError?.(error)
    })
  }

  // ─── Platform wiring ──────────────────────────────────────────────────────

  function onFixes(fixes: readonly LocationFix[]) {
    if (disposed || fixes.length === 0) return
    lastFixMono = deps.now()
    if (locationError !== 'denied') locationError = null
    const recordingNow = (phase === 'recording' || phase === 'paused') && processor !== null
    for (const fix of fixes) {
      if (Number.isFinite(fix.lat) && Number.isFinite(fix.lon)) lastFix = { lat: fix.lat, lon: fix.lon }
      const sourceT = typeof fix.tMs === 'number' && Number.isFinite(fix.tMs) ? fix.tMs : null
      if (typeof fix.accM === 'number' && Number.isFinite(fix.accM)) {
        recentAccuracy.push(fix.accM)
        if (recentAccuracy.length > 3) recentAccuracy.shift()
        if (recentAccuracy.length === 3 && recentAccuracy.every(a => a <= 20)) everReady = true
        const t = phase === 'warming' ? deps.now() - warmStart : sourceT ?? tNow()
        accuracySamples.push({ tMs: t, accM: fix.accM })
        if (accuracySamples.length > 120) accuracySamples.shift()
      }
      if (recordingNow && processor) {
        const tMs = Math.round(sourceT ?? Math.max(0, tNow()))
        if (tMs < 0) continue
        const raw: RawFix = { ...fix, tMs }
        allFixes.push(raw)
        buffer.push(raw)
        processor.pushFix(raw)
      }
    }
    if (buffer.length >= FLUSH_EVERY_FIXES) persist()
    emit()
  }

  function onLocationError(kind: LocationErrorKind) {
    if (disposed) return
    locationError = kind
    if (kind === 'denied') {
      stopLocation?.()
      stopLocation = null
    }
    // On Android/iOS a native `unavailable` means the background service
    // stopped (or could not start): end the JS session instead of counting time
    // with no location source. The saved recording stays on disk for recovery.
    if (kind === 'unavailable' && deps.backgroundRecording && (phase === 'recording' || phase === 'paused')) {
      persist()
      stopPlatform()
      deps.hooks?.onRecordingFinish?.()
      resetSession()
      phase = 'idle'
      locationError = 'unavailable'
      announce('Recording stopped unexpectedly')
      emit()
      return
    }
    emit()
  }

  function startLocation() {
    if (!stopLocation) stopLocation = deps.location.start(onFixes, onLocationError)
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
      const dirty = buffer.length > 0 || heartRate.length !== lastSavedHrCount
      if (phase === 'recording' && dirty && deps.now() - lastFlushMono >= FLUSH_EVERY_MS) persist()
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
    activityType = 'run'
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
    heartRate = []
    lastHeartRateMono = null
    buffer = []
    chunkIndex = 0
    nextChunkIndex = 0
    lastPersistedT = 0
    lastSavedHrCount = 0
    scheduledHrCount = 0
    lastSplits = 0
    lastAutoPaused = false
    recentAccuracy.length = 0
    accuracySamples.length = 0
    everReady = false
    lastFixMono = null
    lastFix = null
    locationError = null
    warmStart = 0
  }

  function finishNow(endMs: number): FinishedRecording | null {
    if (!processor || !sessionId || startedAtWall === null) return null
    const end = Math.max(0, Math.round(endMs))
    const closedPauses = [...manualPauses]
    if (pauseStartMs !== null && end > pauseStartMs) closedPauses.push({ startMs: pauseStartMs, endMs: end })
    const baro = (deps.sensors?.().baroRelAltM ?? [])
      .filter(b => Number.isFinite(b.tMs) && Number.isFinite(b.value) && b.tMs >= 0 && b.tMs <= end)
      .sort((a, b) => a.tMs - b.tMs)
    for (const b of baro) processor.pushBaro(b.tMs, b.value)
    const processed = processor.finish(end)
    stopPlatform()
    deps.hooks?.onRecordingFinish?.()
    persist()
    result = {
      sessionId,
      activityType,
      startedAtWall,
      timezone,
      processed,
      trace: {
        fixes: [...allFixes],
        manualPauses: closedPauses,
        interruptions: interruptions.map(i => ({ ...i })),
        endMs: end,
        platform: deps.platform ?? 'web',
        provider: deps.provider?.() ?? 'browser',
        ...(baro.length > 0 ? { baroRelAltM: baro } : {}),
        ...(heartRate.length > 0 ? { heartRateBpm: heartRate.map(h => ({ ...h })) } : {}),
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

    addHeartRate: (bpm, tMs) => {
      if (disposed || !processor || (phase !== 'recording' && phase !== 'paused')) return
      if (!Number.isFinite(bpm) || bpm < 20 || bpm > 250) return
      const t = Math.round(typeof tMs === 'number' && Number.isFinite(tMs) ? tMs : Math.max(0, tNow()))
      if (heartRate.length && t <= heartRate[heartRate.length - 1].tMs) return
      heartRate.push({ tMs: t, value: bpm })
      processor.pushHeartRate(t, bpm)
      lastHeartRateMono = deps.now()
      if (heartRate.length !== lastSavedHrCount && deps.now() - lastFlushMono >= FLUSH_EVERY_MS) persist()
      emit()
    },

    warmUp: () => {
      if (disposed || phase !== 'idle') return
      phase = 'warming'
      warmStart = deps.now()
      locationError = null
      recentAccuracy.length = 0
      accuracySamples.length = 0
      everReady = false
      lastFixMono = null
      lastFix = null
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

    start: (options) => {
      if (disposed || (phase !== 'idle' && phase !== 'warming')) return false
      if (locationError === 'denied' || detectApproximateLocation(accuracySamples)) return false
      stopTimer?.()
      stopTimer = null
      resetSession()
      if (deps.persistence.clearOrphans) {
        chain = chain.then(() => deps.persistence.clearOrphans?.()).catch((error) => { deps.persistence.onError?.(error) })
      }
      sessionId = deps.newId()
      activityType = options?.activityType ?? 'run'
      startedAtWall = deps.wall()
      timezone = deps.timezone()
      t0 = deps.now()
      processor = createTrackProcessor({ autoPause })
      phase = 'recording'
      const startedId = sessionId
      const started = deps.hooks?.onRecordingStart?.({ sessionId: startedId, startedAtWall, elapsedMs: 0, lastFixTMs: -1, resumed: false })
      if (started && typeof (started as Promise<void>).then === 'function') {
        void Promise.resolve(started).catch(() => {
          if (phase === 'recording' && sessionId === startedId) {
            stopPlatform()
            deps.hooks?.onRecordingFinish?.()
            if (deps.persistence.clear) {
              chain = chain.then(() => deps.persistence.clear?.()).catch((error) => { deps.persistence.onError?.(error) })
            }
            resetSession()
            phase = 'idle'
            locationError = 'unavailable'
            announce('Recording could not start')
            emit()
          }
        })
      }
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
      activityType = m.activityType ?? 'run'
      startedAtWall = m.startedAtWall
      timezone = m.timezone
      autoPause = m.autoPause
      recovered = true
      allFixes = [...saved.fixes]
      const restoredFix = allFixes.length ? allFixes[allFixes.length - 1] : null
      lastFix = restoredFix && Number.isFinite(restoredFix.lat) && Number.isFinite(restoredFix.lon)
        ? { lat: restoredFix.lat, lon: restoredFix.lon }
        : null
      manualPauses = m.manualPauses.map(p => ({ ...p }))
      interruptions = m.interruptions.map(i => ({ ...i }))
      hiddenCount = interruptions.filter(i => i.reason === 'hidden_tab').length
      chunkIndex = Math.max(m.chunkCount, saved.nextChunk ?? 0)
      nextChunkIndex = chunkIndex
      const lastFixT = allFixes.length ? allFixes[allFixes.length - 1].tMs : 0
      lastPersistedT = Math.max(m.lastTMs, lastFixT)
      const savedHr = [...(saved.heartRate ?? [])]
        .filter(h => Number.isFinite(h.tMs) && Number.isFinite(h.value))
        .sort((a, b) => a.tMs - b.tMs)
      heartRate = savedHr
      lastSavedHrCount = savedHr.length
      scheduledHrCount = savedHr.length
      processor = createTrackProcessor({ autoPause })
      replayTrace(processor, { fixes: allFixes, manualPauses, interruptions, endMs: lastPersistedT })
      for (const h of savedHr) {
        if (h.tMs >= 0 && h.tMs <= lastPersistedT) processor.pushHeartRate(h.tMs, h.value)
      }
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
      const resumedStart = deps.hooks?.onRecordingStart?.({
        sessionId: m.id, startedAtWall: m.startedAtWall, elapsedMs: Math.round(elapsed),
        lastFixTMs: allFixes.length ? allFixes[allFixes.length - 1].tMs : -1, resumed: true,
      })
      if (resumedStart && typeof (resumedStart as Promise<void>).then === 'function') {
        void Promise.resolve(resumedStart).catch(() => {
          if (sessionId === m.id) {
            stopPlatform()
            deps.hooks?.onRecordingFinish?.()
            resetSession()
            phase = 'idle'
            locationError = 'unavailable'
            announce('Recording could not resume')
            emit()
          }
        })
      }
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

    catchUp: async () => {
      if (phase !== 'recording' && phase !== 'paused') return
      await deps.location.sync?.()
    },

    dispose: () => {
      stopPlatform()
      disposed = true
      listeners.clear()
    },
  }
}
