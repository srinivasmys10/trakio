import { describe, expect, it } from 'vitest'
import { buildRunActivity, type RunActivity } from '../activityRecord'
import { syntheticRun } from '../__fixtures__/syntheticTraces'
import { buildActivityStream, type ActivityStreamV1 } from '../streamCodec'
import { processTrack } from '../trackProcessing'
import type { RawTrace } from '../trackTypes'
import { buildExportData, exportFileName, exportRun, ExportError, toGpx, toTcx } from './exportRun'
import { child, children, find, numberOf, parseXml, textOf } from './xml'

const ID = '9b2c1f4e-1d2a-4c3b-8e5f-6a7b8c9d0e1f'
const START = Date.parse('2026-12-26T19:30:00.000Z') // 06:30 on 27 Dec in Sydney

function run(trace: RawTrace, overrides: Partial<RunActivity> = {}): { activity: RunActivity; stream: ActivityStreamV1 } {
  const processed = processTrack(trace)
  const activity = buildRunActivity({
    id: ID, startedAtMs: START, timezone: 'Australia/Sydney', processed, source: 'phone', recordingPlatform: 'android',
    caloriesKcal: 300, nowMs: START,
  })
  return { activity: { ...activity, ...overrides }, stream: buildActivityStream(trace, processed, { source: 'phone', platform: 'android', provider: 'fused' }) }
}

function withCadence(trace: RawTrace): RawTrace {
  return { ...trace, cadenceSpm: trace.fixes.filter((_, i) => i % 2 === 0).map(f => ({ tMs: f.tMs, value: 170 })) }
}

describe('TCX export', () => {
  const { trace } = syntheticRun({ seed: 11, distanceKm: 3.4, heartRateBpm: 150, dropouts: [{ fromS: 400, toS: 430 }] })
  const { activity, stream } = run(withCadence(trace), { title: 'Tom & Jerry’s <run>', notes: 'Line 1\nLine "2"' })
  const file = exportRun(activity, stream, 'tcx')
  const root = parseXml(file.text)
  const act = child(child(root, 'Activities'), 'Activity')

  it('is well-formed TCX v2 for a running activity', () => {
    expect(root.name).toBe('TrainingCenterDatabase')
    expect(act?.attrs.Sport).toBe('Running')
    expect(textOf(act, 'Id')).toBe('2026-12-26T19:30:00.000Z')
    expect(file.mime).toBe('application/vnd.garmin.tcx+xml')
    expect(file.text).not.toMatch(/NaN|undefined|null|Infinity/)
  })

  it('has one lap per Trakio split, with time, distance, calories and heart rate', () => {
    const laps = children(act, 'Lap')
    expect(laps).toHaveLength(activity.splits.length)
    expect(laps.reduce((s, l) => s + (numberOf(l, 'DistanceMeters') ?? 0), 0)).toBeCloseTo(activity.distanceM, -1)
    expect(laps.reduce((s, l) => s + (numberOf(l, 'Calories') ?? 0), 0)).toBeGreaterThanOrEqual(298)
    expect(numberOf(child(laps[0], 'AverageHeartRateBpm'), 'Value')).toBeGreaterThan(100)
    expect(textOf(laps[0], 'TriggerMethod')).toBe('Distance')
    expect(textOf(laps[laps.length - 1], 'TriggerMethod')).toBe('Manual')
  })

  it('writes every route point once, with distance, heart rate and per-foot cadence', () => {
    const points = children(act, 'Lap').flatMap(l => children(l, 'Track')).flatMap(t => children(t, 'Trackpoint'))
    expect(points).toHaveLength(processTrack({ ...trace, platform: 'android' }).points.length)
    const p = points[10]
    expect(numberOf(child(p, 'Position'), 'LatitudeDegrees')).not.toBeNull()
    expect(numberOf(p, 'DistanceMeters')).not.toBeNull()
    expect(numberOf(child(p, 'HeartRateBpm'), 'Value')).toBeGreaterThan(100)
    const cadences = points.map(q => numberOf(find(q, 'RunCadence'))).filter(v => v !== null)
    expect(cadences.length).toBeGreaterThan(0)
    expect(cadences.every(c => c === 85)).toBe(true)
    // Distances never go backwards.
    const d = points.map(q => numberOf(q, 'DistanceMeters') ?? 0)
    expect(d.every((v, i) => i === 0 || v >= d[i - 1])).toBe(true)
  })

  it('escapes the title and notes', () => {
    expect(textOf(act, 'Notes')).toBe('Tom & Jerry’s <run>\n\nLine 1\nLine "2"')
  })

  it('exports a run without a route or sensors as laps only', () => {
    const empty = run({ fixes: [], endMs: 1_800_000 }, { distanceM: 5000, movingS: 1800 })
    const text = toTcx(buildExportData(empty.activity, null))
    const lap = child(child(child(parseXml(text), 'Activities'), 'Activity'), 'Lap')
    expect(numberOf(lap, 'DistanceMeters')).toBe(5000)
    expect(numberOf(lap, 'TotalTimeSeconds')).toBe(1800)
    expect(children(lap, 'Track')).toHaveLength(0)
  })

  it('keeps heart rate for a treadmill run (time-only trackpoints)', () => {
    const hr = Array.from({ length: 60 }, (_, i) => ({ tMs: i * 10_000, value: 140 + (i % 5) }))
    const treadmill = run({ fixes: [], heartRateBpm: hr, endMs: 600_000 }, { distanceM: 2000 })
    const text = toTcx(buildExportData(treadmill.activity, treadmill.stream))
    const points = [...text.matchAll(/<Trackpoint>/g)]
    expect(points).toHaveLength(60)
    expect(text).not.toContain('<Position>')
  })
})

describe('GPX export', () => {
  const { trace } = syntheticRun({ seed: 12, distanceKm: 2.5, heartRateBpm: 145, dropouts: [{ fromS: 300, toS: 340 }] })
  const { activity, stream } = run(trace, { title: 'Park <loop>' })
  const text = toGpx(buildExportData(activity, stream))
  const root = parseXml(text)
  const trk = child(root, 'trk')

  it('is GPX 1.1 with creator, name and type', () => {
    expect(root.name).toBe('gpx')
    expect(root.attrs.version).toBe('1.1')
    expect(root.attrs.creator).toBe('Trakio')
    expect(textOf(trk, 'name')).toBe('Park <loop>')
    expect(textOf(trk, 'type')).toBe('running')
    expect(text).not.toMatch(/NaN|undefined|null|Infinity/)
  })

  it('starts a new segment at a GPS gap instead of drawing a straight line', () => {
    const segs = children(trk, 'trkseg')
    expect(segs.length).toBe(new Set(processTrack(trace).points.map(p => p.segment)).size)
    expect(segs.length).toBeGreaterThan(1)
  })

  it('has time, elevation and heart rate on points', () => {
    const pt = children(children(trk, 'trkseg')[0], 'trkpt')[5]
    expect(Number.isFinite(Number(pt.attrs.lat))).toBe(true)
    expect(Date.parse(textOf(pt, 'time') ?? '')).toBeGreaterThan(START)
    expect(numberOf(pt, 'ele')).not.toBeNull()
    expect(numberOf(find(pt, 'hr'))).toBeGreaterThan(100)
  })

  it('refuses a run without a route', () => {
    const empty = run({ fixes: [], endMs: 60_000 })
    expect(() => exportRun(empty.activity, null, 'gpx')).toThrow(ExportError)
  })
})

describe('file names', () => {
  it('uses the run’s own timezone and never contains coordinates', () => {
    const { activity } = run(syntheticRun({ seed: 1, distanceKm: 0.5 }).trace)
    expect(exportFileName(activity, 'tcx')).toBe('trakio-2026-12-27-0630-run.tcx')
    expect(exportFileName({ ...activity, timezone: 'UTC' }, 'gpx')).toBe('trakio-2026-12-26-1930-run.gpx')
  })
})
