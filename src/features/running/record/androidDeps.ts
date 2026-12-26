import type { LocationErrorKind, LocationFix, LocationSource, RecorderHooks, VisibilitySource, WakeLockControl } from '../../../lib/running/recorder'
import type { LocationProvider, RawFix, RawTrace, TimedValue } from '../../../lib/running/trackTypes'
import type { RecordingMeta, SavedRecording } from '../../../lib/offline/recordingStore'
import type { NativeBaro, NativeFix, NativeRecorderStatus, TrakioRunRecorderPlugin } from '../../../lib/native/runRecorder'
import { pressureAltitudeM } from '../../../lib/running/spikeTrace'

// ─── Native (Android service, iOS plugin): the recorder's platform APIs ────────
// Named for Android, where it started; the iOS plugin (M12) has the same interface.
// The foreground service (RunRecorderService.java) owns GPS and keeps
// collecting with the screen locked; this adapter feeds its fixes into the
// same JS state machine the browser uses (lib/running/recorder.ts):
//   • warm-up: the service runs in preview mode; fixes are polled by seq;
//   • recording: fixes carry the service's session time (tMs) and are polled
//     by tMs, about once a second while the app is visible and in one catch-up
//     batch whenever it returns from the background;
//   • the recorder's clock is re-synced to the service's session time on every
//     poll, so elapsed time stays right even after the WebView was suspended.
// No wake lock and no hidden-page gaps: the screen may lock.
// M6: barometer samples are polled alongside the fixes (or adopted from the
// session file on recovery) and handed to the recorder at Finish; a Location
// switch turned off is reported as the `off` location error.

export interface AndroidDepsOptions {
  plugin: TrakioRunRecorderPlugin
  /** Monotonic ms (performance.now). */
  perfNow: () => number
  every: (ms: number, fn: () => void) => () => void
  /** Calls `listener` when the app returns to the foreground; returns an unsubscribe. */
  onResume: (listener: () => void) => () => void
}

export interface AndroidRecorderDeps {
  location: LocationSource
  wakeLock: WakeLockControl
  visibility: VisibilitySource
  hooks: RecorderHooks
  now: () => number
  provider: () => LocationProvider
  /** Deletes the native session files (after saving or discarding). */
  clearNative: () => Promise<void>
  /** Stops polling and the service, deletes the session (sign-out). */
  shutdown: () => Promise<void>
  /** Barometer channel for the recorder at Finish (relative altitude from the first sample). */
  sensors: () => Pick<RawTrace, 'baroRelAltM'>
  /** Adds barometer samples read from a session file (recovery, reattach). */
  adoptSensors: (sessionId: string, baro: readonly NativeBaro[]) => void
  /** Where strap heart rate from the native side goes (M13; the recorder's addHeartRate). */
  setHeartRateSink: (sink: ((bpm: number, tMs: number) => void) | null) => void
}

/** Barometer pressure → altitude relative to the first sample, in time order. */
export function baroToRelativeAltitude(samples: readonly NativeBaro[]): TimedValue[] {
  const sorted = samples
    .filter(s => Number.isFinite(s.tMs) && s.tMs >= 0 && Number.isFinite(s.hPa) && s.hPa > 300 && s.hPa < 1100)
    .sort((a, b) => a.tMs - b.tMs)
  if (sorted.length === 0) return []
  const reference = sorted[0].hPa
  const out: TimedValue[] = []
  for (const s of sorted) {
    if (out.length && s.tMs <= out[out.length - 1].tMs) continue
    out.push({ tMs: s.tMs, value: Math.round(pressureAltitudeM(s.hPa, reference) * 100) / 100 })
  }
  return out
}

export const POLL_MS = 1000

function toLocationFix(f: NativeFix, withTime: boolean): LocationFix {
  const fix: LocationFix = { lat: f.lat, lon: f.lon }
  if (withTime && typeof f.tMs === 'number') fix.tMs = f.tMs
  if (typeof f.wallMs === 'number') fix.wallMs = f.wallMs
  if (typeof f.accM === 'number') fix.accM = f.accM
  if (typeof f.speedMps === 'number') fix.speedMps = f.speedMps
  if (typeof f.bearingDeg === 'number') fix.bearingDeg = f.bearingDeg
  if (typeof f.altMslM === 'number') fix.altMslM = f.altMslM
  if (typeof f.altEllipsoidM === 'number') fix.altEllipsoidM = f.altEllipsoidM
  if (typeof f.vAccM === 'number') fix.vAccM = f.vAccM
  if (f.mock === true) fix.mock = true
  return fix
}

export function nativeFixToRaw(f: NativeFix): RawFix | null {
  if (typeof f.tMs !== 'number' || !Number.isFinite(f.tMs) || f.tMs < 0) return null
  const fix = toLocationFix(f, true)
  return { ...fix, tMs: f.tMs }
}

export function createAndroidRecorderDeps(options: AndroidDepsOptions): AndroidRecorderDeps {
  const { plugin, perfNow } = options
  let offset = 0
  const now = () => perfNow() + offset

  let recording = false
  let sessionId: string | null = null
  let sessionT0: number | null = null
  let tCursor = -1
  let previewCursor = -1
  let provider: LocationProvider = 'fused'
  let deliver: ((fixes: readonly LocationFix[]) => void) | null = null
  let reportError: ((kind: LocationErrorKind) => void) | null = null
  let stopTimer: (() => void) | null = null
  let stopResume: (() => void) | null = null
  let inflight: Promise<void> | null = null
  const baro = new Map<number, NativeBaro>()
  let baroCursor = -1
  let hrCursor = -1
  let hrSink: ((bpm: number, tMs: number) => void) | null = null
  const addBaro = (samples: readonly NativeBaro[] | undefined) => {
    for (const b of samples ?? []) {
      if (typeof b?.tMs !== 'number' || typeof b.hPa !== 'number') continue
      baro.set(b.tMs, { tMs: b.tMs, hPa: b.hPa })
      if (b.tMs > baroCursor) baroCursor = b.tMs
    }
  }

  const poll = (): Promise<void> => {
    if (inflight) return inflight
    const request = (async () => {
      try {
        const asRecording = recording
        const res = asRecording
          ? await plugin.readSamples({ afterTMs: tCursor, afterBaroTMs: baroCursor, afterHrTMs: hrCursor })
          : await plugin.readSamples({ afterSeq: previewCursor })
        // The recorder switched mode while the request was in flight: its
        // response belongs to the old mode and must not leak into the new one.
        if (recording !== asRecording) return
        if (res.provider === 'fused' || res.provider === 'gps' || res.provider === 'corelocation') provider = res.provider
        if (asRecording && res.mode !== 'recording') {
          // The native service stopped unexpectedly (killed, refused, crashed).
          reportError?.('unavailable')
          return
        }
        if (asRecording && res.mode === 'recording') {
          addBaro(res.baro)
          for (const h of res.hr ?? []) {
            if (typeof h?.tMs !== 'number' || h.tMs <= hrCursor) continue
            hrCursor = h.tMs
            hrSink?.(h.bpm, h.tMs)
          }
        }
        if (res.locationEnabled === false) reportError?.('off')
        if (asRecording && res.mode === 'recording' && typeof res.nowMs === 'number' && sessionT0 !== null) {
          // Make now() - t0 equal the service's session time.
          offset = sessionT0 + res.nowMs - perfNow()
        }
        const out: LocationFix[] = []
        for (const f of res.fixes ?? []) {
          if (asRecording) {
            if (typeof f.tMs !== 'number' || f.tMs <= tCursor) continue
            tCursor = f.tMs
            out.push(toLocationFix(f, true))
          } else {
            if (typeof f.seq !== 'number' || f.seq <= previewCursor) continue
            previewCursor = f.seq
            out.push(toLocationFix(f, false))
          }
        }
        if (out.length && deliver) deliver(out)
      } catch {
        reportError?.('unavailable')
      }
    })()
    const wrapped = request.finally(() => { if (inflight === wrapped) inflight = null })
    inflight = wrapped
    return wrapped
  }

  /** Waits for any in-flight poll, then always issues one fresh poll with the latest cursors. */
  const pollFresh = async (): Promise<void> => {
    if (inflight) await inflight.catch(() => undefined)
    await poll()
  }

  const stopPolling = () => {
    stopTimer?.()
    stopTimer = null
    stopResume?.()
    stopResume = null
  }

  const location: LocationSource = {
    start: (onFixes, onError) => {
      deliver = onFixes
      reportError = onError
      if (!recording) {
        previewCursor = -1
        plugin.startPreview().catch(() => onError('denied'))
      }
      stopPolling()
      stopTimer = options.every(POLL_MS, () => { void poll() })
      stopResume = options.onResume(() => { void poll() })
      return () => {
        stopPolling()
        deliver = null
        if (!recording) void plugin.stopPreview().catch(() => undefined)
      }
    },
    sync: pollFresh,
  }

  const hooks: RecorderHooks = {
    onRecordingStart: (info) => {
      if (!info.resumed || (sessionId !== null && sessionId !== info.sessionId)) {
        baro.clear()
        baroCursor = -1
        hrCursor = -1
      }
      recording = true
      sessionId = info.sessionId
      tCursor = info.lastFixTMs
      sessionT0 = now() - info.elapsedMs
      return plugin.startRecording({ sessionId: info.sessionId, startedAtWall: info.startedAtWall })
        .then((r) => { if (r.provider === 'fused' || r.provider === 'gps' || r.provider === 'corelocation') provider = r.provider })
        .catch((error) => {
          reportError?.('unavailable')
          throw error
        })
    },
    onRecordingFinish: () => {
      recording = false
      sessionT0 = null
      void plugin.stopRecording().catch(() => undefined)
    },
  }

  return {
    location,
    wakeLock: { acquire: onChange => onChange('off'), release: () => {} },
    visibility: { isHidden: () => false, subscribe: () => () => {} },
    hooks,
    now,
    provider: () => provider,
    setHeartRateSink: (sink) => { hrSink = sink },
    sensors: () => {
      const values = baroToRelativeAltitude([...baro.values()])
      return values.length >= 2 ? { baroRelAltM: values } : {}
    },
    adoptSensors: (id, samples) => {
      if (sessionId !== null && sessionId !== id) return
      if (sessionId === null) sessionId = id
      addBaro(samples)
    },
    clearNative: async () => {
      const id = sessionId
      recording = false
      sessionId = null
      baro.clear()
      baroCursor = -1
      if (id) await plugin.clearSession({ sessionId: id }).catch(() => undefined)
    },
    shutdown: async () => {
      stopPolling()
      deliver = null
      const id = sessionId
      recording = false
      sessionId = null
      baro.clear()
      baroCursor = -1
      if (id) await plugin.clearSession({ sessionId: id }).catch(() => undefined)
      else await plugin.stopPreview().catch(() => undefined)
    },
  }
}

// ─── Recovery ─────────────────────────────────────────────────────────────────

export interface NativeRecording {
  /** The service is still recording (reattach) rather than left over (offer recovery). */
  running: boolean
  sessionId: string
  startedAtWall: number
  fixes: RawFix[]
  /** Barometer samples saved with the session (M6). */
  baro: NativeBaro[]
  /** Strap heart-rate samples saved with the session (M13, Android). */
  hr: TimedValue[]
}

/** A session the service is recording or left on disk, with every fix it saved. */
export async function findNativeRecording(plugin: TrakioRunRecorderPlugin, status: NativeRecorderStatus): Promise<NativeRecording | null> {
  const running = status.mode === 'recording' && typeof status.sessionId === 'string'
  const ref = running
    ? { sessionId: status.sessionId ?? '', startedAtWall: status.startedAtWall ?? Date.now() }
    : status.recoverable
  if (!ref || !ref.sessionId) return null
  const samples = await plugin.readSamples({ afterTMs: -1, sessionId: ref.sessionId })
  const fixes: RawFix[] = []
  for (const f of samples.fixes ?? []) {
    const raw = nativeFixToRaw(f)
    if (raw && (fixes.length === 0 || raw.tMs > fixes[fixes.length - 1].tMs)) fixes.push(raw)
  }
  const baro = (samples.baro ?? []).filter(b => typeof b?.tMs === 'number' && typeof b.hPa === 'number')
  const hrMap = new Map<number, TimedValue>()
  for (const h of samples.hr ?? []) {
    if (typeof h?.tMs !== 'number' || !Number.isFinite(h.tMs) || h.tMs < 0) continue
    if (typeof h.bpm !== 'number' || !Number.isFinite(h.bpm) || h.bpm < 20 || h.bpm > 250) continue
    hrMap.set(Math.round(h.tMs), { tMs: Math.round(h.tMs), value: h.bpm })
  }
  const hr = [...hrMap.values()].sort((a, b) => a.tMs - b.tMs)
  return { running, sessionId: ref.sessionId, startedAtWall: ref.startedAtWall, fixes, baro, hr }
}

/**
 * The recording to restore: the JS session (pauses, settings) with the
 * service's fixes, which are complete even for time the WebView was asleep.
 * Without a matching JS session (storage lost), one is rebuilt from the service.
 */
export function mergeNativeRecording(
  saved: SavedRecording | null,
  native: NativeRecording,
  defaults: { ownerId: string; timezone: string; nowWall: number },
): SavedRecording {
  const byT = new Map<number, RawFix>()
  const matching = saved && saved.meta.id === native.sessionId ? saved : null
  for (const f of matching?.fixes ?? []) byT.set(f.tMs, f)
  for (const f of native.fixes) byT.set(f.tMs, f)
  const fixes = [...byT.values()].sort((a, b) => a.tMs - b.tMs)
  const lastT = fixes.length ? fixes[fixes.length - 1].tMs : 0
  const meta: RecordingMeta = matching
    ? { ...matching.meta, lastTMs: Math.max(matching.meta.lastTMs, lastT) }
    : {
      id: native.sessionId,
      ownerId: defaults.ownerId,
      activityType: 'run',
      startedAtWall: native.startedAtWall,
      timezone: defaults.timezone,
      autoPause: true,
      paused: false,
      pauseStartMs: null,
      manualPauses: [],
      interruptions: [],
      hiddenStartMs: null,
      chunkCount: 0,
      lastTMs: lastT,
      savedAtWall: defaults.nowWall,
    }
  const hrByT = new Map<number, TimedValue>()
  for (const h of matching?.heartRate ?? []) hrByT.set(h.tMs, h)
  // Native HR saved to the session file fills gaps (and recovers a session the
  // JS persistence never saw).
  for (const h of native.hr ?? []) hrByT.set(h.tMs, h)
  const heartRate = [...hrByT.values()].sort((a, b) => a.tMs - b.tMs)
  return {
    meta,
    fixes,
    ...(heartRate.length ? { heartRate } : {}),
    nextChunk: matching?.nextChunk ?? meta.chunkCount,
  }
}
