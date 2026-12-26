import type { RunActivity } from '../../../lib/running/activityRecord'
import type { ActivityStreamV1 } from '../../../lib/running/streamCodec'
import type { ProcessedTrack } from '../../../lib/running/trackTypes'
import {
  chartSeries, formatDistanceKm, formatPacePerKm, formatRunDateTime, pauseSummary, routeGeometry, rpeLabel, sourceLabel,
  splitTable, summaryMetrics, type ChartSeries, type MetricItem, type RouteGeometry, type SplitTable,
} from '../detail/runDetailModel'

// ─── Run snapshot: everything the image shows (pure; PLAN §3.11, M8) ─────────
// Built from the saved activity and its re-processed stream, with the same
// formatters as the detail page, so the image never disagrees with the app.
// Missing values are left out, never drawn as zero.

/** Logical width of the image; the renderer scales by the device pixel ratio. */
export const SNAPSHOT_WIDTH = 1080
export const SNAPSHOT_PADDING = 48
/** Map block: full inner width, this aspect (height ÷ width). */
export const MAP_ASPECT = 0.62

export interface SnapshotBar {
  label: string
  /** 0–100, relative speed (faster = taller). */
  pct: number
  pace: string
  isFastest: boolean
  isSlowest: boolean
  isPartial: boolean
}

export interface SnapshotModel {
  activityId: string
  title: string
  dateLine: string
  sourceLine: string
  metrics: MetricItem[]
  /** Route projected for the map block, or null (no route, or the user left it out). */
  route: RouteGeometry | null
  splits: SplitTable
  bars: SnapshotBar[]
  /** Average pace label for the bar chart's reference line, e.g. "5:59 /km". */
  averagePace: string | null
  /** 0–100 on the bars' scale, or null. */
  averagePct: number | null
  /** Elevation and heart rate over distance (pace is already shown by the bars when there are splits). */
  charts: ChartSeries[]
  totalKm: number
  rpe: string | null
  notes: string | null
  /** Pauses / gaps sentence from the detail page, when relevant. */
  breaks: string | null
  footer: string
}

export interface SnapshotInput {
  activity: RunActivity
  processed: ProcessedTrack | null
  stream: ActivityStreamV1 | null
  /** The user's "Include map and route" choice. Off removes the route entirely (privacy). */
  includeRoute: boolean
  /** Mile splits when the user shows miles (M13); defaults to the saved km splits. */
  splits?: RunActivity['splits']
}

export function buildSnapshotModel({ activity: original, processed, stream, includeRoute, splits: displaySplits }: SnapshotInput): SnapshotModel {
  const a = displaySplits ? { ...original, splits: displaySplits } : original
  const inner = SNAPSHOT_WIDTH - 2 * SNAPSHOT_PADDING
  const route = includeRoute && processed && processed.points.length >= 2
    ? routeGeometry(processed.points, inner, 40, 1200)
    : null
  const splits = splitTable(a.splits)
  const bars: SnapshotBar[] = splits.rows.map(r => ({
    label: String(r.index),
    pct: r.barPct,
    pace: r.pace,
    isFastest: r.isFastest,
    isSlowest: r.isSlowest,
    isPartial: r.isPartial,
  }))
  const avgPaceS = a.distanceM > 0 && a.movingS > 0 ? a.movingS / (a.distanceM / 1000) : null
  const maxSpeed = Math.max(0, ...a.splits.map(s => (s.paceSPerKm ? 1 / s.paceSPerKm : 0)))
  const averagePct = avgPaceS !== null && maxSpeed > 0 && bars.length > 1 ? Math.min(100, Math.round(((1 / avgPaceS) / maxSpeed) * 100)) : null
  const series = processed && stream ? chartSeries(processed, stream) : []
  const charts = series.filter(s => s.id !== 'pace' || a.splits.filter(x => !x.isPartial).length < 2)
  return {
    activityId: a.id,
    title: a.title,
    dateLine: formatRunDateTime(a.startedAt, a.timezone),
    sourceLine: sourceLabel(a.source, a.recordingPlatform),
    metrics: summaryMetrics(a),
    route,
    splits,
    bars,
    averagePace: avgPaceS === null ? null : formatPacePerKm(avgPaceS),
    averagePct,
    charts,
    totalKm: a.distanceM / 1000,
    rpe: a.rpe === null ? null : rpeLabel(a.rpe),
    notes: a.notes?.trim() ? a.notes.trim() : null,
    breaks: processed ? pauseSummary(processed.pauses, processed.gaps) : null,
    footer: 'Made with Trakio',
  }
}

/**
 * Plain-text version of the image: the share text, and the preview's
 * alternative text for screen readers.
 */
export function snapshotText(model: SnapshotModel): string {
  const lines = [`${model.title} — ${model.dateLine}`]
  lines.push(model.metrics.map(m => `${m.label} ${m.value}`).join(' · '))
  const full = model.splits.rows.filter(r => !r.isPartial)
  if (full.length > 0) {
    const shown = model.splits.rows.slice(0, 50).map(r => `${r.label} ${r.pace}`).join(', ')
    lines.push(`Splits: ${shown}${model.splits.rows.length > 50 ? ', …' : ''}`)
  }
  if (model.rpe) lines.push(`Effort ${model.rpe}`)
  if (model.notes) lines.push(model.notes)
  lines.push(model.footer)
  return lines.join('\n')
}

/** A short label for the preview image. */
export function snapshotAlt(model: SnapshotModel): string {
  const parts = [`Run summary image: ${model.title}, ${model.dateLine}`, `${formatDistanceKm(model.totalKm * 1000)}`]
  const time = model.metrics.find(m => m.id === 'moving')
  if (time) parts.push(time.value)
  if (model.averagePace) parts.push(`average ${model.averagePace}`)
  if (model.route) parts.push('with route')
  parts.push(`${model.splits.rows.length} split${model.splits.rows.length === 1 ? '' : 's'}`)
  return parts.join(', ')
}
