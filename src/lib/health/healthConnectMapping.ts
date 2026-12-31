import type { RunActivity } from '../running/activityRecord'
import type { StrengthSession } from '../../types'
import { finishImport, type ImportedRun } from '../running/files/importTypes'
import { isValidLatLon } from '../running/geo'
import type { ActivityStreamV1 } from '../running/streamCodec'

// ─── Health Connect ⇄ Trakio mapping (pure; PLAN §3.8, M9/M10) ──────────────
// The Kotlin plugin (TrakioHealthConnectPlugin.kt) only converts these plain
// JSON shapes to and from Health Connect records; every decision lives here,
// where it is unit-tested.

export const HC_CLIENT_ID_PREFIX = 'trakio:'
/** Series records are split so no record exceeds these (Health Connect rejects very large records). */
export const MAX_SAMPLES_PER_RECORD = 1000
export const MAX_SERIES_SPAN_MS = 60 * 60_000

// ─── Write: Trakio run → Health Connect records ──────────────────────────────

export interface HcInterval { startMs: number; endMs: number }
export interface HcRoutePoint { tMs: number; lat: number; lon: number; hAccM?: number; vAccM?: number; altM?: number }
export interface HcSeries<T> extends HcInterval { clientRecordId: string; samples: T[] }

export interface HealthWritePayload {
  activityId: string
  /** Monotonic per edit (client_updated_at), so a re-send replaces the earlier version. */
  version: number
  /** Minutes east of UTC at the start, in the run's own timezone. */
  zoneOffsetMin: number
  session: HcInterval & {
    clientRecordId: string
    title: string
    notes: string | null
    laps: (HcInterval & { lengthM: number })[]
    /** Pauses as PAUSE segments. */
    pauses: HcInterval[]
    /** Null without a route. Sent on every write: updating a session without it would delete the stored route. */
    route: HcRoutePoint[] | null
  }
  distances: (HcInterval & { clientRecordId: string; meters: number })[]
  speeds: HcSeries<{ tMs: number; mps: number }>[]
  heartRates: HcSeries<{ tMs: number; bpm: number }>[]
  elevationGained: (HcInterval & { clientRecordId: string; meters: number }) | null
}

export type HealthWritePlan =
  | { ok: true; payload: HealthWritePayload; clientRecordIds: string[] }
  | { ok: false; reason: 'not_recorded' | 'no_time' | 'stream_needed' }

/** Minutes east of UTC for an instant in an IANA zone (0 when the zone is unknown). */
export function zoneOffsetMinutes(epochMs: number, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(new Date(epochMs))
    const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0)
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'))
    return Math.round((asUtc - Math.floor(epochMs / 1000) * 1000) / 60_000)
  } catch {
    return 0
  }
}

export const clientId = (activityId: string, kind: string, index?: number) =>
  `${HC_CLIENT_ID_PREFIX}${activityId}:${kind}${index === undefined ? '' : `:${index}`}`

function chunk<T extends { tMs: number }>(samples: T[], activityId: string, kind: string, endMs: number): HcSeries<T>[] {
  const out: HcSeries<T>[] = []
  let current: T[] = []
  const flush = () => {
    if (!current.length) return
    const i = out.length
    const first = current[0].tMs
    const last = current[current.length - 1].tMs
    // A series record must span positive time. Normally give it a second after its last
    // sample, but keep a single sample at the session boundary by starting 1 ms earlier
    // rather than dropping it.
    const recordEnd = Math.min(endMs, last + 1000)
    const recordStart = recordEnd > first ? first : recordEnd - 1
    out.push({
      clientRecordId: clientId(activityId, kind, i),
      startMs: recordStart,
      endMs: recordEnd,
      samples: current,
    })
    current = []
  }
  for (const s of samples) {
    if (current.length && (current.length >= MAX_SAMPLES_PER_RECORD || s.tMs - current[0].tMs >= MAX_SERIES_SPAN_MS)) flush()
    current.push(s)
  }
  flush()
  return out.filter(r => r.endMs > r.startMs)
}

/**
 * What Trakio writes for one run. Only runs recorded with Trakio are sent
 * (imports never go back). A run with a route or sensors needs its stream:
 * without it we'd write a session that deletes the route Health Connect has.
 */
export function buildHealthWrite(activity: RunActivity, stream: ActivityStreamV1 | null): HealthWritePlan {
  if (activity.source !== 'phone') return { ok: false, reason: 'not_recorded' }
  const start = Date.parse(activity.startedAt)
  if (!Number.isFinite(start) || activity.elapsedS < 1) return { ok: false, reason: 'no_time' }
  const needsStream = activity.hasRoute || activity.avgHeartRateBpm !== null
  if (needsStream && !stream) return { ok: false, reason: 'stream_needed' }
  const end = start + Math.max(activity.elapsedS * 1000, stream?.meta.endMs ?? 0)
  const at = (t: number) => start + t
  const inside = (t: number) => t >= start && t <= end
  const id = activity.id

  const gps = stream?.channels.gps
  let route: HcRoutePoint[] | null = null
  if (gps && gps.t_ms.length >= 2) {
    route = []
    let last = -Infinity
    for (let i = 0; i < gps.t_ms.length; i++) {
      const tMs = at(gps.t_ms[i])
      if (!inside(tMs) || tMs <= last || !isValidLatLon(gps.lat[i], gps.lon[i])) continue
      last = tMs
      const p: HcRoutePoint = { tMs, lat: gps.lat[i], lon: gps.lon[i] }
      if (Number.isFinite(gps.h_acc_m[i]) && gps.h_acc_m[i] > 0) p.hAccM = gps.h_acc_m[i]
      const alt = gps.alt_msl_m?.[i] ?? gps.alt_ellipsoid_m?.[i]
      if (typeof alt === 'number' && Number.isFinite(alt)) p.altM = alt
      route.push(p)
    }
    if (route.length < 2) route = null
  }

  const laps = activity.splits
    .filter(s => s.endMs > s.startMs && s.distanceM > 0)
    .map(s => ({ startMs: at(s.startMs), endMs: Math.min(end, at(s.endMs)), lengthM: Math.round(s.distanceM * 10) / 10 }))
    .filter(l => l.endMs > l.startMs)
  // Distance: one record per lap (they add up to the run's distance), or one for the whole run.
  const distances = laps.length > 0 && Math.abs(laps.reduce((a, l) => a + l.lengthM, 0) - activity.distanceM) < 5
    ? laps.map((l, i) => ({ clientRecordId: clientId(id, 'distance', i), startMs: l.startMs, endMs: l.endMs, meters: l.lengthM }))
    : activity.distanceM > 0 ? [{ clientRecordId: clientId(id, 'distance', 0), startMs: start, endMs: end, meters: activity.distanceM }] : []

  const pauses = (stream?.pauses ?? [])
    .map(p => ({ startMs: at(p.startMs), endMs: Math.min(end, at(p.endMs)) }))
    .filter(p => p.endMs - p.startMs >= 1000 && p.startMs >= start)

  const speedSamples = gps?.speed_mps
    ? gps.t_ms.map((t, i) => ({ tMs: at(t), mps: gps.speed_mps?.[i] ?? null }))
      .filter((s): s is { tMs: number; mps: number } => typeof s.mps === 'number' && s.mps >= 0 && s.mps < 100 && inside(s.tMs))
    : []
  const hr = stream?.channels.heart_rate
  const hrSamples = hr
    ? hr.t_ms.map((t, i) => ({ tMs: at(t), bpm: Math.round(hr.values[i]) })).filter(s => s.bpm >= 1 && s.bpm <= 300 && inside(s.tMs))
    : []

  const notesParts = [activity.notes?.trim(), activity.rpe !== null ? `Effort ${activity.rpe}/10` : null].filter(Boolean)
  const payload: HealthWritePayload = {
    activityId: id,
    version: Math.max(1, Date.parse(activity.clientUpdatedAt) || 1),
    zoneOffsetMin: zoneOffsetMinutes(start, activity.timezone),
    session: {
      clientRecordId: clientId(id, 'session'),
      startMs: start, endMs: end,
      title: activity.title,
      notes: notesParts.length ? notesParts.join('\n\n') : null,
      laps, pauses, route,
    },
    distances,
    speeds: chunk(speedSamples, id, 'speed', end),
    heartRates: chunk(hrSamples, id, 'hr', end),
    elevationGained: activity.elevationGainM !== null && activity.elevationGainM > 0
      ? { clientRecordId: clientId(id, 'elevation'), startMs: start, endMs: end, meters: activity.elevationGainM }
      : null,
  }
  const clientRecordIds = [
    payload.session.clientRecordId,
    ...payload.distances.map(d => d.clientRecordId),
    ...payload.speeds.map(d => d.clientRecordId),
    ...payload.heartRates.map(d => d.clientRecordId),
    ...(payload.elevationGained ? [payload.elevationGained.clientRecordId] : []),
  ]
  return { ok: true, payload, clientRecordIds }
}

// ─── Read: Health Connect session → imported run ──────────────────────────────

export interface HcSessionRaw {
  /** Health Connect record id (stable): becomes `source_uid = hc:<id>`. */
  id: string
  clientRecordId?: string | null
  /** Package of the app that wrote it. */
  dataOrigin: string
  startMs: number
  endMs: number
  exerciseType: 'running' | 'running_treadmill'
  title?: string | null
  notes?: string | null
  route: { status: 'data' | 'consent_required' | 'none'; points?: HcRoutePoint[] }
  segments?: (HcInterval & { type: 'pause' | 'rest' | 'other' })[]
  laps?: (HcInterval & { lengthM?: number | null })[]
  distance?: (HcInterval & { meters: number })[]
  speed?: { tMs: number; mps: number }[]
  heartRate?: { tMs: number; bpm: number }[]
  /** Steps per minute. */
  cadence?: { tMs: number; spm: number }[]
  elevationGainM?: number | null
  caloriesKcal?: number | null
}

export const TRAKIO_PACKAGE = 'com.trakio.app'

/** Ours (written by Trakio on this or another install): never imported, so runs don't loop. */
export function isOwnSession(s: Pick<HcSessionRaw, 'dataOrigin' | 'clientRecordId'>, ownPackage = TRAKIO_PACKAGE): boolean {
  return s.dataOrigin === ownPackage || (s.clientRecordId ?? '').startsWith(HC_CLIENT_ID_PREFIX)
}

/** Cumulative device distance at `t`, from interval records (each spread evenly over its interval). */
function cumulativeDistance(records: readonly (HcInterval & { meters: number })[]): (t: number) => number {
  const sorted = [...records].filter(r => r.endMs > r.startMs && r.meters >= 0).sort((a, b) => a.startMs - b.startMs)
  return (t) => {
    let d = 0
    for (const r of sorted) {
      if (t >= r.endMs) d += r.meters
      else if (t > r.startMs) d += (r.meters * (t - r.startMs)) / (r.endMs - r.startMs)
    }
    return d
  }
}

export function hcSessionToImportedRun(s: HcSessionRaw): ImportedRun {
  const distance = s.distance ?? []
  const durations = distance.map(d => d.endMs - d.startMs).sort((a, b) => a - b)
  // Fine-grained distance records (watches write them every few seconds to minutes) give the
  // watch's own distance along the route; one record for the whole run would only be a guess.
  const fine = distance.length >= 3 && (durations[Math.floor(durations.length / 2)] ?? Infinity) <= 5 * 60_000
  const cumulative = fine ? cumulativeDistance(distance) : null
  const points = s.route.status === 'data' ? s.route.points ?? [] : []
  const positions = points
    .filter(p => isValidLatLon(p.lat, p.lon) && p.tMs >= s.startMs && p.tMs <= s.endMs)
    .map((p) => {
      const pos: Parameters<typeof finishImport>[0]['positions'][number] = { wallMs: p.tMs, lat: p.lat, lon: p.lon }
      if (typeof p.hAccM === 'number' && p.hAccM > 0) pos.accM = p.hAccM
      if (typeof p.altM === 'number' && Number.isFinite(p.altM)) pos.altMslM = p.altM
      if (cumulative) pos.deviceDistanceM = cumulative(p.tMs)
      return pos
    })
  // Speed samples help auto-pause when the route is sparse.
  if (s.speed?.length && positions.length) {
    const speeds = [...s.speed].sort((a, b) => a.tMs - b.tMs)
    let k = 0
    for (const p of positions) {
      while (k + 1 < speeds.length && Math.abs(speeds[k + 1].tMs - p.wallMs) <= Math.abs(speeds[k].tMs - p.wallMs)) k++
      if (Math.abs(speeds[k].tMs - p.wallMs) <= 5000) p.speedMps = speeds[k].mps
    }
  }
  const pauses = (s.segments ?? []).filter(g => g.type === 'pause' || g.type === 'rest').map(g => ({ startWall: g.startMs, endWall: g.endMs }))
  const pausedMs = pauses.reduce((a, p) => a + Math.max(0, p.endWall - p.startWall), 0)
  const total = distance.reduce((a, d) => a + d.meters, 0)
  const notes: string[] = []
  if (s.route.status === 'consent_required') notes.push('Health Connect didn’t share this run’s route. Allow route access in Health Connect to include routes.')
  return finishImport({
    format: 'health_connect',
    positions,
    heartRate: (s.heartRate ?? []).filter(h => h.bpm > 0 && h.bpm < 255).map(h => ({ wallMs: h.tMs, value: h.bpm })),
    cadence: (s.cadence ?? []).filter(c => c.spm > 0 && c.spm < 300).map(c => ({ wallMs: c.tMs, value: c.spm })),
    pauses,
    startWall: s.startMs,
    endWall: s.endMs,
    totalDistanceM: total > 0 ? total : null,
    timerS: pauses.length ? Math.max(0, (s.endMs - s.startMs - pausedMs) / 1000) : null,
    caloriesKcal: s.caloriesKcal && s.caloriesKcal > 0 ? s.caloriesKcal : null,
    title: s.title?.trim() || null,
    notes: s.notes?.trim() || null,
    note: notes.length ? notes.join(' ') : null,
  })
}

export const hcSourceUid = (id: string) => `hc:${id}`

// ─── Write: Trakio strength session → Health Connect exercise session ────────
// Health Connect's ExerciseSessionRecord has a dedicated strength-training
// exercise type; set-level detail stays in Trakio (Health Connect only stores
// session-level records here). Completed sessions only, stable client record ID
// `trakio:<sessionId>:strength`, and a clientUpdatedAt-based version so edits
// replace the earlier copy and deletes can target exactly what we wrote.

export const STRENGTH_HEALTH_EXERCISE_TYPE = 'strength_training' as const

export interface StrengthHealthWritePayload {
  sessionId: string
  /** Monotonic per edit (client_updated_at), so a re-send replaces the earlier version. */
  version: number
  /** Minutes east of UTC at the session start, in the session's own timezone. */
  zoneOffsetMin: number
  session: HcInterval & {
    clientRecordId: string
    title: string
    notes: string | null
    exerciseType: typeof STRENGTH_HEALTH_EXERCISE_TYPE
  }
}

export type StrengthHealthWritePlan =
  | { ok: true; payload: StrengthHealthWritePayload; clientRecordIds: string[] }
  | { ok: false; reason: 'not_completed' | 'no_time' | 'empty' }

/** Stable client record id for the write; deleteRun recognises the `strength` kind. */
export function strengthHealthClientId(sessionId: string): string {
  return `${HC_CLIENT_ID_PREFIX}${sessionId}:strength`
}

/**
 * What Trakio writes for one strength session. Only finished sessions with a
 * positive duration and at least one logged set are sent; in-progress or empty
 * drafts are skipped and never appear in Health Connect.
 */
export function buildStrengthHealthWrite(session: StrengthSession): StrengthHealthWritePlan {
  const start = Date.parse(session.startedAt)
  const end = Date.parse(session.endedAt)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { ok: false, reason: 'not_completed' }
  if (end <= start || !(session.durationSec > 0)) return { ok: false, reason: 'no_time' }
  const hasSet = session.exercises.some(exercise => exercise.sets.length > 0)
  if (!hasSet) return { ok: false, reason: 'empty' }
  const id = session.id
  const notes = session.notes?.trim() ? session.notes.trim() : null
  const title = session.name.trim().slice(0, 120) || 'Strength workout'
  const payload: StrengthHealthWritePayload = {
    sessionId: id,
    version: Math.max(1, Date.parse(session.clientUpdatedAt) || 1),
    zoneOffsetMin: zoneOffsetMinutes(start, session.timezone),
    session: {
      clientRecordId: strengthHealthClientId(id),
      startMs: start,
      endMs: end,
      title,
      notes,
      exerciseType: STRENGTH_HEALTH_EXERCISE_TYPE,
    },
  }
  return { ok: true, payload, clientRecordIds: [payload.session.clientRecordId] }
}
