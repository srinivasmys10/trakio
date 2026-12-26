// ─── GPS track processing engine (pure) ───────────────────────────────────────
// One deterministic engine for every path that produces a run: the live
// recorder screen (web/Android/iOS), saving a finished run, Health Connect and
// file imports, and re-processing a stored stream (PLAN.md §3.4, §3.5).
//
// The batch `processTrack()` simply replays a trace through the same
// incremental `createTrackProcessor()` the recorder uses, so the values shown
// live, saved, exported and drawn on snapshots always agree.
//
// Rules, in order, for each fix:
//  1. Reject invalid coordinates, non-increasing timestamps and mock fixes.
//  2. Reject poor accuracy (> 30 m), except up to 50 m flagged low quality
//     when nothing good has arrived for 20 s.
//  3. Hold implausible jumps (speed beyond 12 m/s after subtracting both
//     fixes' accuracy). Two consistent follow-up fixes confirm a relocation,
//     which starts a new segment; otherwise the jump is dropped.
//  4. A gap of more than 10 s, a manual resume or a relocation starts a new
//     segment. Distance is never counted across segments.
//  5. Distance uses accuracy-weighted smoothed positions. While moving (GPS
//     speed, or position-derived speed in browsers) it is added in short
//     chords; while stopped only displacement clearly larger than the
//     accuracy counts, so GPS jitter at traffic lights adds nothing.
//  6. Moving time = elapsed − manual pauses − auto-pauses − gaps (no data, no
//     moving time; this keeps pace consistent with counted distance).
//  7. Splits interpolate the crossing time of each kilometre between
//     distance marks; the last partial split is kept and flagged.

import {
  DEFAULT_TRACK_CONFIG, IMPORT_TRACK_OVERRIDES, SPARSE_IMPORT_INTERVAL_MS, SPARSE_IMPORT_OVERRIDES, TRACK_ENGINE_VERSION,
} from './accuracyConstants'
import type { TrackEngineConfig } from './accuracyConstants'
import { createAutoPauseDetector } from './autoPause'
import { createElevationTracker } from './elevation'
import type { ElevationTracker } from './elevation'
import { haversineM, isFiniteNumber, isValidLatLon, quantile } from './geo'
import type {
  ElevationSource, FixVerdict, GapInterval, GapReason, GpsSignal, KnownInterruption, LiveTrackState,
  PauseInterval, ProcessedTrack, RawFix, RawTrace, RejectCounts, RouteBounds, TimedValue, TrackPoint,
  TrackSplit,
} from './trackTypes'

export interface TimeInterval {
  startMs: number
  endMs: number
}

/** Cumulative distance at a time; added whenever the distance anchor moves. */
export interface DistanceMark {
  tMs: number
  distanceM: number
}

export interface TrackProcessorOptions {
  config?: Partial<TrackEngineConfig>
  /** The user's auto-pause toggle; overrides `config.autoPauseEnabled`. */
  autoPause?: boolean
}

export interface TrackProcessor {
  pushFix: (fix: RawFix) => FixVerdict
  pushBaro: (tMs: number, relAltM: number) => void
  pushHeartRate: (tMs: number, bpm: number) => void
  pushCadence: (tMs: number, spm: number) => void
  addInterruption: (interruption: KnownInterruption) => void
  pause: (tMs: number) => void
  resume: (tMs: number) => void
  isPaused: () => boolean
  snapshot: (nowMs: number) => LiveTrackState
  /** Accepted points so far (live route). Do not mutate. */
  points: () => readonly TrackPoint[]
  /** Finalises the run. Call once; later pushes are ignored. */
  finish: (endMs?: number) => ProcessedTrack
}

interface Anchor {
  lat: number
  lon: number
  accM: number
}

interface WeightedPoint {
  lat: number
  lon: number
  weight: number
}

interface TimedPosition {
  tMs: number
  lat: number
  lon: number
}

interface PendingFix {
  fix: RawFix
  accM: number
  lowQuality: boolean
}

// ─── Interval helpers ─────────────────────────────────────────────────────────

/** Sorted union of intervals; empty or invalid intervals are dropped. */
export function mergeIntervals(intervals: readonly TimeInterval[]): TimeInterval[] {
  const sorted = intervals
    .filter(i => Number.isFinite(i.startMs) && Number.isFinite(i.endMs) && i.endMs > i.startMs)
    .map(i => ({ startMs: i.startMs, endMs: i.endMs }))
    .sort((a, b) => a.startMs - b.startMs)
  const out: TimeInterval[] = []
  for (const interval of sorted) {
    const last = out[out.length - 1]
    if (last && interval.startMs <= last.endMs) last.endMs = Math.max(last.endMs, interval.endMs)
    else out.push(interval)
  }
  return out
}

/** Total time of `merged` (already merged) that falls inside [startMs, endMs]. */
export function overlapMs(merged: readonly TimeInterval[], startMs: number, endMs: number): number {
  let total = 0
  for (const interval of merged) {
    const a = Math.max(interval.startMs, startMs)
    const b = Math.min(interval.endMs, endMs)
    if (b > a) total += b - a
  }
  return total
}

/** Cumulative distance at `tMs`, interpolated linearly between marks. */
export function distanceAtTime(marks: readonly DistanceMark[], tMs: number): number {
  const n = marks.length
  if (n === 0) return 0
  if (tMs <= marks[0].tMs) return marks[0].distanceM
  if (tMs >= marks[n - 1].tMs) return marks[n - 1].distanceM
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (marks[mid].tMs <= tMs) lo = mid
    else hi = mid
  }
  const span = marks[hi].tMs - marks[lo].tMs
  if (span <= 0) return marks[hi].distanceM
  return marks[lo].distanceM + ((marks[hi].distanceM - marks[lo].distanceM) * (tMs - marks[lo].tMs)) / span
}

function meanInRange(samples: readonly TimedValue[], startMs: number, endMs: number): number | null {
  let sum = 0
  let count = 0
  for (const s of samples) {
    if (s.tMs >= startMs && s.tMs < endMs) {
      sum += s.value
      count++
    }
  }
  return count > 0 ? sum / count : null
}

function paceFor(movingMs: number, distanceM: number): number | null {
  if (!(distanceM > 0) || !(movingMs > 0)) return null
  return movingMs / distanceM // ms per metre === s per km
}

// ─── Splits ───────────────────────────────────────────────────────────────────

export interface SplitInput {
  marks: readonly DistanceMark[]
  endMs: number
  splitDistanceM: number
  minPartialSplitM: number
  /** Merged pause and gap intervals, excluded from each split's moving time. */
  excluded: readonly TimeInterval[]
  includePartial: boolean
  elevationAt: (tMs: number) => number | null
  heartRate: readonly TimedValue[]
  cadence: readonly TimedValue[]
}

/** Kilometre (or `splitDistanceM`) splits with interpolated boundary times. Split 1 starts at 0 ms, 0 m. */
export function buildSplits(input: SplitInput): TrackSplit[] {
  const { marks, splitDistanceM, excluded } = input
  const out: TrackSplit[] = []
  if (!(splitDistanceM > 0)) return out

  const make = (startMs: number, endMs: number, distanceM: number, isPartial: boolean): TrackSplit => {
    const elapsedMs = Math.max(0, endMs - startMs)
    const movingMs = Math.max(0, elapsedMs - overlapMs(excluded, startMs, endMs))
    const a = input.elevationAt(startMs)
    const b = input.elevationAt(endMs)
    return {
      index: out.length + 1,
      startMs,
      endMs,
      distanceM,
      elapsedMs,
      movingMs,
      paceSPerKm: paceFor(movingMs, distanceM),
      elevationDeltaM: a !== null && b !== null ? b - a : null,
      avgHeartRateBpm: meanInRange(input.heartRate, startMs, endMs),
      avgCadenceSpm: meanInRange(input.cadence, startMs, endMs),
      isPartial,
    }
  }

  let startMs = 0
  let startDistanceM = 0
  let boundary = splitDistanceM
  for (let i = 1; i < marks.length; i++) {
    const prev = marks[i - 1]
    const cur = marks[i]
    if (cur.distanceM <= prev.distanceM) continue
    while (cur.distanceM >= boundary - 1e-9) {
      const f = (boundary - prev.distanceM) / (cur.distanceM - prev.distanceM)
      const crossMs = prev.tMs + Math.min(1, Math.max(0, f)) * (cur.tMs - prev.tMs)
      out.push(make(startMs, crossMs, splitDistanceM, false))
      startMs = crossMs
      startDistanceM = boundary
      boundary += splitDistanceM
    }
  }
  const total = marks.length > 0 ? marks[marks.length - 1].distanceM : 0
  const remaining = total - startDistanceM
  if (input.includePartial && remaining >= input.minPartialSplitM) {
    out.push(make(startMs, Math.max(startMs, input.endMs), remaining, true))
  }
  return out
}

// ─── Status helpers ───────────────────────────────────────────────────────────

export interface SignalInput {
  nowMs: number
  lastFixMs: number | null
  /** Most recent reported accuracies, oldest first. */
  recentAccuracyM: readonly number[]
  /** Whether the signal has been "ready" at some point in this recording. */
  everReady: boolean
}

/** GPS status chip (PLAN §2.2): Ready = the last 3 fixes at or better than 20 m. */
export function gpsSignalState(input: SignalInput, config: TrackEngineConfig = DEFAULT_TRACK_CONFIG): GpsSignal {
  if (input.lastFixMs === null) return 'searching'
  if (input.nowMs - input.lastFixMs > config.gapMs) return input.everReady ? 'lost' : 'searching'
  const recent = input.recentAccuracyM.slice(-config.gpsReadyFixes)
  if (recent.length >= config.gpsReadyFixes && recent.every(a => a <= config.gpsReadyAccuracyM)) return 'ready'
  const last = recent[recent.length - 1]
  if (last !== undefined && last <= config.gpsWeakAccuracyM) return 'weak'
  return 'searching'
}

export interface AccuracySample {
  tMs: number
  accM: number
}

/**
 * True when the device is only sharing approximate (or desktop Wi-Fi/IP)
 * location: any fix at 1 km or worse, or nothing better than 100 m after 60 s
 * (PLAN §3.5.3). Recording must be blocked with instructions.
 */
export function detectApproximateLocation(
  samples: readonly AccuracySample[],
  config: TrackEngineConfig = DEFAULT_TRACK_CONFIG,
): boolean {
  let best = Infinity
  let lastMs = -Infinity
  for (const s of samples) {
    if (!isFiniteNumber(s.accM) || !isFiniteNumber(s.tMs)) continue
    if (s.accM >= config.approximateAccuracyM) return true
    best = Math.min(best, s.accM)
    lastMs = Math.max(lastMs, s.tMs)
  }
  return lastMs >= config.approximateAfterMs && best > config.approximateBestAccuracyM
}

// ─── Incremental processor ────────────────────────────────────────────────────

export function createTrackProcessor(options: TrackProcessorOptions = {}): TrackProcessor {
  const cfg: TrackEngineConfig = { ...DEFAULT_TRACK_CONFIG, ...(options.config ?? {}) }
  const autoPauseEnabled = options.autoPause ?? cfg.autoPauseEnabled
  const autoPause = createAutoPauseDetector({
    pauseSpeedMps: cfg.autoPauseSpeedMps,
    pauseAfterMs: cfg.autoPauseAfterMs,
    resumeSpeedMps: cfg.autoResumeSpeedMps,
    resumeFixes: cfg.autoResumeFixes,
  })
  const gpsElevation = createElevationTracker(cfg.gpsElevationSmoothingSamples, cfg.gpsElevationHysteresisM)
  const baroElevation = createElevationTracker(cfg.baroElevationSmoothingSamples, cfg.baroElevationHysteresisM)

  const points: TrackPoint[] = []
  const marks: DistanceMark[] = []
  const gaps: GapInterval[] = []
  const manualPauses: PauseInterval[] = []
  const interruptions: KnownInterruption[] = []
  const heartRate: TimedValue[] = []
  const cadence: TimedValue[] = []
  const speedWindow: TimedValue[] = []
  const recentAccuracy: number[] = []
  const rejected: RejectCounts = { invalid: 0, time: 0, mock: 0, accuracy: 0, jump: 0 }

  let lowQualityCount = 0
  let speedCount = 0
  let distanceM = 0
  let segment = -1
  let segmentStartMs = 0
  let newSegmentPending = true
  let anchor: Anchor | null = null
  /** Device distance at the anchor (imports with `useDeviceDistance`). */
  let anchorDeviceM: number | null = null
  let smoothWindow: WeightedPoint[] = []
  let derivedHistory: TimedPosition[] = []
  let pending: PendingFix[] = []
  let lastSeenMs: number | null = null
  let lastFixMs: number | null = null
  let lastAccepted: RawFix | null = null
  let lastAcceptedAcc = 0
  let lastAcceptedMs: number | null = null
  let lastGoodMs: number | null = null
  let gapRefMs: number | null = null
  let firstAcceptedMs: number | null = null
  let manualPauseStart: number | null = null
  let everReady = false
  let finished: ProcessedTrack | null = null

  const labelGap = (startMs: number, endMs: number): GapReason => {
    for (const i of interruptions) {
      if (i.startMs < endMs && i.endMs > startMs) return i.reason
    }
    return 'signal'
  }

  const isJump = (a: RawFix, aAcc: number, b: RawFix, bAcc: number): boolean => {
    const dtS = (b.tMs - a.tMs) / 1000
    if (dtS <= 0) return true
    const excess = Math.max(0, haversineM(a.lat, a.lon, b.lat, b.lon) - aAcc - bAcc)
    return excess / dtS > cfg.maxRunSpeedMps
  }

  const derivedSpeed = (): number | null => {
    if (derivedHistory.length < 2) return null
    const first = derivedHistory[0]
    const last = derivedHistory[derivedHistory.length - 1]
    const spanMs = last.tMs - first.tMs
    if (spanMs < cfg.derivedSpeedMinSpanMs) return null
    return haversineM(first.lat, first.lon, last.lat, last.lon) / (spanMs / 1000)
  }

  const dropPending = () => {
    rejected.jump += pending.length
    pending = []
  }

  const accept = (fix: RawFix, acc: number, lowQuality: boolean, forceNewSegment: boolean): FixVerdict => {
    if (firstAcceptedMs === null) {
      firstAcceptedMs = fix.tMs
      if (fix.tMs > 0) gaps.push({ startMs: 0, endMs: fix.tMs, reason: 'acquiring' })
    } else if (gapRefMs !== null && fix.tMs - gapRefMs > cfg.gapMs) {
      gaps.push({ startMs: gapRefMs, endMs: fix.tMs, reason: labelGap(gapRefMs, fix.tMs) })
      newSegmentPending = true
    }
    if (forceNewSegment) newSegmentPending = true
    if (newSegmentPending) {
      segment++
      segmentStartMs = fix.tMs
      anchor = null
      smoothWindow = []
      derivedHistory = []
      newSegmentPending = false
    }

    smoothWindow.push({ lat: fix.lat, lon: fix.lon, weight: 1 / (acc * acc) })
    if (smoothWindow.length > Math.max(1, cfg.smoothingWindow)) smoothWindow.shift()
    let weightSum = 0
    let latSum = 0
    let lonSum = 0
    for (const p of smoothWindow) {
      weightSum += p.weight
      latSum += p.lat * p.weight
      lonSum += p.lon * p.weight
    }
    const smoothLat = latSum / weightSum
    const smoothLon = lonSum / weightSum

    derivedHistory.push({ tMs: fix.tMs, lat: smoothLat, lon: smoothLon })
    while (derivedHistory.length > 1 && fix.tMs - derivedHistory[0].tMs > cfg.derivedSpeedWindowMs) derivedHistory.shift()

    const gpsSpeed = isFiniteNumber(fix.speedMps) && fix.speedMps >= 0 ? fix.speedMps : null
    const derived = derivedSpeed()
    const motionSpeed = gpsSpeed ?? derived
    const moving = gpsSpeed !== null
      ? gpsSpeed >= cfg.movingSpeedMps
      : derived !== null && derived >= cfg.derivedMovingSpeedMps
    if (autoPauseEnabled && motionSpeed !== null) autoPause.push(fix.tMs, motionSpeed)

    const deviceM = cfg.useDeviceDistance && isFiniteNumber(fix.deviceDistanceM) ? fix.deviceDistanceM : null
    const deviceStep = deviceM !== null && anchorDeviceM !== null && lastAccepted !== null ? deviceM - anchorDeviceM : null
    const deviceStepOk = deviceStep !== null && deviceStep >= 0 && lastAccepted !== null
      && deviceStep <= cfg.maxRunSpeedMps * Math.max(1, (fix.tMs - lastAccepted.tMs) / 1000) + 50
    if (anchor === null) {
      // A new segment. The device's distance still counts across it (it measured that stretch).
      if (deviceStepOk && deviceStep !== null && deviceStep > 0) distanceM += deviceStep
      anchor = { lat: smoothLat, lon: smoothLon, accM: acc }
      anchorDeviceM = deviceM
      marks.push({ tMs: fix.tMs, distanceM })
    } else if (deviceStepOk && deviceStep !== null) {
      // The device's own measurement; a reset or implausible jump falls back to positions below.
      if (deviceStep > 0) {
        distanceM += deviceStep
        anchor = { lat: smoothLat, lon: smoothLon, accM: acc }
        marks.push({ tMs: fix.tMs, distanceM })
      }
      anchorDeviceM = deviceM
    } else {
      anchorDeviceM = deviceM
      const step = haversineM(anchor.lat, anchor.lon, smoothLat, smoothLon)
      const threshold = moving
        ? Math.max(cfg.minStepM, cfg.movingChordAccuracyFactor * acc)
        : Math.max(cfg.minStepM, cfg.stationaryAccuracyFactor * (anchor.accM + acc))
      if (step >= threshold) {
        distanceM += step
        anchor = { lat: smoothLat, lon: smoothLon, accM: acc }
        marks.push({ tMs: fix.tMs, distanceM })
      }
    }

    if (gpsSpeed !== null) {
      speedCount++
      speedWindow.push({ tMs: fix.tMs, value: gpsSpeed })
    }
    while (speedWindow.length > 0 && fix.tMs - speedWindow[0].tMs > cfg.currentPaceWindowMs) speedWindow.shift()

    const altitude = isFiniteNumber(fix.altMslM) ? fix.altMslM : isFiniteNumber(fix.altEllipsoidM) ? fix.altEllipsoidM : null
    if (altitude !== null) gpsElevation.push(fix.tMs, altitude)

    const point: TrackPoint = {
      tMs: fix.tMs,
      lat: fix.lat,
      lon: fix.lon,
      smoothLat,
      smoothLon,
      accM: acc,
      segment,
      distanceM,
      lowQuality,
    }
    if (isFiniteNumber(fix.wallMs)) point.wallMs = fix.wallMs
    if (gpsSpeed !== null) point.speedMps = gpsSpeed
    if (isFiniteNumber(fix.altMslM)) point.altMslM = fix.altMslM
    if (isFiniteNumber(fix.altEllipsoidM)) point.altEllipsoidM = fix.altEllipsoidM
    if (isFiniteNumber(fix.deviceDistanceM)) point.deviceDistanceM = fix.deviceDistanceM
    points.push(point)

    if (lowQuality) lowQualityCount++
    else lastGoodMs = fix.tMs
    lastAccepted = fix
    lastAcceptedAcc = acc
    lastAcceptedMs = fix.tMs
    gapRefMs = fix.tMs
    return lowQuality ? 'accepted_low_quality' : 'accepted'
  }

  const pushFix = (fix: RawFix): FixVerdict => {
    if (finished !== null) return 'invalid'
    if (!isFiniteNumber(fix.tMs) || !isValidLatLon(fix.lat, fix.lon)) {
      rejected.invalid++
      return 'invalid'
    }
    if (lastSeenMs !== null && fix.tMs <= lastSeenMs) {
      rejected.time++
      return 'time'
    }
    lastSeenMs = fix.tMs
    lastFixMs = fix.tMs
    if (isFiniteNumber(fix.accM)) {
      recentAccuracy.push(fix.accM)
      if (recentAccuracy.length > cfg.gpsReadyFixes) recentAccuracy.shift()
      if (recentAccuracy.length >= cfg.gpsReadyFixes && recentAccuracy.every(a => a <= cfg.gpsReadyAccuracyM)) everReady = true
    }
    if (fix.mock === true) {
      rejected.mock++
      return 'mock'
    }
    if (manualPauseStart !== null) return 'paused'

    const acc = isFiniteNumber(fix.accM) && fix.accM > 0 ? fix.accM : cfg.assumedAccuracyM
    let lowQuality = false
    if (acc > cfg.maxAcceptedAccuracyM) {
      const sinceGood = fix.tMs - (lastGoodMs ?? 0)
      if (acc <= cfg.lowQualityAccuracyM && sinceGood >= cfg.lowQualityAfterMs) {
        lowQuality = true
      } else {
        rejected.accuracy++
        return 'accuracy'
      }
    }

    const ref = lastAccepted
    if (ref === null || newSegmentPending || fix.tMs - ref.tMs > cfg.gapMs) {
      if (pending.length > 0) dropPending()
      return accept(fix, acc, lowQuality, false)
    }
    const jumpFromRef = isJump(ref, lastAcceptedAcc, fix, acc)
    if (pending.length === 0) {
      if (!jumpFromRef) return accept(fix, acc, lowQuality, false)
      pending = [{ fix, accM: acc, lowQuality }]
      return 'pending'
    }
    if (!jumpFromRef) {
      // The held fixes were outliers; this one agrees with the track.
      dropPending()
      return accept(fix, acc, lowQuality, false)
    }
    const lastPending = pending[pending.length - 1]
    if (!isJump(lastPending.fix, lastPending.accM, fix, acc)) {
      pending.push({ fix, accM: acc, lowQuality })
      if (pending.length >= 1 + cfg.jumpConfirmFixes) {
        // Confirmed relocation: start a new segment so the jump itself adds no distance.
        const confirmed = pending
        pending = []
        let verdict: FixVerdict = 'accepted'
        for (let i = 0; i < confirmed.length; i++) {
          verdict = accept(confirmed[i].fix, confirmed[i].accM, confirmed[i].lowQuality, i === 0)
        }
        return verdict
      }
      return 'pending'
    }
    dropPending()
    pending = [{ fix, accM: acc, lowQuality }]
    return 'pending'
  }

  const pushTimed = (list: TimedValue[], tMs: number, value: number, min: number, max: number) => {
    if (finished !== null || !isFiniteNumber(tMs) || !isFiniteNumber(value) || value < min || value > max) return
    if (list.length > 0 && tMs < list[list.length - 1].tMs) return
    list.push({ tMs, value })
  }

  const pause = (tMs: number) => {
    if (finished !== null || manualPauseStart !== null || !isFiniteNumber(tMs)) return
    if (pending.length > 0) dropPending()
    autoPause.interrupt(tMs)
    manualPauseStart = tMs
  }

  const resume = (tMs: number) => {
    if (finished !== null || manualPauseStart === null || !isFiniteNumber(tMs)) return
    if (tMs > manualPauseStart) manualPauses.push({ startMs: manualPauseStart, endMs: tMs, kind: 'manual' })
    manualPauseStart = null
    newSegmentPending = true
    if (gapRefMs !== null) gapRefMs = Math.max(gapRefMs, tMs)
  }

  /** Pauses as of `nowMs`, including any still open. */
  const pausesAt = (nowMs: number): PauseInterval[] => {
    const out = manualPauses.map(p => ({ ...p }))
    if (manualPauseStart !== null && nowMs > manualPauseStart) out.push({ startMs: manualPauseStart, endMs: nowMs, kind: 'manual' })
    out.push(...autoPause.intervals(nowMs))
    return out.sort((a, b) => a.startMs - b.startMs)
  }

  /** Gaps as of `nowMs`, including a trailing signal gap or a run with no fix at all. */
  const gapsAt = (nowMs: number): GapInterval[] => {
    const out = gaps.map(g => ({ ...g }))
    if (firstAcceptedMs === null) {
      if (nowMs > 0) out.push({ startMs: 0, endMs: nowMs, reason: 'acquiring' })
    } else if (manualPauseStart === null && gapRefMs !== null && nowMs - gapRefMs > cfg.gapMs) {
      out.push({ startMs: gapRefMs, endMs: nowMs, reason: labelGap(gapRefMs, nowMs) })
    }
    return out
  }

  const elevationTracker = (): ElevationTracker | null => {
    if (baroElevation.count() >= 2) return baroElevation
    if (gpsElevation.count() >= 2) return gpsElevation
    return null
  }

  const splitsAt = (nowMs: number, excluded: readonly TimeInterval[]): TrackSplit[] => {
    const elevation = elevationTracker()
    return buildSplits({
      marks,
      endMs: nowMs,
      splitDistanceM: cfg.splitDistanceM,
      minPartialSplitM: cfg.minPartialSplitM,
      excluded,
      includePartial: true,
      elevationAt: elevation ? elevation.valueAt : () => null,
      heartRate,
      cadence,
    })
  }

  const currentPace = (nowMs: number): number | null => {
    if (manualPauseStart !== null || autoPause.isPaused()) return null
    if (lastAcceptedMs === null || nowMs - lastAcceptedMs > cfg.gapMs) return null
    let speed: number | null = null
    const recent = speedWindow.filter(s => nowMs - s.tMs <= cfg.currentPaceWindowMs)
    if (recent.length > 0) {
      speed = recent.reduce((sum, s) => sum + s.value, 0) / recent.length
    } else {
      const windowStart = Math.max(lastAcceptedMs - cfg.derivedPaceWindowMs, segmentStartMs)
      const spanMs = lastAcceptedMs - windowStart
      if (spanMs >= cfg.derivedSpeedMinSpanMs) speed = (distanceM - distanceAtTime(marks, windowStart)) / (spanMs / 1000)
    }
    return speed !== null && speed >= cfg.minPaceSpeedMps ? 1000 / speed : null
  }

  const snapshot = (nowMs: number): LiveTrackState => {
    const excluded = mergeIntervals([...pausesAt(nowMs), ...gapsAt(nowMs)])
    const elapsedMs = Math.max(0, nowMs)
    const movingMs = Math.max(0, elapsedMs - overlapMs(excluded, 0, elapsedMs))
    const splits = splitsAt(nowMs, excluded)
    const elevation = elevationTracker()
    return {
      elapsedMs,
      movingMs,
      distanceM,
      avgPaceSPerKm: paceFor(movingMs, distanceM),
      currentPaceSPerKm: currentPace(nowMs),
      signal: gpsSignalState({ nowMs, lastFixMs, recentAccuracyM: recentAccuracy, everReady }, cfg),
      lastAccuracyM: recentAccuracy.length > 0 ? recentAccuracy[recentAccuracy.length - 1] : null,
      paused: manualPauseStart !== null,
      autoPaused: autoPause.isPaused(),
      completedSplits: splits.filter(s => !s.isPartial),
      currentSplit: splits.find(s => s.isPartial) ?? null,
      elevationGainM: elevation ? elevation.gainM() : null,
    }
  }

  const finish = (endMs?: number): ProcessedTrack => {
    if (finished !== null) return finished
    if (pending.length > 0) dropPending()
    const end = Math.max(
      isFiniteNumber(endMs) ? endMs : lastFixMs ?? 0,
      lastAcceptedMs ?? 0,
      manualPauseStart ?? 0,
      0,
    )
    const pauses = pausesAt(end)
    const finalGaps = gapsAt(end)
    const excluded = mergeIntervals([...pauses, ...finalGaps])
    const movingMs = Math.max(0, end - overlapMs(excluded, 0, end))
    const splits = splitsAt(end, excluded)

    const elevation = elevationTracker()
    const elevationSource: ElevationSource | null = elevation === null ? null : elevation === baroElevation ? 'baro' : 'gps'

    const hrInRun = heartRate.filter(s => s.tMs <= end)
    const cadenceInRun = cadence.filter(s => s.tMs <= end)
    const fullSplitPaces = splits
      .filter(s => !s.isPartial && s.paceSPerKm !== null)
      .map(s => s.paceSPerKm ?? Infinity)

    let routeBounds: RouteBounds | null = null
    for (const p of points) {
      if (routeBounds === null) routeBounds = { minLat: p.lat, minLon: p.lon, maxLat: p.lat, maxLon: p.lon }
      else {
        routeBounds.minLat = Math.min(routeBounds.minLat, p.lat)
        routeBounds.minLon = Math.min(routeBounds.minLon, p.lon)
        routeBounds.maxLat = Math.max(routeBounds.maxLat, p.lat)
        routeBounds.maxLon = Math.max(routeBounds.maxLon, p.lon)
      }
    }

    const accuracies = points.map(p => p.accM)
    let maxHeartRate: number | null = null
    for (const v of hrInRun) {
      if (maxHeartRate === null || v.value > maxHeartRate) maxHeartRate = v.value
    }
    const realGaps = finalGaps.filter(g => g.reason !== 'acquiring')
    finished = {
      engineVersion: TRACK_ENGINE_VERSION,
      points,
      splits,
      pauses,
      gaps: finalGaps,
      summary: {
        elapsedMs: end,
        movingMs,
        distanceM,
        avgPaceSPerKm: paceFor(movingMs, distanceM),
        bestSplitPaceSPerKm: fullSplitPaces.length > 0 ? Math.min(...fullSplitPaces) : null,
        elevationGainM: elevation ? elevation.gainM() : null,
        elevationLossM: elevation ? elevation.lossM() : null,
        elevationSource,
        avgHeartRateBpm: hrInRun.length > 0 ? hrInRun.reduce((s, v) => s + v.value, 0) / hrInRun.length : null,
        maxHeartRateBpm: maxHeartRate,
        avgCadenceSpm: cadenceInRun.length > 0 ? cadenceInRun.reduce((s, v) => s + v.value, 0) / cadenceInRun.length : null,
        hasRoute: points.length >= 2,
        routeBounds,
        gps: {
          acceptedFixes: points.length,
          lowQualityFixes: lowQualityCount,
          rejected: { ...rejected },
          medianAccuracyM: quantile(accuracies, 0.5),
          p90AccuracyM: quantile(accuracies, 0.9),
          gapCount: realGaps.length,
          gapMs: realGaps.reduce((s, g) => s + (g.endMs - g.startMs), 0),
          speedCoverage: points.length > 0 ? speedCount / points.length : 0,
        },
        exceedsLimits: distanceM > cfg.maxDistanceM || end > cfg.maxDurationMs,
      },
    }
    return finished
  }

  return {
    pushFix,
    pushBaro: (tMs, relAltM) => {
      if (finished === null) baroElevation.push(tMs, relAltM)
    },
    pushHeartRate: (tMs, bpm) => pushTimed(heartRate, tMs, bpm, 20, 250),
    pushCadence: (tMs, spm) => pushTimed(cadence, tMs, spm, 0, 300),
    addInterruption: (interruption) => {
      if (isFiniteNumber(interruption.startMs) && isFiniteNumber(interruption.endMs) && interruption.endMs > interruption.startMs) {
        interruptions.push({ ...interruption })
      }
    },
    pause,
    resume,
    isPaused: () => manualPauseStart !== null,
    snapshot,
    points: () => points,
    finish,
  }
}

function byTime(a: TimedValue, b: TimedValue): number {
  return a.tMs - b.tMs
}

/**
 * Processes a complete trace (a finished recording, an import, or a stored
 * stream) through the same incremental engine the live recorder uses.
 */
/** Engine settings for an imported trace (see IMPORT_TRACK_OVERRIDES); decided from the data so re-processing agrees. */
export function importTrackConfig(trace: RawTrace): Partial<TrackEngineConfig> {
  const intervals: number[] = []
  for (let i = 1; i < trace.fixes.length; i++) {
    const dt = trace.fixes[i].tMs - trace.fixes[i - 1].tMs
    if (dt > 0) intervals.push(dt)
  }
  const median = quantile(intervals, 0.5)
  const sparse = median !== null && median > SPARSE_IMPORT_INTERVAL_MS
  return sparse ? { ...IMPORT_TRACK_OVERRIDES, ...SPARSE_IMPORT_OVERRIDES } : { ...IMPORT_TRACK_OVERRIDES }
}

export function processTrack(trace: RawTrace, options: TrackProcessorOptions = {}): ProcessedTrack {
  const processor = createTrackProcessor(trace.platform === 'import'
    ? { ...options, config: { ...importTrackConfig(trace), ...(options.config ?? {}) } }
    : options)
  const endMs = replayTrace(processor, trace)
  return processor.finish(endMs)
}

/**
 * Feeds a whole trace (sensors, interruptions, fixes and manual pauses in
 * time order) into a processor without finishing it, and returns the trace's
 * end time. Used by `processTrack` and to resume a recovered recording. A
 * manual pause still open at the end of the trace stays open.
 */
export function replayTrace(processor: TrackProcessor, trace: RawTrace): number {
  for (const interruption of trace.interruptions ?? []) processor.addInterruption(interruption)
  for (const s of [...(trace.baroRelAltM ?? [])].sort(byTime)) processor.pushBaro(s.tMs, s.value)
  for (const s of [...(trace.heartRateBpm ?? [])].sort(byTime)) processor.pushHeartRate(s.tMs, s.value)
  for (const s of [...(trace.cadenceSpm ?? [])].sort(byTime)) processor.pushCadence(s.tMs, s.value)

  const fixes = [...trace.fixes].sort((a, b) => {
    const ta = isFiniteNumber(a.tMs) ? a.tMs : -Infinity
    const tb = isFiniteNumber(b.tMs) ? b.tMs : -Infinity
    return ta === tb ? 0 : ta < tb ? -1 : 1
  })
  const pauses = mergeIntervals(trace.manualPauses ?? [])
  let pauseIndex = 0
  let pausedNow = false
  const applyPausesUpTo = (tMs: number) => {
    while (pauseIndex < pauses.length) {
      const p = pauses[pauseIndex]
      if (!pausedNow && tMs >= p.startMs) {
        processor.pause(p.startMs)
        pausedNow = true
      } else if (pausedNow && tMs >= p.endMs) {
        processor.resume(p.endMs)
        pausedNow = false
        pauseIndex++
      } else {
        break
      }
    }
  }
  for (const fix of fixes) {
    if (isFiniteNumber(fix.tMs)) applyPausesUpTo(fix.tMs)
    processor.pushFix(fix)
  }
  const lastFix = fixes.length > 0 ? fixes[fixes.length - 1].tMs : 0
  const endMs = isFiniteNumber(trace.endMs) ? trace.endMs : isFiniteNumber(lastFix) ? lastFix : 0
  applyPausesUpTo(endMs)
  return endMs
}
