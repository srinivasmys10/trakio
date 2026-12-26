import { isValidLatLon } from '../geo'
import { child, children, find, numberOf, parseXml, textOf, XmlError, type XmlElement } from './xml'
import { finishImport, ImportError, NOT_RUNNING, toStepsPerMinute, type ImportedRun } from './importTypes'

// ─── GPX and TCX readers (pure) ──────────────────────────────────────────────

type Position = Parameters<typeof finishImport>[0]['positions'][number]
type Sample = { wallMs: number; value: number }

function parse(text: string, kind: string): XmlElement {
  try {
    return parseXml(text)
  } catch (e) {
    throw new ImportError(`This ${kind} file is damaged and can’t be read${e instanceof XmlError ? ` (${e.message})` : ''}.`)
  }
}

function time(el: XmlElement | null, name: string): number | null {
  const t = textOf(el, name)
  if (!t) return null
  const ms = Date.parse(t)
  return Number.isFinite(ms) ? ms : null
}

/** A track break inside a lap/track is a pause; a break at a lap boundary only when it is a real silence. */
const LAP_BOUNDARY_PAUSE_MS = 10_000

interface TimedSegment {
  times: number[]
  /** Index of the lap (TCX) or track (GPX) the segment belongs to. */
  group: number
}

function breaksToPauses(segments: TimedSegment[]): { startWall: number; endWall: number }[] {
  const out: { startWall: number; endWall: number }[] = []
  const nonEmpty = segments.filter(s => s.times.length > 0)
  for (let i = 1; i < nonEmpty.length; i++) {
    const prev = nonEmpty[i - 1]
    const next = nonEmpty[i]
    const end = prev.times[prev.times.length - 1]
    const start = next.times[0]
    if (start <= end) continue
    if (prev.group === next.group || start - end > LAP_BOUNDARY_PAUSE_MS) out.push({ startWall: end, endWall: start })
  }
  return out
}

// ─── GPX 1.0 / 1.1 ────────────────────────────────────────────────────────────

export function parseGpx(text: string): ImportedRun {
  const root = parse(text, 'GPX')
  if (root.name !== 'gpx') throw new ImportError('This isn’t a GPX file.')
  const tracks = children(root, 'trk')
  const withPoints = tracks.filter(t => children(t, 'trkseg').some(s => children(s, 'trkpt').length > 0))
  if (withPoints.length === 0) {
    throw new ImportError(children(root, 'rte').length ? 'This GPX file only has a planned route, not a recorded run.' : 'This GPX file has no track points.')
  }
  const running = withPoints.filter(t => !NOT_RUNNING.test(textOf(t, 'type') ?? ''))
  if (running.length === 0) throw new ImportError(`This GPX file is a ${textOf(withPoints[0], 'type')} activity, not a run.`)
  const trk = running[0]
  const positions: Position[] = []
  const heartRate: Sample[] = []
  const cadence: Sample[] = []
  const segTimes: TimedSegment[] = []
  for (const seg of children(trk, 'trkseg')) {
    const times: number[] = []
    for (const pt of children(seg, 'trkpt')) {
      const wallMs = time(pt, 'time')
      if (wallMs === null) continue
      times.push(wallMs)
      const lat = Number(pt.attrs.lat)
      const lon = Number(pt.attrs.lon)
      if (isValidLatLon(lat, lon)) {
        const p: Position = { wallMs, lat, lon }
        const ele = numberOf(pt, 'ele')
        if (ele !== null) p.altMslM = ele
        const ext = child(pt, 'extensions')
        const speed = numberOf(find(ext, 'speed'))
        if (speed !== null && speed >= 0) p.speedMps = speed
        positions.push(p)
      }
      const ext = child(pt, 'extensions')
      const hr = numberOf(find(ext, 'hr'))
      const cad = numberOf(find(ext, 'cad'))
      if (hr !== null && hr > 0) heartRate.push({ wallMs, value: hr })
      if (cad !== null && cad > 0) cadence.push({ wallMs, value: toStepsPerMinute(cad) })
    }
    segTimes.push({ times, group: 0 })
  }
  if (positions.length === 0 && heartRate.length === 0) {
    throw new ImportError('This file has no timestamps, so it looks like a planned route rather than a recorded run.')
  }
  const metadata = child(root, 'metadata')
  return finishImport({
    format: 'gpx',
    positions, heartRate, cadence,
    pauses: breaksToPauses(segTimes),
    startWall: null, endWall: null,
    totalDistanceM: null, caloriesKcal: null,
    title: textOf(trk, 'name') ?? textOf(metadata, 'name'),
    notes: textOf(trk, 'desc'),
    note: running.length > 1 ? `This file had ${running.length} runs; the first was imported.` : null,
  })
}

// ─── TCX (Garmin Training Center v2) ──────────────────────────────────────────

export function parseTcx(text: string): ImportedRun {
  const root = parse(text, 'TCX')
  if (root.name !== 'TrainingCenterDatabase') throw new ImportError('This isn’t a TCX file.')
  const all = children(child(root, 'Activities'), 'Activity')
  if (all.length === 0) {
    throw new ImportError(child(root, 'Courses') ? 'This TCX file only has a planned course, not a recorded run.' : 'This TCX file has no activities.')
  }
  const running = all.filter(a => !NOT_RUNNING.test(a.attrs.Sport ?? ''))
  if (running.length === 0) throw new ImportError(`This TCX file is a ${all[0].attrs.Sport} activity, not a run.`)
  const act = running[0]
  const positions: Position[] = []
  const heartRate: Sample[] = []
  const cadence: Sample[] = []
  const trackTimes: TimedSegment[] = []
  let lapIndex = -1
  let totalDistance = 0
  let totalCalories = 0
  let hasCalories = false
  let totalTime = 0
  let lastLapEnd: number | null = null
  for (const lap of children(act, 'Lap')) {
    lapIndex++
    totalDistance += numberOf(lap, 'DistanceMeters') ?? 0
    const kcal = numberOf(lap, 'Calories')
    if (kcal !== null && kcal > 0) { totalCalories += kcal; hasCalories = true }
    const lapStart = Date.parse(lap.attrs.StartTime ?? '')
    const lapTime = numberOf(lap, 'TotalTimeSeconds')
    if (lapTime !== null && lapTime > 0) totalTime += lapTime
    if (Number.isFinite(lapStart) && lapTime !== null) lastLapEnd = Math.max(lastLapEnd ?? 0, lapStart + lapTime * 1000)
    for (const track of children(lap, 'Track')) {
      const times: number[] = []
      for (const tp of children(track, 'Trackpoint')) {
        const wallMs = time(tp, 'Time')
        if (wallMs === null) continue
        times.push(wallMs)
        const pos = child(tp, 'Position')
        const lat = numberOf(pos, 'LatitudeDegrees')
        const lon = numberOf(pos, 'LongitudeDegrees')
        if (lat !== null && lon !== null && isValidLatLon(lat, lon)) {
          const p: Position = { wallMs, lat, lon }
          const alt = numberOf(tp, 'AltitudeMeters')
          if (alt !== null) p.altMslM = alt
          const speed = numberOf(find(child(tp, 'Extensions'), 'Speed'))
          if (speed !== null && speed >= 0) p.speedMps = speed
          const distance = numberOf(tp, 'DistanceMeters')
          if (distance !== null && distance >= 0) p.deviceDistanceM = distance
          positions.push(p)
        }
        const hr = numberOf(child(tp, 'HeartRateBpm'), 'Value')
        if (hr !== null && hr > 0) heartRate.push({ wallMs, value: hr })
        const runCadence = numberOf(find(child(tp, 'Extensions'), 'RunCadence')) ?? numberOf(tp, 'Cadence')
        if (runCadence !== null && runCadence > 0) cadence.push({ wallMs, value: toStepsPerMinute(runCadence) })
      }
      trackTimes.push({ times, group: lapIndex })
    }
  }
  const idTime = Date.parse(textOf(act, 'Id') ?? '')
  const firstLap = Date.parse(children(act, 'Lap')[0]?.attrs.StartTime ?? '')
  const startWall = Number.isFinite(firstLap) ? firstLap : Number.isFinite(idTime) ? idTime : null
  return finishImport({
    format: 'tcx',
    positions, heartRate, cadence,
    pauses: breaksToPauses(trackTimes),
    startWall, endWall: lastLapEnd,
    totalDistanceM: totalDistance > 0 ? totalDistance : null,
    timerS: totalTime > 0 ? totalTime : null,
    caloriesKcal: hasCalories ? totalCalories : null,
    title: null,
    notes: textOf(act, 'Notes'),
    note: running.length > 1 ? `This file had ${running.length} runs; the first was imported.` : null,
  })
}
