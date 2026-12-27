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
// the clip's replay length; 4× (default) is 7.5 s, 8× is 3.75 s. Every replay
// frame shows the travelled route, moving marker and the chosen live stats.
// Once the route finishes, the clip holds on an activity-summary end card.

export const REPLAY_CLIP_WIDTH = 1080
export const REPLAY_CLIP_HEIGHT = 1920
/** The full-bleed route/map band at the top of the portrait clip. */
export const REPLAY_CLIP_MAP_HEIGHT = 1056
export const REPLAY_CLIP_FPS = 30
export const REPLAY_CLIP_PADDING = 72
/** How long the activity-summary end card is held after the replay finishes. */
export const REPLAY_CLIP_SUMMARY_MS = 2500

export interface MapBounds {
  west: number
  south: number
  east: number
  north: number
}

// ─── Editable clip parts ─────────────────────────────────────────────────────

export const REPLAY_CLIP_PART_IDS = [
  'header', 'title', 'date', 'source', 'distance', 'time', 'pace', 'progress', 'footer', 'summary', 'extras',
] as const

export type ReplayClipPartId = (typeof REPLAY_CLIP_PART_IDS)[number]

export type ReplayClipParts = Record<ReplayClipPartId, boolean>

export interface ReplayClipPartOption {
  id: ReplayClipPartId
  label: string
  description: string
  group: 'replay' | 'summary'
}

/** Parts the user can show or hide in the shared replay clip. */
export const REPLAY_CLIP_PART_OPTIONS: readonly ReplayClipPartOption[] = [
  { id: 'header', label: 'Trakio header', description: 'Trakio bar and replay speed at the top of the clip.', group: 'replay' },
  { id: 'title', label: 'Title', description: 'Run title on the replay and summary.', group: 'replay' },
  { id: 'date', label: 'Date', description: 'Date and time of the run.', group: 'replay' },
  { id: 'source', label: 'Recorded in browser text', description: 'The line under the title, such as “Recorded in the browser”.', group: 'replay' },
  { id: 'distance', label: 'Distance', description: 'Live distance and summary total.', group: 'replay' },
  { id: 'time', label: 'Moving time', description: 'Live moving time and summary total.', group: 'replay' },
  { id: 'pace', label: 'Pace', description: 'Live pace and summary average pace.', group: 'replay' },
  { id: 'progress', label: 'Progress bar', description: 'Progress line below the live stats.', group: 'replay' },
  { id: 'footer', label: 'Made with Trakio footer', description: '“Made with Trakio” and the clip label at the bottom.', group: 'replay' },
  { id: 'summary', label: 'Activity summary at the end', description: 'End card with totals after the replay finishes.', group: 'summary' },
  { id: 'extras', label: 'Extra summary stats', description: 'Elapsed time, elevation, heart rate and calories when recorded.', group: 'summary' },
]

export const DEFAULT_REPLAY_CLIP_PARTS: ReplayClipParts = {
  header: true,
  title: true,
  date: true,
  source: true,
  distance: true,
  time: true,
  pace: true,
  progress: true,
  footer: true,
  summary: true,
  extras: true,
}

/** Accepts partial/JSON stored values, defaulting anything missing or invalid to visible. */
export function normalizeReplayClipParts(value: unknown): ReplayClipParts {
  let raw = value
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { raw = null }
  }
  const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const parts: ReplayClipParts = { ...DEFAULT_REPLAY_CLIP_PARTS }
  for (const id of REPLAY_CLIP_PART_IDS) {
    if (typeof record[id] === 'boolean') parts[id] = record[id] as boolean
  }
  return parts
}

export interface ReplayClipSummaryMetric {
  id: string
  label: string
  value: string
  /** The editable part that controls this summary metric. */
  part: ReplayClipPartId
}

export interface ReplayClipModel {
  activityId: string
  title: string
  dateLine: string
  sourceLine: string
  units: Units
  dark: boolean
  speed: number
  /** Replay animation length, ms (30 s at 1×). */
  replayDurationMs: number
  /** Activity-summary hold after the replay, ms (0 when hidden). */
  summaryDurationMs: number
  /** Total real-time clip length, ms (replay + summary hold). */
  durationMs: number
  parts: ReplayClipParts
  replay: RouteReplay
  /** Route projected into the clip's map band, for offline/WebGL fallback drawing. */
  route: RouteGeometry | null
  totalDistanceM: number
  totalMovingMs: number
  summaryMetrics: ReplayClipSummaryMetric[]
}

export type ReplayClipPhase = 'replay' | 'summary'

export interface ReplayClipFrame {
  elapsedMs: number
  /** Progress along the route during the replay phase; 1 on the summary card. */
  fraction: number
  phase: ReplayClipPhase
  /** 0..1 through the end-of-replay summary hold (0 during replay). */
  summaryProgress: number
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

/** Replay-animation length for a replay speed (30 s at 1×, 7.5 s at 4×). */
export function replayClipDurationMs(speed: number): number {
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 4
  return Math.max(1, Math.round(REPLAY_BASE_MS / safeSpeed))
}

/** Total clip length including the optional activity-summary end card. */
export function replayClipTotalDurationMs(speed: number, parts: ReplayClipParts = DEFAULT_REPLAY_CLIP_PARTS): number {
  return replayClipDurationMs(speed) + (parts.summary ? REPLAY_CLIP_SUMMARY_MS : 0)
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

export function formatReplayClipElevation(metres: number, units: Units): string {
  const safe = Number.isFinite(metres) ? Math.max(0, metres) : 0
  return units === 'imperial' ? `${Math.round(safe * 3.28084)} ft` : `${Math.round(safe)} m`
}

export function replayClipFileName(activity: RunActivity, extension: string): string {
  const safeExtension = extension.replace(/[^a-z0-9]/gi, '') || 'webm'
  return exportFileName(activity, 'png').replace(/\.png$/i, `-replay.${safeExtension}`)
}

function buildSummaryMetrics(activity: RunActivity, units: Units, parts: ReplayClipParts): ReplayClipSummaryMetric[] {
  const metrics: ReplayClipSummaryMetric[] = []
  if (parts.distance) {
    metrics.push({
      id: 'distance', label: 'Distance',
      value: formatReplayClipDistance(activity.distanceM, units), part: 'distance',
    })
  }
  if (parts.time) {
    metrics.push({
      id: 'time', label: activity.movingTimeEstimated ? 'Time' : 'Moving time',
      value: formatClock(activity.movingS), part: 'time',
    })
  }
  if (parts.pace) {
    const pace = activity.distanceM > 0 && activity.movingS > 0 ? activity.movingS / (activity.distanceM / 1000) : null
    metrics.push({
      id: 'pace', label: 'Average pace', value: formatReplayClipPace(pace, units), part: 'pace',
    })
  }
  if (parts.extras) {
    if (!activity.movingTimeEstimated && activity.elapsedS - activity.movingS >= 5) {
      metrics.push({ id: 'elapsed', label: 'Elapsed time', value: formatClock(activity.elapsedS), part: 'extras' })
    }
    if (activity.elevationGainM !== null) {
      metrics.push({ id: 'gain', label: 'Elevation gain', value: formatReplayClipElevation(activity.elevationGainM, units), part: 'extras' })
    }
    if (activity.elevationLossM !== null) {
      metrics.push({ id: 'loss', label: 'Elevation loss', value: formatReplayClipElevation(activity.elevationLossM, units), part: 'extras' })
    }
    if (activity.avgHeartRateBpm !== null) {
      metrics.push({ id: 'hr', label: 'Avg heart rate', value: `${Math.round(activity.avgHeartRateBpm)} bpm`, part: 'extras' })
    }
    if (activity.maxHeartRateBpm !== null) {
      metrics.push({ id: 'hrmax', label: 'Max heart rate', value: `${Math.round(activity.maxHeartRateBpm)} bpm`, part: 'extras' })
    }
    if (activity.avgCadenceSpm !== null) {
      metrics.push({ id: 'cadence', label: 'Avg cadence', value: `${Math.round(activity.avgCadenceSpm)} spm`, part: 'extras' })
    }
    if (activity.caloriesKcal !== null) {
      metrics.push({ id: 'calories', label: 'Calories', value: `${Math.round(activity.caloriesKcal)} kcal`, part: 'extras' })
    }
  }
  return metrics
}

export function buildReplayClipModel({ activity, processed, replay, units, dark, speed, parts }: {
  activity: RunActivity
  processed: ProcessedTrack | null
  replay: RouteReplay | null
  units: Units
  dark: boolean
  speed: number
  parts?: Partial<ReplayClipParts> | ReplayClipParts | null
}): ReplayClipModel | null {
  if (!replay || !(replay.durationMs > 0)) return null
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 4
  const resolvedParts = normalizeReplayClipParts(parts ?? DEFAULT_REPLAY_CLIP_PARTS)
  const replayDurationMs = replayClipDurationMs(safeSpeed)
  const summaryDurationMs = resolvedParts.summary ? REPLAY_CLIP_SUMMARY_MS : 0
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
    speed: safeSpeed,
    replayDurationMs,
    summaryDurationMs,
    durationMs: replayDurationMs + summaryDurationMs,
    parts: resolvedParts,
    replay,
    route,
    totalDistanceM: replay.distanceM,
    totalMovingMs: replay.durationMs,
    summaryMetrics: buildSummaryMetrics(activity, units, resolvedParts),
  }
}

function makeClipFrame(
  model: ReplayClipModel,
  movingTimeMs: number,
  elapsedMs: number,
  phase: ReplayClipPhase,
  summaryProgress: number,
): ReplayClipFrame {
  const { replay } = model
  const moving = clamp(Number.isFinite(movingTimeMs) ? movingTimeMs : 0, 0, replay.durationMs)
  const frame = replayFrameAt(replay, moving)
  const fraction = replay.durationMs > 0 ? clamp(frame.timeMs / replay.durationMs, 0, 1) : 1
  // ms / m equals seconds per km: (ms / 1000) / (m / 1000).
  const pace = frame.distanceM > 0.5 ? frame.timeMs / frame.distanceM : null
  return {
    elapsedMs: clamp(Number.isFinite(elapsedMs) ? elapsedMs : fraction * model.replayDurationMs, 0, model.durationMs),
    fraction,
    phase,
    summaryProgress: phase === 'summary' ? clamp(summaryProgress, 0, 1) : 0,
    movingTimeMs: frame.timeMs,
    distanceM: frame.distanceM,
    distanceLabel: formatReplayClipDistance(frame.distanceM, model.units),
    timeLabel: formatClock(frame.timeMs / 1000),
    paceLabel: formatReplayClipPace(pace, model.units),
    progress: replayProgress(replay, frame),
    done: frame.done,
  }
}

/** Frame at real-time elapsed ms in the clip (replay, then summary end card). */
export function replayClipFrameAt(model: ReplayClipModel, elapsedMs: number): ReplayClipFrame {
  const raw = Number.isFinite(elapsedMs) ? elapsedMs : 0
  const elapsed = clamp(raw, 0, model.durationMs)
  const replayEnded = model.replayDurationMs <= 0 || elapsed >= model.replayDurationMs
  if (model.summaryDurationMs > 0 && replayEnded) {
    const progress = clamp((elapsed - model.replayDurationMs) / model.summaryDurationMs, 0, 1)
    return makeClipFrame(model, model.replay.durationMs, elapsed, 'summary', progress)
  }
  const fraction = model.replayDurationMs > 0 ? clamp(elapsed / model.replayDurationMs, 0, 1) : 1
  return makeClipFrame(model, fraction * model.replay.durationMs, elapsed, 'replay', 0)
}

/** Frame at a moving-timeline time, used for the still-image fallback. */
export function replayClipFrameAtMovingTime(model: ReplayClipModel, movingTimeMs: number): ReplayClipFrame {
  const moving = clamp(Number.isFinite(movingTimeMs) ? movingTimeMs : 0, 0, model.replay.durationMs)
  const fraction = model.replay.durationMs > 0 ? moving / model.replay.durationMs : 1
  return makeClipFrame(model, moving, fraction * model.replayDurationMs, 'replay', 0)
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
