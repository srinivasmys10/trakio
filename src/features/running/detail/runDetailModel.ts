import { haversineM } from '../../../lib/running/geo'
import { FEET_PER_METER, getUnits, METERS_PER_MILE } from '../../../lib/units'
import { distanceAtTime, mergeIntervals, overlapMs } from '../../../lib/running/trackProcessing'
import type { ActivitySource, ActivityStreamV1 } from '../../../lib/running/streamCodec'
import type { RecordingPlatform, RunActivity } from '../../../lib/running/activityRecord'
import type { GapInterval, PauseInterval, ProcessedTrack, TrackSplit } from '../../../lib/running/trackTypes'

// ─── Run detail view model (pure) ─────────────────────────────────────────────
// Everything the run detail page shows is derived here from the saved activity
// and (when available) its stream re-processed by the same engine that saved
// it, so the page, exports and snapshots agree (PLAN.md §2.5, milestone M3).
// No React, DOM or network: unit-tested in runDetailModel.test.ts.

// ─── Formatting ───────────────────────────────────────────────────────────────

/** "25:12", "1:02:03". */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}

/** "5:02 /km", or "—" when there is no pace. */
export function formatPacePerKm(secondsPerKm: number | null): string {
  if (secondsPerKm === null || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return '—'
  // Imperial: per mile (the argument is always per km).
  const imperial = getUnits() === 'imperial'
  const s = Math.round(imperial ? secondsPerKm * (METERS_PER_MILE / 1000) : secondsPerKm)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${imperial ? '/mi' : '/km'}`
}

/** "5.01 km" (two decimals; one under 10 m resolution never matters for a run). */
export function formatDistanceKm(metres: number): string {
  if (getUnits() === 'imperial') return `${(Math.max(0, metres) / METERS_PER_MILE).toFixed(2)} mi`
  return `${(Math.max(0, metres) / 1000).toFixed(2)} km`
}

/** Split distance: "1 km" for a full split, "0.48 km" for a partial one. */
export function formatSplitDistance(metres: number, isPartial: boolean): string {
  const safe = Number.isFinite(metres) ? Math.max(0, metres) : 0
  if (getUnits() === 'imperial') return isPartial ? `${(safe / METERS_PER_MILE).toFixed(2)} mi` : `${Math.round(safe / METERS_PER_MILE)} mi`
  return isPartial ? `${(safe / 1000).toFixed(2)} km` : `${Math.round(safe / 1000)} km`
}

export function formatMetres(metres: number): string {
  if (getUnits() === 'imperial') return `${Math.round(metres * FEET_PER_METER)} ft`
  return `${Math.round(metres)} m`
}

export function formatSignedMetres(metres: number): string {
  const unit = getUnits() === 'imperial' ? 'ft' : 'm'
  const r = Math.round(unit === 'ft' ? metres * FEET_PER_METER : metres)
  return r > 0 ? `+${r} ${unit}` : r < 0 ? `−${Math.abs(r)} ${unit}` : `0 ${unit}`
}

/** "Sat 27 Dec 2026 · 6:30 am", in the timezone the run was recorded in. */
export function formatRunDateTime(startedAt: string, timezone: string): string {
  const date = new Date(startedAt)
  if (Number.isNaN(date.getTime())) return ''
  try {
    // Assembled from parts so the order is the same on every runtime and locale build.
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true,
    }).formatToParts(date)
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? ''
    const period = get('dayPeriod').toLowerCase().replace(/\./g, '')
    return `${get('weekday')} ${get('day')} ${get('month')} ${get('year')} · ${get('hour')}:${get('minute')} ${period}`.trim()
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ')
  }
}

export function sourceLabel(source: ActivitySource, platform: RecordingPlatform | null): string {
  if (source === 'health_connect') return 'Imported from Google Health'
  if (source === 'file_import') return 'Imported from a file'
  if (platform === 'web') return 'Recorded in the browser'
  if (platform === 'android') return 'Recorded on Android'
  if (platform === 'ios') return 'Recorded on iPhone'
  return 'Recorded with Trakio'
}

export const RPE_LABELS: Readonly<Record<number, string>> = {
  1: 'Very easy', 2: 'Easy', 3: 'Easy', 4: 'Moderate', 5: 'Moderate',
  6: 'Somewhat hard', 7: 'Hard', 8: 'Very hard', 9: 'Very hard', 10: 'Maximal',
}

/** "7/10 · Hard". */
export function rpeLabel(rpe: number): string {
  return `${rpe}/10 · ${RPE_LABELS[rpe] ?? ''}`.replace(/ · $/, '')
}

// ─── Summary metrics ──────────────────────────────────────────────────────────

export interface MetricItem {
  id: string
  label: string
  value: string
}

/** The run's summary values. Missing values are left out, never shown as zero. */
export function summaryMetrics(a: RunActivity): MetricItem[] {
  const out: MetricItem[] = [
    { id: 'distance', label: 'Distance', value: formatDistanceKm(a.distanceM) },
    { id: 'moving', label: a.movingTimeEstimated ? 'Time' : 'Moving time', value: formatClock(a.movingS) },
  ]
  if (!a.movingTimeEstimated && a.elapsedS - a.movingS >= 5) out.push({ id: 'elapsed', label: 'Elapsed time', value: formatClock(a.elapsedS) })
  const avgPace = a.distanceM > 0 && a.movingS > 0 ? a.movingS / (a.distanceM / 1000) : null
  if (avgPace !== null) out.push({ id: 'pace', label: 'Average pace', value: formatPacePerKm(avgPace) })
  const best = bestFullSplit(a.splits)
  if (best) out.push({ id: 'best', label: getUnits() === 'imperial' ? 'Fastest mile' : 'Fastest km', value: formatPacePerKm(best.paceSPerKm) })
  if (a.elevationGainM !== null) out.push({ id: 'gain', label: 'Elevation gain', value: formatMetres(a.elevationGainM) })
  if (a.elevationLossM !== null) out.push({ id: 'loss', label: 'Elevation loss', value: formatMetres(a.elevationLossM) })
  if (a.avgHeartRateBpm !== null) out.push({ id: 'hr', label: 'Average heart rate', value: `${Math.round(a.avgHeartRateBpm)} bpm` })
  if (a.maxHeartRateBpm !== null) out.push({ id: 'hrmax', label: 'Max heart rate', value: `${Math.round(a.maxHeartRateBpm)} bpm` })
  if (a.avgCadenceSpm !== null) out.push({ id: 'cadence', label: 'Average cadence', value: `${Math.round(a.avgCadenceSpm)} spm` })
  if (a.caloriesKcal !== null) out.push({ id: 'calories', label: 'Calories', value: `${Math.round(a.caloriesKcal)} kcal` })
  return out
}

function bestFullSplit(splits: readonly TrackSplit[]): TrackSplit | null {
  let best: TrackSplit | null = null
  for (const s of splits) {
    if (s.isPartial || s.paceSPerKm === null) continue
    if (!best || (best.paceSPerKm !== null && s.paceSPerKm < best.paceSPerKm)) best = s
  }
  return best
}

/** "GPS: median accuracy ±4 m · 2 gaps (1:05)", or null when the run has no GPS data. */
export function gpsQualityLine(a: RunActivity): string | null {
  const g = a.gpsQuality
  if (!a.hasRoute || !g) return null
  const parts: string[] = []
  if (g.medianAccuracyM !== null) parts.push(`median accuracy ±${Math.round(g.medianAccuracyM)} m`)
  if (g.gapCount > 0) parts.push(`${g.gapCount} ${g.gapCount === 1 ? 'gap' : 'gaps'} (${formatClock(g.gapMs / 1000)})`)
  else parts.push('no signal gaps')
  return `GPS: ${parts.join(' · ')}`
}

// ─── Splits ───────────────────────────────────────────────────────────────────

export interface SplitRow {
  index: number
  label: string
  distance: string
  time: string
  pace: string
  elevation: string | null
  heartRate: string | null
  isPartial: boolean
  /** Bar length 0–100: relative speed, so faster splits are longer. */
  barPct: number
  isFastest: boolean
  isSlowest: boolean
}

export interface SplitTable {
  rows: SplitRow[]
  hasElevation: boolean
  hasHeartRate: boolean
  /** Screen-reader summary of the split chart. */
  summary: string
}

export function splitTable(splits: readonly TrackSplit[]): SplitTable {
  const validPace = (s: TrackSplit) => s.paceSPerKm !== null && Number.isFinite(s.paceSPerKm) && s.paceSPerKm > 0
  const full = splits.filter(s => !s.isPartial && validPace(s))
  let fastest: number | null = null
  let slowest: number | null = null
  for (const s of full) {
    const pace = s.paceSPerKm
    if (pace === null) continue
    if (fastest === null || pace < fastest) fastest = pace
    if (slowest === null || pace > slowest) slowest = pace
  }
  const speeds: number[] = []
  let maxSpeed = 0
  for (const s of splits) {
    const speed = validPace(s) && s.paceSPerKm ? 1 / s.paceSPerKm : 0
    speeds.push(speed)
    if (speed > maxSpeed) maxSpeed = speed
  }
  const rows = splits.map((s, i): SplitRow => ({
    index: s.index,
    label: s.isPartial ? `${s.index} (part)` : String(s.index),
    distance: formatSplitDistance(s.distanceM, s.isPartial),
    time: formatClock(s.movingMs / 1000),
    pace: formatPacePerKm(s.paceSPerKm),
    elevation: s.elevationDeltaM === null ? null : formatSignedMetres(s.elevationDeltaM),
    heartRate: s.avgHeartRateBpm === null ? null : `${Math.round(s.avgHeartRateBpm)}`,
    isPartial: s.isPartial,
    barPct: maxSpeed > 0 ? Math.max(4, Math.round((speeds[i] / maxSpeed) * 100)) : 0,
    isFastest: !s.isPartial && fastest !== null && full.length > 1 && s.paceSPerKm === fastest,
    isSlowest: !s.isPartial && slowest !== null && full.length > 1 && s.paceSPerKm === slowest && slowest !== fastest,
  }))
  const summary = full.length === 0
    ? 'No complete kilometres.'
    : `${full.length} complete ${full.length === 1 ? 'kilometre' : 'kilometres'}; fastest ${formatPacePerKm(fastest)}, slowest ${formatPacePerKm(slowest)}.`
  return {
    rows,
    hasElevation: splits.some(s => s.elevationDeltaM !== null),
    hasHeartRate: splits.some(s => s.avgHeartRateBpm !== null),
    summary,
  }
}

// ─── Route geometry ───────────────────────────────────────────────────────────

export interface RouteProjection {
  /** cos(mean latitude), so longitude distances match latitude distances. */
  kx: number
  minX: number
  minY: number
  scale: number
  offX: number
  offY: number
}

export interface RouteGeometry {
  /** SVG viewBox "0 0 w h". */
  width: number
  height: number
  /** One SVG path per track segment; never joined across GPS gaps. */
  paths: string[]
  start: { x: number; y: number }
  finish: { x: number; y: number }
  /** [lon, lat] lines per segment, for the map. */
  lines: [number, number][][]
  /** Source point indices for each rendered line, so replay follows the same simplified route. */
  lineIndices: number[][]
  /** The same segments projected into the viewBox, for canvas drawing (snapshots). */
  projected: { x: number; y: number }[][]
  /** Coefficients used to project raw coordinates into the same viewBox. */
  projection: RouteProjection
}

interface LatLon {
  lat: number
  lon: number
  segment: number
}

/** Projects a coordinate into a route geometry's SVG viewBox (rounded like its paths). */
export function projectRoutePoint(geometry: Pick<RouteGeometry, 'projection'>, lat: number, lon: number): { x: number; y: number } {
  const p = geometry.projection
  return {
    x: Math.round((p.offX + (lon * p.kx - p.minX) * p.scale) * 10) / 10,
    y: Math.round((p.offY + (-lat - p.minY) * p.scale) * 10) / 10,
  }
}

/** Keeps at most `max` points per line, always including both ends. */
function decimate<T>(points: readonly T[], max: number): T[] {
  const limit = Number.isFinite(max) ? Math.floor(max) : max === Infinity ? points.length : 0
  if (points.length === 0 || limit <= 0) return []
  if (points.length <= limit) return [...points]
  if (limit === 1) return [points[0]]
  const step = (points.length - 1) / (limit - 1)
  const out: T[] = []
  for (let i = 0; i < limit; i++) out.push(points[Math.round(i * step)])
  return out
}

/**
 * Projects the route into a `width`-wide SVG box (height follows the route's
 * shape, clamped), using an equirectangular projection scaled by cos(latitude),
 * which is accurate at running distances.
 */
export function routeGeometry(points: readonly LatLon[], width = 600, padding = 24, maxPointsPerSegment = 800): RouteGeometry | null {
  if (points.length < 2) return null
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length
  const kx = Math.cos((lat0 * Math.PI) / 180)
  const xs = points.map(p => p.lon * kx)
  const ys = points.map(p => -p.lat)
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] < minX) minX = xs[i]
    if (xs[i] > maxX) maxX = xs[i]
    if (ys[i] < minY) minY = ys[i]
    if (ys[i] > maxY) maxY = ys[i]
  }
  const spanX = Math.max(maxX - minX, 1e-9)
  const spanY = Math.max(maxY - minY, 1e-9)
  const inner = width - 2 * padding
  const height = Math.round(Math.min(Math.max((inner * spanY) / spanX, inner * 0.45), inner * 1.25) + 2 * padding)
  const scale = Math.min(inner / spanX, (height - 2 * padding) / spanY)
  const offX = padding + (inner - spanX * scale) / 2
  const offY = padding + (height - 2 * padding - spanY * scale) / 2
  const projection: RouteProjection = { kx, minX, minY, scale, offX, offY }
  const project = (i: number) => projectRoutePoint({ projection }, points[i].lat, points[i].lon)

  const segments: number[][] = []
  for (let i = 0; i < points.length; i++) {
    const last = segments[segments.length - 1]
    if (!last || points[last[0]].segment !== points[i].segment) segments.push([i])
    else last.push(i)
  }
  const paths: string[] = []
  const lines: [number, number][][] = []
  const lineIndices: number[][] = []
  const projected: { x: number; y: number }[][] = []
  for (const seg of segments) {
    const kept = decimate(seg, maxPointsPerSegment)
    if (kept.length >= 2) {
      const pts = kept.map(project)
      paths.push(pts.map((p, j) => `${j === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' '))
      projected.push(pts)
      lines.push(kept.map(idx => [points[idx].lon, points[idx].lat]))
      lineIndices.push([...kept])
    }
  }
  // Anchor start/finish to the drawn route, so dropped one-point edge segments
  // cannot leave the dots (and replay marker) at an undrawn fix.
  const firstKept = lineIndices[0]?.[0] ?? 0
  const lastLine = lineIndices[lineIndices.length - 1]
  const lastKept = lastLine?.[lastLine.length - 1] ?? points.length - 1
  return { width, height, paths, start: project(firstKept), finish: project(lastKept), lines, lineIndices, projected, projection }
}

// ─── Chart series ─────────────────────────────────────────────────────────────

export interface SeriesPoint {
  /** Distance, km. */
  x: number
  y: number
}

export interface ChartSeries {
  id: 'pace' | 'elevation' | 'heartRate'
  label: string
  unit: string
  /** Pace: smaller is faster, so the axis is drawn inverted. */
  invert: boolean
  /** Breaks (pauses, gaps, stops) split the line into parts. */
  parts: SeriesPoint[][]
  min: number
  max: number
  format: (y: number) => string
  summary: string
}

const PACE_WINDOW_MS = 30_000
const MAX_CHART_POINTS = 240

function mean(values: readonly number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length
}

function finish(id: ChartSeries['id'], label: string, unit: string, invert: boolean, parts: SeriesPoint[][], format: (y: number) => string, describe: (min: number, max: number) => string): ChartSeries | null {
  const kept = parts.filter(p => p.length >= 2)
  let count = 0
  let min = Infinity
  let max = -Infinity
  for (const part of kept) {
    for (const p of part) {
      count++
      if (p.y < min) min = p.y
      if (p.y > max) max = p.y
    }
  }
  if (count < 2) return null
  return { id, label, unit, invert, parts: kept, min, max, format, summary: describe(min, max) }
}

/** Averages points into roughly `MAX_CHART_POINTS` distance buckets across the run. */
function bucket(parts: SeriesPoint[][], totalKm: number): SeriesPoint[][] {
  const width = totalKm / MAX_CHART_POINTS
  if (!(width > 0) || !Number.isFinite(width)) {
    return parts.map(part => decimate(part, MAX_CHART_POINTS))
  }
  return parts.map((part) => {
    const out: SeriesPoint[] = []
    let key = -1
    let xs: number[] = []
    let ys: number[] = []
    const flush = () => { if (xs.length) out.push({ x: mean(xs), y: mean(ys) }) }
    for (const p of part) {
      const k = Math.floor(p.x / width)
      if (k !== key) { flush(); key = k; xs = []; ys = [] }
      xs.push(p.x); ys.push(p.y)
    }
    flush()
    return out.length > MAX_CHART_POINTS ? decimate(out, MAX_CHART_POINTS) : out
  })
}

function smooth(values: readonly number[], window: number): number[] {
  return values.map((_, i) => mean(values.slice(Math.max(0, i - window + 1), i + 1)))
}

/**
 * Pace, elevation and heart rate along the route, from the stream re-processed
 * by the track engine. Each series is broken at pauses, GPS gaps and stops so
 * no line is drawn across time the runner was not running.
 */
export function chartSeries(processed: ProcessedTrack, stream: ActivityStreamV1): ChartSeries[] {
  const pts = processed.points
  if (pts.length < 2) return []
  const totalKm = processed.summary.distanceM / 1000
  const excluded = mergeIntervals([...processed.pauses, ...processed.gaps])
  const inBreak = (tMs: number) => excluded.some(i => tMs > i.startMs && tMs < i.endMs)
  const marks = pts.map(p => ({ tMs: p.tMs, distanceM: p.distanceM }))
  const out: ChartSeries[] = []

  // Pace over a trailing 30 s window of moving time: GPS (Doppler) speed when the
  // phone reported it, otherwise the path length of the smoothed track. (Counted
  // distance advances in jitter-filtered steps, which is right for totals but
  // makes a short-window pace jumpy.)
  const paceParts: SeriesPoint[][] = [[]]
  const withSpeed = pts.filter(p => p.speedMps !== undefined).length >= pts.length * 0.8
  let j = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const lastPart = paceParts[paceParts.length - 1]
    if (inBreak(p.tMs) || (i > 0 && pts[i - 1].segment !== p.segment)) {
      if (lastPart.length) paceParts.push([])
      continue
    }
    while (j < i && (p.tMs - pts[j].tMs > PACE_WINDOW_MS || pts[j].segment !== p.segment)) j++
    const movingMs = p.tMs - pts[j].tMs - overlapMs(excluded, pts[j].tMs, p.tMs)
    if (movingMs < 10_000) continue
    let speed: number
    if (withSpeed) {
      const window = pts.slice(j, i + 1).filter(q => q.speedMps !== undefined && !inBreak(q.tMs))
      speed = mean(window.map(q => q.speedMps ?? 0))
    } else {
      let path = 0
      for (let k = j + 1; k <= i; k++) {
        if (!inBreak(pts[k].tMs)) path += haversineM(pts[k - 1].smoothLat, pts[k - 1].smoothLon, pts[k].smoothLat, pts[k].smoothLon)
      }
      speed = path / (movingMs / 1000)
    }
    if (!(speed > 1000 / 1200)) { // slower than 20:00/km: stopped, not running
      if (lastPart.length) paceParts.push([])
      continue
    }
    lastPart.push({ x: p.distanceM / 1000, y: 1000 / speed })
  }
  const pace = finish('pace', 'Pace', 'min/km', true, bucket(paceParts, totalKm), y => formatPacePerKm(y).replace(' /km', ''),
    (min, max) => `Pace along the run, between ${formatPacePerKm(min)} and ${formatPacePerKm(max)}.`)
  if (pace) out.push(pace)

  // Elevation: barometer when the summary used it, else GPS altitude; smoothed.
  const useBaro = processed.summary.elevationSource === 'baro' && stream.channels.baro !== undefined
  let elevPoints: SeriesPoint[] = []
  if (useBaro && stream.channels.baro) {
    const baro = stream.channels.baro
    const base = pts.find(p => p.altMslM !== undefined)?.altMslM ?? 0
    const vals = smooth(baro.values, 5)
    elevPoints = baro.t_ms.map((t, i) => ({ x: distanceAtTime(marks, t) / 1000, y: base + vals[i] }))
  } else {
    const withAlt = pts.filter(p => p.altMslM !== undefined || p.altEllipsoidM !== undefined)
    const vals = smooth(withAlt.map(p => p.altMslM ?? p.altEllipsoidM ?? 0), 10)
    elevPoints = withAlt.map((p, i) => ({ x: p.distanceM / 1000, y: vals[i] }))
  }
  const elevation = finish('elevation', 'Elevation', 'm', false, bucket([elevPoints], totalKm), y => `${Math.round(y)} m`,
    (min, max) => `Elevation from ${Math.round(min)} m to ${Math.round(max)} m.`)
  if (elevation && elevation.max - elevation.min >= 1) out.push(elevation)

  // Heart rate, placed on the route by time.
  const hr = stream.channels.heart_rate
  if (hr && hr.values.length >= 2) {
    const parts: SeriesPoint[][] = [[]]
    for (let i = 0; i < hr.t_ms.length; i++) {
      const t = hr.t_ms[i]
      if (inBreak(t) || t < pts[0].tMs || t > pts[pts.length - 1].tMs) {
        if (parts[parts.length - 1].length) parts.push([])
        continue
      }
      parts[parts.length - 1].push({ x: distanceAtTime(marks, t) / 1000, y: hr.values[i] })
    }
    const series = finish('heartRate', 'Heart rate', 'bpm', false, bucket(parts, totalKm), y => `${Math.round(y)} bpm`,
      (min, max) => `Heart rate between ${Math.round(min)} and ${Math.round(max)} bpm.`)
    if (series) out.push(series)
  }
  return out
}

export interface ChartGeometry {
  paths: string[]
  /** The same parts as points in the 100×100 box (canvas drawing). */
  lines: { x: number; y: number }[][]
  /** Y-axis labels, top to bottom. */
  yLabels: string[]
  /** X-axis labels (km), left to right. */
  xLabels: string[]
}

/** SVG paths in a 100×100 box (drawn with preserveAspectRatio="none"), plus axis labels. */
export function chartGeometry(series: ChartSeries, totalKm: number): ChartGeometry {
  const pad = (series.max - series.min) * 0.08 || 1
  const lo = series.min - pad
  const hi = series.max + pad
  let xMax = Math.max(Number.isFinite(totalKm) ? totalKm : 0, 0.001)
  for (const part of series.parts) {
    for (const p of part) if (p.x > xMax) xMax = p.x
  }
  const y = (v: number) => {
    const t = (v - lo) / (hi - lo)
    return Math.round((series.invert ? t : 1 - t) * 1000) / 10
  }
  const x = (v: number) => Math.round((v / xMax) * 1000) / 10
  const lines = series.parts.map(part => part.map(p => ({ x: x(p.x), y: y(p.y) })))
  const paths = lines.map(line => line.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' '))
  const top = series.invert ? lo : hi
  const bottom = series.invert ? hi : lo
  const step = xMax <= 3 ? 0.5 : xMax <= 10 ? 1 : xMax <= 25 ? 5 : 10
  const xLabels: string[] = []
  for (let k = 0; k <= xMax + 1e-9; k += step) xLabels.push(`${Math.round(k * 10) / 10}`)
  return { paths, lines, yLabels: [series.format(top), series.format((top + bottom) / 2), series.format(bottom)], xLabels }
}

/** A few evenly spaced rows of a series, for the accessible data table. */
export function seriesSample(series: ChartSeries, rows = 12): { km: string; value: string }[] {
  const flat = series.parts.flat()
  return decimate(flat, Math.min(rows, flat.length)).map(p => ({ km: p.x.toFixed(1), value: series.format(p.y) }))
}

// ─── Breaks shown on the route / summary ──────────────────────────────────────

export function pauseSummary(pauses: readonly PauseInterval[], gaps: readonly GapInterval[]): string | null {
  const paused = pauses.reduce((s, p) => s + (p.endMs - p.startMs), 0)
  const hidden = gaps.filter(g => g.reason === 'hidden_tab').reduce((s, g) => s + (g.endMs - g.startMs), 0)
  const parts: string[] = []
  if (paused >= 5000) parts.push(`paused ${formatClock(paused / 1000)}`)
  if (hidden >= 5000) parts.push(`screen off ${formatClock(hidden / 1000)} (not recorded)`)
  return parts.length ? parts.join(' · ') : null
}
