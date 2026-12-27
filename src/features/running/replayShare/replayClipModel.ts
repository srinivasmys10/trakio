import { exportFileName } from '../../../lib/running/files/exportRun'
import type { RunActivity } from '../../../lib/running/activityRecord'
import type { ProcessedTrack } from '../../../lib/running/trackTypes'
import { METERS_PER_MILE, type Units } from '../../../lib/units'
import { formatClock, formatRunDateTime, routeGeometry, sourceLabel, type RouteGeometry } from '../detail/runDetailModel'
import {
  REPLAY_BASE_MS, replayFrameAt, replayProgress, type ReplayProgress, type RouteReplay,
} from '../detail/routeReplay'

// ─── Replay share clip model (pure) ──────────────────────────────────────────
// A 9:16 portrait clip of the route replay. At 1× the 30 s replay timeline is
// the clip's real duration; 4× (default) is 7.5 s, 8× is 3.75 s. Every frame
// shows the travelled route, moving marker and live distance / time / pace.

export const REPLAY_CLIP_WIDTH = 1080
export const REPLAY_CLIP_HEIGHT = 1920
/** The full-bleed route/map band at the top of the portrait clip. */
export const REPLAY_CLIP_MAP_HEIGHT = 1056
export const REPLAY_CLIP_FPS = 30
export const REPLAY_CLIP_PADDING = 72

export interface MapBounds {
  west: number
  south: number
  east: number
  north: number
}

export interface ReplayClipModel {
  activityId: string
  title: string
  dateLine: string
  sourceLine: string
  units: Units
  dark: boolean
  speed: number
  /** Real-time length of the clip, ms. */
  durationMs: number
  replay: RouteReplay
  /** Route projected into the clip's map band, for offline/WebGL fallback drawing. */
  route: RouteGeometry | null
  totalDistanceM: number
  totalMovingMs: number
}

export interface ReplayClipFrame {
  elapsedMs: number
  fraction: number
  movingTimeMs: number
  distanceM: number
  distanceLabel: string
  timeLabel: string
  paceLabel: string
  progress: ReplayProgress
  done: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Real-time length of the clip for a replay speed. */
export function replayClipDurationMs(speed: number): number {
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 4
  return Math.max(1, Math.round(REPLAY_BASE_MS / safeSpeed))
}

export function formatReplayClipDuration(ms: number): string {
  const seconds = Math.max(0, Number.isFinite(ms) ? ms : 0) / 1000
  return `${seconds.toFixed(2).replace(/\.?0+$/, '')} s`
}

export function formatReplayClipDistance(metres: number, units: Units): string {
  const safe = Number.isFinite(metres) ? Math.max(0, metres) : 0
  if (units === 'imperial') return `${(safe / METERS_PER_MILE).toFixed(2)} mi`
  return `${(safe / 1000).toFixed(2)} km`
}

export function formatReplayClipPace(secondsPerKm: number | null, units: Units): string {
  if (secondsPerKm === null || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return '—'
  const seconds = Math.round(units === 'imperial' ? secondsPerKm * (METERS_PER_MILE / 1000) : secondsPerKm)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} ${units === 'imperial' ? '/mi' : '/km'}`
}

export function replayClipFileName(activity: RunActivity, extension: string): string {
  const safeExtension = extension.replace(/[^a-z0-9]/gi, '') || 'webm'
  return exportFileName(activity, 'png').replace(/\.png$/i, `-replay.${safeExtension}`)
}

export function buildReplayClipModel({ activity, processed, replay, units, dark, speed }: {
  activity: RunActivity
  processed: ProcessedTrack | null
  replay: RouteReplay | null
  units: Units
  dark: boolean
  speed: number
}): ReplayClipModel | null {
  if (!replay || !(replay.durationMs > 0)) return null
  const points = processed?.points ?? replay.samples.map(sample => ({
    lat: sample.lat, lon: sample.lon, segment: sample.segment,
  }))
  const route = routeGeometry(points, REPLAY_CLIP_WIDTH, 150, 800)
  return {
    activityId: activity.id,
    title: activity.title,
    dateLine: formatRunDateTime(activity.startedAt, activity.timezone),
    sourceLine: sourceLabel(activity.source, activity.recordingPlatform),
    units,
    dark,
    speed: Number.isFinite(speed) && speed > 0 ? speed : 4,
    durationMs: replayClipDurationMs(speed),
    replay,
    route,
    totalDistanceM: replay.distanceM,
    totalMovingMs: replay.durationMs,
  }
}

function makeClipFrame(model: ReplayClipModel, movingTimeMs: number, elapsedMs: number): ReplayClipFrame {
  const { replay } = model
  const moving = clamp(Number.isFinite(movingTimeMs) ? movingTimeMs : 0, 0, replay.durationMs)
  const frame = replayFrameAt(replay, moving)
  const fraction = replay.durationMs > 0 ? clamp(frame.timeMs / replay.durationMs, 0, 1) : 1
  // ms / m equals seconds per km: (ms / 1000) / (m / 1000).
  const pace = frame.distanceM > 0.5 ? frame.timeMs / frame.distanceM : null
  return {
    elapsedMs: clamp(Number.isFinite(elapsedMs) ? elapsedMs : fraction * model.durationMs, 0, model.durationMs),
    fraction,
    movingTimeMs: frame.timeMs,
    distanceM: frame.distanceM,
    distanceLabel: formatReplayClipDistance(frame.distanceM, model.units),
    timeLabel: formatClock(frame.timeMs / 1000),
    paceLabel: formatReplayClipPace(pace, model.units),
    progress: replayProgress(replay, frame),
    done: frame.done,
  }
}

/** Frame at real-time elapsed ms in the clip. */
export function replayClipFrameAt(model: ReplayClipModel, elapsedMs: number): ReplayClipFrame {
  const elapsed = clamp(Number.isFinite(elapsedMs) ? elapsedMs : 0, 0, model.durationMs)
  const fraction = model.durationMs > 0 ? elapsed / model.durationMs : 1
  const movingTimeMs = fraction * model.replay.durationMs
  return makeClipFrame(model, movingTimeMs, elapsed)
}

/** Frame at a moving-timeline time, used for the still-image fallback. */
export function replayClipFrameAtMovingTime(model: ReplayClipModel, movingTimeMs: number): ReplayClipFrame {
  const moving = clamp(Number.isFinite(movingTimeMs) ? movingTimeMs : 0, 0, model.replay.durationMs)
  const fraction = model.replay.durationMs > 0 ? moving / model.replay.durationMs : 1
  return makeClipFrame(model, moving, fraction * model.durationMs)
}

// ─── Map projection for captured route tiles ─────────────────────────────────

const MAX_MERCATOR_LAT = 85.05112878

function mercatorY(lat: number): number {
  const clamped = clamp(lat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT)
  return Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360))
}

/**
 * Projects a coordinate into a north-up MapLibre capture using its viewport
 * bounds. Returns null if the bounds or size are unusable.
 */
export function projectMapPoint(
  lon: number,
  lat: number,
  bounds: MapBounds,
  width: number,
  height: number,
): { x: number; y: number } | null {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || !(width > 0) || !(height > 0)) return null
  const { west, east, south, north } = bounds
  if (![west, east, south, north].every(Number.isFinite)) return null
  const xSpan = east - west
  const northY = mercatorY(north)
  const southY = mercatorY(south)
  const ySpan = northY - southY
  if (!(xSpan > 0) || !(ySpan > 0)) return null
  const x = ((lon - west) / xSpan) * width
  const y = ((northY - mercatorY(lat)) / ySpan) * height
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}
