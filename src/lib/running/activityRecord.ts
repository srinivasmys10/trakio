// ─── Run activity records (pure) ──────────────────────────────────────────────
// Turns a processed track (trackProcessing.ts) into the saved activity shape,
// validates it against the database limits, and maps it to and from the
// `run_activities` / `run_activity_splits` rows (PLAN.md §3.2, milestone M2).
// No storage, network or React imports: the data layer (src/lib/runActivities.ts)
// and the offline replay use these helpers.

import { roundTo } from './geo'
import type { ActivitySource, EncodedStream } from './streamCodec'
import type { GpsQualitySummary, ProcessedTrack, RouteBounds, TrackSplit } from './trackTypes'

export const MAX_TITLE_LENGTH = 80
export const MAX_NOTES_LENGTH = 500
/** Shared with free_runs: distance_m ≤ 200 km, duration_s ≤ 24 h. */
export const MAX_ACTIVITY_DISTANCE_M = 200_000
export const MAX_ACTIVITY_DURATION_S = 86_400

export type RecordingPlatform = 'android' | 'ios' | 'web'
export type ActivityType = 'run' | 'walk'

export const ACTIVITY_TYPES: readonly ActivityType[] = ['run', 'walk']

export function activityTypeLabel(activityType: ActivityType | undefined): string {
  return activityType === 'walk' ? 'Walk' : 'Run'
}

export interface RunActivity {
  /** Client-generated UUID; also the linked free_runs.ref. */
  id: string
  activityType: ActivityType
  title: string
  notes: string | null
  /** Rate of perceived exertion, 1–10. */
  rpe: number | null
  /** Start instant, ISO 8601 UTC. */
  startedAt: string
  /** IANA timezone at the start; decides `localDate`. */
  timezone: string
  /** YYYY-MM-DD in `timezone`; history groups runs by this. */
  localDate: string
  elapsedS: number
  movingS: number
  movingTimeEstimated: boolean
  distanceM: number
  elevationGainM: number | null
  elevationLossM: number | null
  avgHeartRateBpm: number | null
  maxHeartRateBpm: number | null
  avgCadenceSpm: number | null
  caloriesKcal: number | null
  source: ActivitySource
  /** Provider record id (Health Connect) or file hash, for import dedupe. */
  sourceUid: string | null
  recordingPlatform: RecordingPlatform | null
  hasRoute: boolean
  routeBounds: RouteBounds | null
  gpsQuality: GpsQualitySummary | null
  engineVersion: number
  /** ISO time of the last title/notes/RPE edit; newer wins across devices. */
  clientUpdatedAt: string
  splits: TrackSplit[]
}

export interface RunActivityDetails {
  title: string
  notes: string | null
  rpe: number | null
}

export interface BuildRunActivityInput {
  id: string
  activityType?: ActivityType
  /** Wall-clock start, epoch ms. */
  startedAtMs: number
  timezone: string
  processed: ProcessedTrack
  source: ActivitySource
  sourceUid?: string | null
  recordingPlatform?: RecordingPlatform | null
  title?: string | null
  notes?: string | null
  rpe?: number | null
  /** Imports without pause data set this; moving time then equals elapsed time. */
  movingTimeEstimated?: boolean
  caloriesKcal?: number | null
  /** Overrides `Date.now()` for `clientUpdatedAt` (tests). */
  nowMs?: number
}

// ─── Time zones ───────────────────────────────────────────────────────────────

/** The given IANA zone when the runtime knows it, else 'UTC'. */
export function resolveTimezone(timezone: string | null | undefined): string {
  if (!timezone) return 'UTC'
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(0)
    return timezone
  } catch {
    return 'UTC'
  }
}

/** The device's current IANA timezone, or 'UTC'. */
export function deviceTimezone(): string {
  try {
    return resolveTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone)
  } catch {
    return 'UTC'
  }
}

interface ZonedParts {
  year: string
  month: string
  day: string
  hour: number
}

function zonedParts(epochMs: number, timezone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: resolveTimezone(timezone),
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(epochMs))
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  return { year: get('year'), month: get('month'), day: get('day'), hour: Number(get('hour')) % 24 }
}

/** Calendar date (YYYY-MM-DD) of an instant in a timezone, so runs near midnight land on the right day. */
export function localDateIn(epochMs: number, timezone: string): string {
  const p = zonedParts(epochMs, timezone)
  return `${p.year}-${p.month}-${p.day}`
}

/** "Morning Run", "Lunch Run", … from the local start hour. */
export function defaultRunTitle(epochMs: number, timezone: string): string {
  return defaultActivityTitle(epochMs, timezone, 'run')
}

/** "Morning Walk", "Lunch Walk", … or the run equivalent from the local start hour. */
export function defaultActivityTitle(epochMs: number, timezone: string, activityType: ActivityType = 'run'): string {
  const noun = activityTypeLabel(activityType)
  const hour = zonedParts(epochMs, timezone).hour
  if (hour >= 5 && hour < 11) return `Morning ${noun}`
  if (hour >= 11 && hour < 14) return `Lunch ${noun}`
  if (hour >= 14 && hour < 17) return `Afternoon ${noun}`
  if (hour >= 17 && hour < 21) return `Evening ${noun}`
  return `Night ${noun}`
}

// ─── Details (title, notes, RPE) ──────────────────────────────────────────────

/** Trims and normalises user-editable fields; empty title becomes the fallback ('Run'), empty notes null. */
export function normaliseDetails(details: Partial<RunActivityDetails>, fallbackTitle = 'Run'): RunActivityDetails {
  const title = (details.title ?? '').trim().replace(/\s+/g, ' ')
  const notes = (details.notes ?? '').trim()
  const rpe = details.rpe
  return {
    title: title || fallbackTitle,
    notes: notes || null,
    rpe: typeof rpe === 'number' && Number.isFinite(rpe) ? Math.round(rpe) : null,
  }
}

/** A user-facing problem with the details, or null when they can be saved. */
export function validateDetails(details: RunActivityDetails): string | null {
  if (details.title.length > MAX_TITLE_LENGTH) return `Keep the title to ${MAX_TITLE_LENGTH} characters.`
  if (details.notes !== null && details.notes.length > MAX_NOTES_LENGTH) return `Keep notes to ${MAX_NOTES_LENGTH} characters.`
  if (details.rpe !== null && (details.rpe < 1 || details.rpe > 10)) return 'Effort should be between 1 and 10.'
  return null
}

// ─── Build and validate ───────────────────────────────────────────────────────

function compactGpsQuality(gps: GpsQualitySummary): GpsQualitySummary {
  const r = (v: number | null, d: number) => (v === null ? null : roundTo(v, d))
  return {
    acceptedFixes: gps.acceptedFixes,
    lowQualityFixes: gps.lowQualityFixes,
    rejected: { ...gps.rejected },
    medianAccuracyM: r(gps.medianAccuracyM, 1),
    p90AccuracyM: r(gps.p90AccuracyM, 1),
    gapCount: gps.gapCount,
    gapMs: Math.round(gps.gapMs),
    speedCoverage: roundTo(gps.speedCoverage, 3),
  }
}

function roundedSplit(s: TrackSplit): TrackSplit {
  const r = (v: number | null, d: number) => (v === null ? null : roundTo(v, d))
  const elapsedMs = Math.max(0, Math.round(s.elapsedMs))
  return {
    index: s.index,
    startMs: Math.max(0, Math.round(s.startMs)),
    endMs: Math.max(Math.round(s.startMs), Math.round(s.endMs)),
    distanceM: roundTo(s.distanceM, 2),
    elapsedMs,
    movingMs: Math.min(elapsedMs, Math.max(0, Math.round(s.movingMs))),
    paceSPerKm: s.paceSPerKm !== null && s.paceSPerKm > 0 ? roundTo(s.paceSPerKm, 2) : null,
    elevationDeltaM: r(s.elevationDeltaM, 1),
    avgHeartRateBpm: r(s.avgHeartRateBpm, 1),
    avgCadenceSpm: r(s.avgCadenceSpm, 1),
    isPartial: s.isPartial,
  }
}

const optional = (v: number | null, digits: number): number | null => (v === null || !Number.isFinite(v) ? null : roundTo(v, digits))

/** The activity to save for a processed run. Measured values are rounded here, once. */
export function buildRunActivity(input: BuildRunActivityInput): RunActivity {
  const { processed } = input
  const summary = processed.summary
  const timezone = resolveTimezone(input.timezone)
  const activityType = input.activityType ?? 'run'
  const elapsedS = Math.round(summary.elapsedMs / 1000)
  const movingS = input.movingTimeEstimated ? elapsedS : Math.min(elapsedS, Math.round(summary.movingMs / 1000))
  const details = normaliseDetails({
    title: input.title ?? defaultActivityTitle(input.startedAtMs, timezone, activityType),
    notes: input.notes ?? null,
    rpe: input.rpe ?? null,
  }, activityTypeLabel(activityType))
  const bounds = summary.routeBounds
  return {
    id: input.id,
    activityType,
    ...details,
    startedAt: new Date(input.startedAtMs).toISOString(),
    timezone,
    localDate: localDateIn(input.startedAtMs, timezone),
    elapsedS,
    movingS,
    movingTimeEstimated: input.movingTimeEstimated ?? false,
    distanceM: Math.round(summary.distanceM),
    elevationGainM: optional(summary.elevationGainM, 1),
    elevationLossM: optional(summary.elevationLossM, 1),
    avgHeartRateBpm: optional(summary.avgHeartRateBpm, 1),
    maxHeartRateBpm: optional(summary.maxHeartRateBpm, 1),
    avgCadenceSpm: optional(summary.avgCadenceSpm, 1),
    caloriesKcal: input.caloriesKcal === undefined || input.caloriesKcal === null ? null : Math.round(input.caloriesKcal),
    source: input.source,
    sourceUid: input.sourceUid ?? null,
    recordingPlatform: input.recordingPlatform ?? null,
    hasRoute: summary.hasRoute,
    routeBounds: bounds === null ? null : {
      minLat: roundTo(bounds.minLat, 6), minLon: roundTo(bounds.minLon, 6),
      maxLat: roundTo(bounds.maxLat, 6), maxLon: roundTo(bounds.maxLon, 6),
    },
    gpsQuality: summary.hasRoute ? compactGpsQuality(summary.gps) : null,
    engineVersion: processed.engineVersion,
    clientUpdatedAt: new Date(input.nowMs ?? Date.now()).toISOString(),
    splits: processed.splits.map(roundedSplit),
  }
}

const inRange = (v: number | null, min: number, max: number) => v === null || (Number.isFinite(v) && v >= min && v <= max)

/** A user-facing reason the activity cannot be saved, or null when it can. */
export function validateRunActivity(activity: RunActivity): string | null {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(activity.id)) {
    return 'This run has an invalid id.'
  }
  if (!ACTIVITY_TYPES.includes(activity.activityType)) return 'This activity has an invalid type.'
  if (!(activity.elapsedS >= 1)) return 'This run has no recorded time, so there is nothing to save.'
  if (activity.elapsedS > MAX_ACTIVITY_DURATION_S || activity.distanceM > MAX_ACTIVITY_DISTANCE_M) {
    return 'Runs longer than 200 km or 24 hours cannot be saved.'
  }
  if (activity.movingS < 0 || activity.movingS > activity.elapsedS || activity.distanceM < 0) return 'This run has invalid times.'
  if (Number.isNaN(Date.parse(activity.startedAt))) return 'This run has an invalid start time.'
  if (!inRange(activity.elevationGainM, 0, 20_000) || !inRange(activity.elevationLossM, 0, 20_000)) return 'This run has invalid elevation.'
  if (!inRange(activity.avgHeartRateBpm, 20, 250) || !inRange(activity.maxHeartRateBpm, 20, 250)) return 'This run has invalid heart rate data.'
  if (!inRange(activity.avgCadenceSpm, 0, 300)) return 'This run has invalid cadence data.'
  if (!inRange(activity.caloriesKcal, 0, 20_000)) return 'This run has invalid calories.'
  if (activity.splits.length > 1000) return 'This run has too many splits.'
  return validateDetails({ title: activity.title, notes: activity.notes, rpe: activity.rpe })
}

/** The free_runs summary mirrored for history, stats, streaks and XP. */
export function freeRunSummary(activity: RunActivity): { date: string; distanceM: number; durationS: number; notes: string | null; activityType: ActivityType } {
  return {
    date: activity.localDate,
    distanceM: activity.distanceM,
    durationS: activity.movingS > 0 ? activity.movingS : activity.elapsedS,
    notes: activity.notes,
    activityType: activity.activityType,
  }
}

// ─── Database rows ────────────────────────────────────────────────────────────

export interface RunActivityRowData {
  id: string
  activity_type: ActivityType
  title: string
  notes: string | null
  rpe: number | null
  started_at: string
  timezone: string
  local_date: string
  elapsed_s: number
  moving_s: number
  moving_time_estimated: boolean
  distance_m: number
  elevation_gain_m: number | null
  elevation_loss_m: number | null
  avg_heart_rate_bpm: number | null
  max_heart_rate_bpm: number | null
  avg_cadence_spm: number | null
  calories_kcal: number | null
  source: ActivitySource
  source_uid: string | null
  recording_platform: RecordingPlatform | null
  has_route: boolean
  route_bounds: RouteBounds | null
  gps_quality: GpsQualitySummary | null
  engine_version: number
  client_updated_at: string
}

export interface RunActivitySplitRowData {
  split_index: number
  start_ms: number
  end_ms: number
  distance_m: number
  elapsed_ms: number
  moving_ms: number
  pace_s_per_km: number | null
  elevation_delta_m: number | null
  avg_heart_rate_bpm: number | null
  avg_cadence_spm: number | null
  is_partial: boolean
}

export interface RunActivityStreamRowData {
  encoding: string
  data: string
  sample_count: number
  byte_size: number
  sha256: string | null
}

export const RUN_ACTIVITY_COLUMNS = [
  'id', 'activity_type', 'title', 'notes', 'rpe', 'started_at', 'timezone', 'local_date', 'elapsed_s', 'moving_s',
  'moving_time_estimated', 'distance_m', 'elevation_gain_m', 'elevation_loss_m', 'avg_heart_rate_bpm',
  'max_heart_rate_bpm', 'avg_cadence_spm', 'calories_kcal', 'source', 'source_uid', 'recording_platform',
  'has_route', 'route_bounds', 'gps_quality', 'engine_version', 'client_updated_at',
].join(', ')

export const RUN_ACTIVITY_SPLIT_COLUMNS = [
  'split_index', 'start_ms', 'end_ms', 'distance_m', 'elapsed_ms', 'moving_ms', 'pace_s_per_km',
  'elevation_delta_m', 'avg_heart_rate_bpm', 'avg_cadence_spm', 'is_partial',
].join(', ')

export function toActivityRow(a: RunActivity): RunActivityRowData {
  return {
    id: a.id,
    activity_type: a.activityType,
    title: a.title,
    notes: a.notes,
    rpe: a.rpe,
    started_at: a.startedAt,
    timezone: a.timezone,
    local_date: a.localDate,
    elapsed_s: Math.round(a.elapsedS),
    moving_s: Math.round(a.movingS),
    moving_time_estimated: a.movingTimeEstimated,
    distance_m: Math.round(a.distanceM),
    elevation_gain_m: a.elevationGainM,
    elevation_loss_m: a.elevationLossM,
    avg_heart_rate_bpm: a.avgHeartRateBpm,
    max_heart_rate_bpm: a.maxHeartRateBpm,
    avg_cadence_spm: a.avgCadenceSpm,
    calories_kcal: a.caloriesKcal === null ? null : Math.round(a.caloriesKcal),
    source: a.source,
    source_uid: a.sourceUid,
    recording_platform: a.recordingPlatform,
    has_route: a.hasRoute,
    route_bounds: a.routeBounds,
    gps_quality: a.gpsQuality,
    engine_version: a.engineVersion,
    client_updated_at: a.clientUpdatedAt,
  }
}

export function toSplitRows(splits: readonly TrackSplit[]): RunActivitySplitRowData[] {
  return splits.map((s) => {
    const r = roundedSplit(s)
    return {
      split_index: r.index,
      start_ms: r.startMs,
      end_ms: r.endMs,
      distance_m: r.distanceM,
      elapsed_ms: r.elapsedMs,
      moving_ms: r.movingMs,
      pace_s_per_km: r.paceSPerKm,
      elevation_delta_m: r.elevationDeltaM,
      avg_heart_rate_bpm: r.avgHeartRateBpm,
      avg_cadence_spm: r.avgCadenceSpm,
      is_partial: r.isPartial,
    }
  })
}

export function toStreamRow(stream: EncodedStream): RunActivityStreamRowData {
  return {
    encoding: stream.encoding,
    data: stream.data,
    sample_count: stream.sampleCount,
    byte_size: stream.byteSize,
    sha256: stream.sha256,
  }
}

// Rows read back from the server are untrusted shapes; map defensively.

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function boundsFrom(value: unknown): RouteBounds | null {
  if (!isRecord(value)) return null
  const minLat = num(value.minLat)
  const minLon = num(value.minLon)
  const maxLat = num(value.maxLat)
  const maxLon = num(value.maxLon)
  return minLat === null || minLon === null || maxLat === null || maxLon === null ? null : { minLat, minLon, maxLat, maxLon }
}

function gpsQualityFrom(value: unknown): GpsQualitySummary | null {
  if (!isRecord(value)) return null
  const rejected = isRecord(value.rejected) ? value.rejected : {}
  return {
    acceptedFixes: num(value.acceptedFixes) ?? 0,
    lowQualityFixes: num(value.lowQualityFixes) ?? 0,
    rejected: {
      invalid: num(rejected.invalid) ?? 0, time: num(rejected.time) ?? 0, mock: num(rejected.mock) ?? 0,
      accuracy: num(rejected.accuracy) ?? 0, jump: num(rejected.jump) ?? 0,
    },
    medianAccuracyM: num(value.medianAccuracyM),
    p90AccuracyM: num(value.p90AccuracyM),
    gapCount: num(value.gapCount) ?? 0,
    gapMs: num(value.gapMs) ?? 0,
    speedCoverage: num(value.speedCoverage) ?? 0,
  }
}

const SOURCES: readonly ActivitySource[] = ['phone', 'health_connect', 'file_import']
const PLATFORMS: readonly RecordingPlatform[] = ['android', 'ios', 'web']

export function fromSplitRow(row: Record<string, unknown>): TrackSplit {
  return {
    index: num(row.split_index) ?? 0,
    startMs: num(row.start_ms) ?? 0,
    endMs: num(row.end_ms) ?? 0,
    distanceM: num(row.distance_m) ?? 0,
    elapsedMs: num(row.elapsed_ms) ?? 0,
    movingMs: num(row.moving_ms) ?? 0,
    paceSPerKm: num(row.pace_s_per_km),
    elevationDeltaM: num(row.elevation_delta_m),
    avgHeartRateBpm: num(row.avg_heart_rate_bpm),
    avgCadenceSpm: num(row.avg_cadence_spm),
    isPartial: row.is_partial === true,
  }
}

/** Domain activity from a `run_activities` row and its split rows; null when the row is unusable. */
export function fromActivityRow(row: Record<string, unknown>, splitRows: readonly Record<string, unknown>[]): RunActivity | null {
  const id = str(row.id)
  const startedAt = str(row.started_at)
  const localDate = str(row.local_date)
  const source = SOURCES.find(s => s === row.source)
  const elapsedS = num(row.elapsed_s)
  const movingS = num(row.moving_s)
  const distanceM = num(row.distance_m)
  if (!id || !startedAt || !localDate || !source || elapsedS === null || movingS === null || distanceM === null) return null
  const rpe = num(row.rpe)
  const activityType: ActivityType = row.activity_type === 'walk' ? 'walk' : 'run'
  return {
    id,
    activityType,
    title: str(row.title) || activityTypeLabel(activityType),
    notes: str(row.notes),
    rpe,
    startedAt: new Date(startedAt).toISOString(),
    timezone: str(row.timezone) ?? 'UTC',
    localDate: localDate.slice(0, 10),
    elapsedS,
    movingS,
    movingTimeEstimated: row.moving_time_estimated === true,
    distanceM,
    elevationGainM: num(row.elevation_gain_m),
    elevationLossM: num(row.elevation_loss_m),
    avgHeartRateBpm: num(row.avg_heart_rate_bpm),
    maxHeartRateBpm: num(row.max_heart_rate_bpm),
    avgCadenceSpm: num(row.avg_cadence_spm),
    caloriesKcal: num(row.calories_kcal),
    source,
    sourceUid: str(row.source_uid),
    recordingPlatform: PLATFORMS.find(p => p === row.recording_platform) ?? null,
    hasRoute: row.has_route === true,
    routeBounds: boundsFrom(row.route_bounds),
    gpsQuality: gpsQualityFrom(row.gps_quality),
    engineVersion: num(row.engine_version) ?? 1,
    clientUpdatedAt: new Date(str(row.client_updated_at) ?? startedAt).toISOString(),
    splits: splitRows.map(fromSplitRow).filter(s => s.index > 0).sort((a, b) => a.index - b.index),
  }
}
