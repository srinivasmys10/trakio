// ─── Synthetic GPS traces for engine tests ────────────────────────────────────
// Deterministic (seeded) runs around a circular loop with realistic GPS error:
// correlated drift (AR(1), ~30 s correlation) plus white jitter, optional GPS
// speed, stops, hidden-tab periods, signal dropouts, manual pauses, outliers,
// mock fixes and a hill. Real recordings belong next to this file as *.jsonl
// (see README.md); synthetic traces only prove the logic, not the thresholds.

import { offsetLatLon } from '../geo'
import type { KnownInterruption, ManualPause, RawFix, RawTrace, TimedValue } from '../trackTypes'

export interface SecondsRange {
  fromS: number
  toS: number
}

export interface PauseSpec extends SecondsRange {
  /** Speed while paused (e.g. the user kept jogging); not counted by the engine. */
  moveMps?: number
}

export interface SyntheticOptions {
  seed?: number
  /** Running distance (excluding movement during manual pauses). */
  distanceKm?: number
  speedMps?: number
  /** 1σ correlated position error per axis, metres. */
  noiseM?: number
  /** 1σ white jitter per axis, metres. */
  jitterM?: number
  /** Reported accuracy (plus |N(0,1)|). */
  accuracyM?: number
  /** Provide GPS (Doppler) speed, as Android does; browsers often do not. */
  gpsSpeed?: boolean
  /** Standing still before the start of running. */
  stationaryS?: number
  /** Stops during running, at running-seconds offsets. */
  stops?: SecondsRange[]
  /** Page hidden: no fixes, labelled as an interruption. Times are absolute seconds. */
  hidden?: SecondsRange[]
  /** Signal lost: no fixes. Absolute seconds. */
  dropouts?: SecondsRange[]
  /** Manual pauses. Absolute seconds. */
  manualPauses?: PauseSpec[]
  /** No fixes before this second (GPS acquiring). */
  startDelayS?: number
  /** Hill amplitude: altitude = 30 + climbM × sin(2π × lap fraction). */
  climbM?: number
  altitudeNoiseM?: number
  /** Seconds at which a bad fix 300 m away (reporting good accuracy) replaces the real one. */
  outliersAtS?: number[]
  /** Seconds at which a mock fix is inserted. */
  mockAtS?: number[]
  /** Barometer channel (relative altitude) with this noise; omitted when undefined. */
  baroNoiseM?: number
  /** Heart rate channel at 1 Hz. */
  heartRateBpm?: number
  lat0?: number
  lon0?: number
}

export interface SyntheticTruth {
  /** Distance the runner covered while not manually paused. */
  distanceM: number
  /** Distance covered outside hidden/dropout periods (what a correct engine can measure). */
  measurableDistanceM: number
  /** Time spent running (not stopped, not paused). */
  movingMs: number
  durationMs: number
  /** Real elevation gain of the profile. */
  elevationGainM: number
}

export interface SyntheticTrace {
  trace: RawTrace
  truth: SyntheticTruth
}

type RandomSource = () => number

function mulberry32(seed: number): RandomSource {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function inRanges(s: number, ranges: readonly SecondsRange[] | undefined): boolean {
  return (ranges ?? []).some(r => s >= r.fromS && s < r.toS)
}

export function syntheticRun(options: SyntheticOptions = {}): SyntheticTrace {
  const rnd = mulberry32(options.seed ?? 1)
  const gauss = () => {
    const u = rnd() || 1e-12
    const v = rnd()
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }
  const distanceM = (options.distanceKm ?? 5) * 1000
  const speed = options.speedMps ?? 3
  const noise = options.noiseM ?? 3
  const jitter = options.jitterM ?? 0.8
  const accuracy = options.accuracyM ?? 5
  const gpsSpeed = options.gpsSpeed ?? true
  const climb = options.climbM ?? 0
  const altNoise = options.altitudeNoiseM ?? 0
  const lat0 = options.lat0 ?? 51.5
  const lon0 = options.lon0 ?? -0.15
  const radius = distanceM / (2 * Math.PI)
  const phi = 0.97
  const k = Math.sqrt(1 - phi * phi)

  const fixes: RawFix[] = []
  const baro: TimedValue[] = []
  const heartRate: TimedValue[] = []
  let ex = 0
  let ey = 0
  let ez = 0
  let travelled = 0
  let runningDistance = 0
  let measurable = 0
  let runningSeconds = 0
  let movingS = 0
  let s = 0
  const maxS = 200_000

  for (; s < maxS; s++) {
    ex = phi * ex + k * noise * gauss()
    ey = phi * ey + k * noise * gauss()
    ez = phi * ez + k * altNoise * gauss()
    const pause = (options.manualPauses ?? []).find(p => s >= p.fromS && s < p.toS)
    const stationary = s < (options.stationaryS ?? 0)
    const stopped = !pause && !stationary && inRanges(runningSeconds, options.stops)
    let v = 0
    if (pause) v = pause.moveMps ?? 0
    else if (!stationary && !stopped) v = speed
    if (s > 0) {
      travelled += v
      if (!pause) runningDistance += v
      if (!pause && !inRanges(s, options.hidden) && !inRanges(s, options.dropouts)) measurable += v
    }
    if (!pause && !stationary) runningSeconds++
    if (v > 0 && !pause) movingS++

    const angle = travelled / radius
    const north = radius * (1 - Math.cos(angle)) + ey + gauss() * jitter
    const east = radius * Math.sin(angle) + ex + gauss() * jitter
    const lap = (travelled % distanceM) / distanceM
    const altitude = 30 + climb * Math.sin(2 * Math.PI * lap)
    const tMs = s * 1000
    if (options.baroNoiseM !== undefined) baro.push({ tMs, value: altitude - 30 + options.baroNoiseM * gauss() })
    if (options.heartRateBpm !== undefined) heartRate.push({ tMs, value: Math.round(options.heartRateBpm + 3 * gauss()) })

    const silent = s < (options.startDelayS ?? 0) || inRanges(s, options.hidden) || inRanges(s, options.dropouts)
    if (!silent) {
      const outlier = (options.outliersAtS ?? []).includes(s)
      const [lat, lon] = offsetLatLon(lat0, lon0, north, east + (outlier ? 300 : 0))
      const fix: RawFix = {
        tMs,
        wallMs: Date.UTC(2026, 11, 26, 6, 0, 0) + tMs,
        lat,
        lon,
        accM: accuracy + Math.abs(gauss()),
        altMslM: altitude + ez + 1.5 * gauss(),
      }
      if (gpsSpeed) fix.speedMps = v > 0 ? Math.max(0, v + 0.15 * gauss()) : Math.abs(0.1 * gauss())
      fixes.push(fix)
      if ((options.mockAtS ?? []).includes(s)) {
        const [mLat, mLon] = offsetLatLon(lat0, lon0, north + 50, east)
        fixes.push({ tMs: tMs + 500, lat: mLat, lon: mLon, accM: 3, mock: true })
      }
    }
    if (runningDistance >= distanceM) break
  }

  const interruptions: KnownInterruption[] = (options.hidden ?? []).map(h => ({
    startMs: h.fromS * 1000, endMs: h.toS * 1000, reason: 'hidden_tab' as const,
  }))
  const manualPauses: ManualPause[] = (options.manualPauses ?? []).map(p => ({ startMs: p.fromS * 1000, endMs: p.toS * 1000 }))
  const laps = travelled / distanceM
  const trace: RawTrace = {
    fixes,
    interruptions,
    manualPauses,
    endMs: s * 1000,
    platform: gpsSpeed ? 'android' : 'web',
    provider: gpsSpeed ? 'fused' : 'browser',
  }
  if (baro.length > 0) trace.baroRelAltM = baro
  if (heartRate.length > 0) trace.heartRateBpm = heartRate
  return {
    trace,
    truth: {
      distanceM: runningDistance,
      measurableDistanceM: measurable,
      movingMs: movingS * 1000,
      durationMs: s * 1000,
      elevationGainM: 2 * climb * laps,
    },
  }
}

/** A noise-free straight line north at constant speed, one fix per second. */
export function straightLine(distanceM: number, speedMps: number, accuracyM = 5): RawTrace {
  const fixes: RawFix[] = []
  const seconds = Math.round(distanceM / speedMps)
  for (let s = 0; s <= seconds; s++) {
    const [lat, lon] = offsetLatLon(51.5, -0.15, s * speedMps, 0)
    fixes.push({ tMs: s * 1000, lat, lon, accM: accuracyM, speedMps })
  }
  return { fixes, endMs: seconds * 1000 }
}

export interface TrackRunOptions {
  seed?: number
  laps?: number
  speedMps?: number
  noiseM?: number
  accuracyM?: number
  gpsSpeed?: boolean
}

/** Laps of a standard 400 m track in lane 1 (84.39 m straights, 36.5 m bend radius). Tests corner-cutting. */
export function syntheticTrackRun(options: TrackRunOptions = {}): SyntheticTrace {
  const rnd = mulberry32(options.seed ?? 1)
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd())
  const radius = 36.5
  const straight = 84.39
  const lap = 2 * straight + 2 * Math.PI * radius
  const speed = options.speedMps ?? 3.5
  const noise = options.noiseM ?? 3
  const accuracy = options.accuracyM ?? 5
  const gpsSpeed = options.gpsSpeed ?? true
  const total = (options.laps ?? 10) * lap
  const position = (distance: number): [number, number] => {
    let d = distance % lap
    if (d < straight) return [d, -radius]
    d -= straight
    if (d < Math.PI * radius) {
      const th = -Math.PI / 2 + d / radius
      return [straight + radius * Math.cos(th), radius * Math.sin(th)]
    }
    d -= Math.PI * radius
    if (d < straight) return [straight - d, radius]
    d -= straight
    const th = Math.PI / 2 + d / radius
    return [radius * Math.cos(th), radius * Math.sin(th)]
  }
  const fixes: RawFix[] = []
  const phi = 0.97
  const k = Math.sqrt(1 - phi * phi)
  let ex = 0
  let ey = 0
  let s = 0
  for (; s * speed <= total; s++) {
    ex = phi * ex + k * noise * gauss()
    ey = phi * ey + k * noise * gauss()
    const [x, y] = position(s * speed)
    const [lat, lon] = offsetLatLon(51.5, -0.15, y + ey + 0.8 * gauss(), x + ex + 0.8 * gauss())
    const fix: RawFix = { tMs: s * 1000, lat, lon, accM: accuracy + Math.abs(gauss()) }
    if (gpsSpeed) fix.speedMps = speed + 0.15 * gauss()
    fixes.push(fix)
  }
  const distanceM = (s - 1) * speed
  return {
    trace: { fixes, endMs: (s - 1) * 1000, platform: gpsSpeed ? 'android' : 'web', provider: gpsSpeed ? 'fused' : 'browser' },
    truth: { distanceM, measurableDistanceM: distanceM, movingMs: (s - 1) * 1000, durationMs: (s - 1) * 1000, elevationGainM: 0 },
  }
}

/** Phone lying still for `seconds`: ±3 m jitter, 5 m accuracy, no speed. */
export function stationaryTrace(seconds: number, seed = 1): RawTrace {
  let x = seed
  const rand = () => { x = (x * 16807) % 2147483647; return x / 2147483647 - 0.5 }
  const fixes = Array.from({ length: seconds }, (_, i) => {
    const [lat, lon] = offsetLatLon(-33.87, 151.21, rand() * 6, rand() * 6)
    return { tMs: i * 1000, lat, lon, accM: 5, speedMps: 0 }
  })
  return { fixes, endMs: seconds * 1000, platform: 'android' }
}
