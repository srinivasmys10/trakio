import type { RunActivity } from '../activityRecord'
import { streamToRawTrace, type ActivityStreamV1, type ValueChannel } from '../streamCodec'
import { processTrack } from '../trackProcessing'
import type { TrackSplit } from '../trackTypes'
import { esc, num } from './xml'

// ─── TCX and GPX export (pure; PLAN.md §3.10) ────────────────────────────────
// Built from the saved activity and its stored stream, re-processed by the
// same engine, so the file's route, laps and distances match the detail page.
// TCX is the complete format (laps = Trakio's km splits, heart rate, cadence,
// calories); GPX carries the route with time, elevation, heart rate and
// cadence. GPX needs a route; TCX works for time-only runs too.
// Running cadence is written per foot (Garmin's convention: steps ÷ 2).

export type ExportFormat = 'tcx' | 'gpx'

export interface ExportPoint {
  tMs: number
  wallMs: number
  lat: number
  lon: number
  altM: number | null
  distanceM: number
  segment: number
  speedMps: number | null
  hr: number | null
  cadenceSpm: number | null
}

/** Heart rate / cadence samples of a run without a route (treadmill), for TCX. */
export interface ExportSample {
  tMs: number
  wallMs: number
  hr: number | null
  cadenceSpm: number | null
}

export interface ExportData {
  activity: RunActivity
  startMs: number
  points: ExportPoint[]
  /** Only when there are no points. */
  samples: ExportSample[]
  laps: TrackSplit[]
}

export interface ExportFile {
  fileName: string
  mime: string
  text: string
}

export class ExportError extends Error {
  name = 'ExportError'
}

const SAMPLE_MATCH_MS = 5000

/** The sample nearest `tMs` (within 5 s), walking a cursor forward through time-ordered samples. */
function sampler(channel: ValueChannel | undefined): (tMs: number) => number | null {
  if (!channel || channel.t_ms.length === 0) return () => null
  let k = 0
  return (tMs) => {
    const t = channel.t_ms
    while (k + 1 < t.length && Math.abs(t[k + 1] - tMs) <= Math.abs(t[k] - tMs)) k++
    return Math.abs(t[k] - tMs) <= SAMPLE_MATCH_MS ? channel.values[k] : null
  }
}

/** Everything the formatters need. `stream` may be null for a run without a route or sensors. */
export function buildExportData(activity: RunActivity, stream: ActivityStreamV1 | null): ExportData {
  const startMs = Date.parse(activity.startedAt)
  if (!Number.isFinite(startMs)) throw new ExportError('This run has an invalid start time.')
  const points: ExportPoint[] = []
  if (stream?.channels.gps) {
    const processed = processTrack(streamToRawTrace(stream))
    const hr = sampler(stream.channels.heart_rate)
    const cad = sampler(stream.channels.cadence)
    for (const p of processed.points) {
      points.push({
        tMs: p.tMs,
        wallMs: startMs + p.tMs,
        lat: p.lat,
        lon: p.lon,
        altM: p.altMslM ?? p.altEllipsoidM ?? null,
        distanceM: p.distanceM,
        segment: p.segment,
        speedMps: p.speedMps ?? null,
        hr: hr(p.tMs),
        cadenceSpm: cad(p.tMs),
      })
    }
  }
  const samples: ExportSample[] = []
  if (points.length === 0 && stream) {
    const hrChannel = stream.channels.heart_rate
    const cadChannel = stream.channels.cadence
    const times = [...new Set([...(hrChannel?.t_ms ?? []), ...(cadChannel?.t_ms ?? [])])].sort((a, b) => a - b)
    const hr = sampler(hrChannel)
    const cad = sampler(cadChannel)
    for (const t of times) samples.push({ tMs: t, wallMs: startMs + t, hr: hr(t), cadenceSpm: cad(t) })
  }
  const laps = activity.splits.length > 0
    ? activity.splits
    : [{
      index: 1, startMs: 0, endMs: activity.elapsedS * 1000, distanceM: activity.distanceM, elapsedMs: activity.elapsedS * 1000,
      movingMs: activity.movingS * 1000, paceSPerKm: null, elevationDeltaM: null, avgHeartRateBpm: activity.avgHeartRateBpm,
      avgCadenceSpm: activity.avgCadenceSpm, isPartial: true,
    }]
  return { activity, startMs, points, samples, laps }
}

const iso = (ms: number) => new Date(Math.round(ms)).toISOString()
const perFoot = (spm: number | null) => (spm === null ? null : Math.round(spm / 2))

function el(name: string, value: string | null, indent: string): string {
  return value === null ? '' : `${indent}<${name}>${value}</${name}>\n`
}

// ─── TCX ──────────────────────────────────────────────────────────────────────

export function toTcx(data: ExportData): string {
  const { activity: a, startMs, points, laps } = data
  const totalDistance = laps.reduce((s, l) => s + l.distanceM, 0)
  const out: string[] = []
  out.push('<?xml version="1.0" encoding="UTF-8"?>\n')
  out.push('<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"'
    + ' xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2"'
    + ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"'
    + ' xsi:schemaLocation="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2 http://www.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd">\n')
  out.push('  <Activities>\n    <Activity Sport="Running">\n')
  out.push(`      <Id>${iso(startMs)}</Id>\n`)
  let p = 0
  laps.forEach((lap, li) => {
    const last = li === laps.length - 1
    // Calories is required by the TCX schema; 0 when the run has none.
    const calories = a.caloriesKcal !== null && totalDistance > 0 ? Math.round((a.caloriesKcal * lap.distanceM) / totalDistance) : 0
    out.push(`      <Lap StartTime="${iso(startMs + lap.startMs)}">\n`)
    out.push(el('TotalTimeSeconds', num(lap.movingMs / 1000, 1), '        '))
    out.push(el('DistanceMeters', num(lap.distanceM, 1), '        '))
    out.push(el('Calories', String(Math.max(0, Math.min(65535, calories))), '        '))
    if (lap.avgHeartRateBpm !== null) out.push(`        <AverageHeartRateBpm><Value>${Math.round(lap.avgHeartRateBpm)}</Value></AverageHeartRateBpm>\n`)
    out.push('        <Intensity>Active</Intensity>\n')
    out.push(`        <TriggerMethod>${lap.isPartial ? 'Manual' : 'Distance'}</TriggerMethod>\n`)
    let segment: number | null = null
    let open = false
    while (p < points.length && (last || points[p].tMs < lap.endMs)) {
      const pt = points[p++]
      if (!open || pt.segment !== segment) {
        if (open) out.push('        </Track>\n')
        out.push('        <Track>\n')
        open = true
        segment = pt.segment
      }
      out.push('          <Trackpoint>\n')
      out.push(`            <Time>${iso(pt.wallMs)}</Time>\n`)
      out.push(`            <Position><LatitudeDegrees>${num(pt.lat, 7)}</LatitudeDegrees><LongitudeDegrees>${num(pt.lon, 7)}</LongitudeDegrees></Position>\n`)
      out.push(el('AltitudeMeters', num(pt.altM, 1), '            '))
      out.push(el('DistanceMeters', num(pt.distanceM, 1), '            '))
      if (pt.hr !== null) out.push(`            <HeartRateBpm><Value>${Math.round(pt.hr)}</Value></HeartRateBpm>\n`)
      const speed = num(pt.speedMps, 2)
      const cadence = perFoot(pt.cadenceSpm)
      if (speed !== null || cadence !== null) {
        out.push('            <Extensions><ns3:TPX>')
        if (speed !== null) out.push(`<ns3:Speed>${speed}</ns3:Speed>`)
        if (cadence !== null) out.push(`<ns3:RunCadence>${cadence}</ns3:RunCadence>`)
        out.push('</ns3:TPX></Extensions>\n')
      }
      out.push('          </Trackpoint>\n')
    }
    if (open) out.push('        </Track>\n')
    if (last && data.samples.length > 0) {
      // No route: time, heart rate and cadence only (Position is optional in TCX).
      out.push('        <Track>\n')
      for (const s of data.samples) {
        out.push('          <Trackpoint>\n')
        out.push(`            <Time>${iso(s.wallMs)}</Time>\n`)
        if (s.hr !== null) out.push(`            <HeartRateBpm><Value>${Math.round(s.hr)}</Value></HeartRateBpm>\n`)
        const cadence = perFoot(s.cadenceSpm)
        if (cadence !== null) out.push(`            <Extensions><ns3:TPX><ns3:RunCadence>${cadence}</ns3:RunCadence></ns3:TPX></Extensions>\n`)
        out.push('          </Trackpoint>\n')
      }
      out.push('        </Track>\n')
    }
    const lapCadence = perFoot(lap.avgCadenceSpm)
    if (lapCadence !== null) out.push(`        <Extensions><ns3:LX><ns3:AvgRunCadence>${lapCadence}</ns3:AvgRunCadence></ns3:LX></Extensions>\n`)
    out.push('      </Lap>\n')
  })
  const notes = [a.title, a.notes].filter(Boolean).join('\n\n')
  if (notes) out.push(`      <Notes>${esc(notes)}</Notes>\n`)
  out.push('    </Activity>\n  </Activities>\n</TrainingCenterDatabase>\n')
  return out.join('')
}

// ─── GPX ──────────────────────────────────────────────────────────────────────

export function toGpx(data: ExportData): string {
  const { activity: a, startMs, points } = data
  if (points.length < 2) throw new ExportError('This run has no GPS route, so it can’t be saved as GPX. Use TCX instead.')
  const out: string[] = []
  out.push('<?xml version="1.0" encoding="UTF-8"?>\n')
  out.push('<gpx version="1.1" creator="Trakio" xmlns="http://www.topografix.com/GPX/1/1"'
    + ' xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"'
    + ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"'
    + ' xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd http://www.garmin.com/xmlschemas/TrackPointExtension/v1 http://www.garmin.com/xmlschemas/TrackPointExtensionv1.xsd">\n')
  out.push(`  <metadata><name>${esc(a.title)}</name><time>${iso(startMs)}</time></metadata>\n`)
  out.push('  <trk>\n')
  out.push(`    <name>${esc(a.title)}</name>\n`)
  if (a.notes) out.push(`    <desc>${esc(a.notes)}</desc>\n`)
  out.push('    <type>running</type>\n')
  let segment: number | null = null
  for (const pt of points) {
    if (pt.segment !== segment) {
      if (segment !== null) out.push('    </trkseg>\n')
      // A new segment at every GPS gap or pause: never join them with a straight line.
      out.push('    <trkseg>\n')
      segment = pt.segment
    }
    out.push(`      <trkpt lat="${num(pt.lat, 7)}" lon="${num(pt.lon, 7)}">`)
    const ele = num(pt.altM, 1)
    if (ele !== null) out.push(`<ele>${ele}</ele>`)
    out.push(`<time>${iso(pt.wallMs)}</time>`)
    const cadence = perFoot(pt.cadenceSpm)
    if (pt.hr !== null || cadence !== null) {
      out.push('<extensions><gpxtpx:TrackPointExtension>')
      if (pt.hr !== null) out.push(`<gpxtpx:hr>${Math.round(pt.hr)}</gpxtpx:hr>`)
      if (cadence !== null) out.push(`<gpxtpx:cad>${cadence}</gpxtpx:cad>`)
      out.push('</gpxtpx:TrackPointExtension></extensions>')
    }
    out.push('</trkpt>\n')
  }
  out.push('    </trkseg>\n  </trk>\n</gpx>\n')
  return out.join('')
}

// ─── Files ────────────────────────────────────────────────────────────────────

/** "trakio-2026-12-27-0630-run.tcx", in the run's own timezone; never contains coordinates. */
export function exportFileName(activity: RunActivity, format: ExportFormat | 'png'): string {
  let stamp = activity.localDate
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: activity.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(activity.startedAt))
    const get = (t: string) => parts.find(x => x.type === t)?.value ?? ''
    stamp = `${get('year')}-${get('month')}-${get('day')}-${get('hour')}${get('minute')}`
  } catch {
    /* keep the local date */
  }
  return `trakio-${stamp}-run.${format}`
}

export const EXPORT_MIME: Record<ExportFormat, string> = {
  tcx: 'application/vnd.garmin.tcx+xml',
  gpx: 'application/gpx+xml',
}

export function exportRun(activity: RunActivity, stream: ActivityStreamV1 | null, format: ExportFormat): ExportFile {
  const data = buildExportData(activity, stream)
  return {
    fileName: exportFileName(activity, format),
    mime: EXPORT_MIME[format],
    text: format === 'tcx' ? toTcx(data) : toGpx(data),
  }
}
