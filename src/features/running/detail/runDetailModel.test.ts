import { describe, expect, it } from 'vitest'
import { buildRunActivity } from '../../../lib/running/activityRecord'
import type { RunActivity } from '../../../lib/running/activityRecord'
import { offsetLatLon } from '../../../lib/running/geo'
import { buildActivityStream, streamToRawTrace } from '../../../lib/running/streamCodec'
import { processTrack } from '../../../lib/running/trackProcessing'
import type { RawFix } from '../../../lib/running/trackTypes'
import { syntheticRun } from '../../../lib/running/__fixtures__/syntheticTraces'
import {
  chartGeometry, chartSeries, formatClock, formatDistanceKm, formatPacePerKm, formatRunDateTime, formatSignedMetres,
  formatSplitDistance, gpsQualityLine, pauseSummary, projectRoutePoint, routeGeometry, rpeLabel, seriesSample, sourceLabel,
  splitTable, summaryMetrics, type ChartSeries,
} from './runDetailModel'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const START = Date.UTC(2026, 11, 26, 19, 30, 0)

function run(options: Parameters<typeof syntheticRun>[0] = {}) {
  const { trace } = syntheticRun({ seed: 5, distanceKm: 3.4, climbM: 12, altitudeNoiseM: 1, heartRateBpm: 150, ...options })
  const processed = processTrack(trace)
  const activity = buildRunActivity({ id: ID, startedAtMs: START, timezone: 'Australia/Sydney', processed, source: 'phone', recordingPlatform: 'android' })
  const stream = buildActivityStream(trace, processed, { source: 'phone', platform: 'android', provider: 'fused' })
  // The page re-processes the stored stream, exactly as here.
  const replayed = processTrack(streamToRawTrace(stream))
  return { activity, stream, replayed }
}

describe('formatting', () => {
  it('formats clock times, paces and distances', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(1512)).toBe('25:12')
    expect(formatClock(3723)).toBe('1:02:03')
    expect(formatPacePerKm(302.4)).toBe('5:02 /km')
    expect(formatPacePerKm(null)).toBe('—')
    expect(formatPacePerKm(0)).toBe('—')
    expect(formatDistanceKm(5012)).toBe('5.01 km')
    expect(formatSplitDistance(-50, true)).toBe('0.00 km')
    expect(formatSplitDistance(480, true)).toBe('0.48 km')
    expect(formatSignedMetres(3.4)).toBe('+3 m')
    expect(formatSignedMetres(-2.6)).toBe('−3 m')
    expect(formatSignedMetres(0.2)).toBe('0 m')
    expect(rpeLabel(7)).toBe('7/10 · Hard')
  })

  it('shows the start in the run’s own timezone', () => {
    expect(formatRunDateTime('2026-12-26T19:30:00.000Z', 'Australia/Sydney')).toBe('Sun 27 Dec 2026 · 6:30 am')
    expect(formatRunDateTime('2026-12-26T19:30:00.000Z', 'Europe/London')).toBe('Sat 26 Dec 2026 · 7:30 pm')
    expect(formatRunDateTime('nonsense', 'UTC')).toBe('')
  })

  it('labels the source', () => {
    expect(sourceLabel('phone', 'web')).toBe('Recorded in the browser')
    expect(sourceLabel('phone', 'android')).toBe('Recorded on Android')
    expect(sourceLabel('health_connect', null)).toBe('Imported from Google Health')
    expect(sourceLabel('file_import', null)).toBe('Imported from a file')
  })
})

describe('summaryMetrics', () => {
  it('lists measured values and leaves missing ones out', () => {
    const { activity } = run()
    const ids = summaryMetrics(activity).map(m => m.id)
    expect(ids).toEqual(['distance', 'moving', 'pace', 'best', 'gain', 'loss', 'hr', 'hrmax'])
    const bare: RunActivity = { ...activity, elevationGainM: null, elevationLossM: null, avgHeartRateBpm: null, maxHeartRateBpm: null, splits: [] }
    expect(summaryMetrics(bare).map(m => m.id)).toEqual(['distance', 'moving', 'pace'])
  })

  it('shows elapsed time only when it differs, and "Time" for estimated moving time', () => {
    const { activity } = run({ stops: [{ fromS: 300, toS: 400 }] })
    expect(summaryMetrics(activity).some(m => m.id === 'elapsed')).toBe(true)
    const estimated = summaryMetrics({ ...activity, movingTimeEstimated: true, movingS: activity.elapsedS })
    expect(estimated.find(m => m.id === 'moving')?.label).toBe('Time')
    expect(estimated.some(m => m.id === 'elapsed')).toBe(false)
  })

  it('describes GPS quality', () => {
    const { activity } = run({ dropouts: [{ fromS: 200, toS: 260 }] })
    expect(gpsQualityLine(activity)).toMatch(/^GPS: median accuracy ±\d+ m · 1 gap \(1:0\d\)$/)
    expect(gpsQualityLine({ ...activity, hasRoute: false })).toBeNull()
  })
})

describe('splitTable', () => {
  it('builds rows, marks fastest and slowest, and scales bars by speed', () => {
    const { activity } = run({ distanceKm: 3.4 })
    const table = splitTable(activity.splits)
    expect(table.rows.map(r => r.label)).toEqual(['1', '2', '3', '4 (part)'])
    expect(table.rows[3].distance).toMatch(/^0\.\d\d km$/)
    expect(table.rows.filter(r => r.isFastest)).toHaveLength(1)
    expect(table.rows.filter(r => r.isSlowest).length).toBeLessThanOrEqual(1)
    expect(Math.max(...table.rows.map(r => r.barPct))).toBe(100)
    expect(table.hasElevation).toBe(true)
    expect(table.hasHeartRate).toBe(true)
    expect(table.summary).toMatch(/^3 complete kilometres; fastest \d+:\d\d \/km, slowest \d+:\d\d \/km\.$/)
  })

  it('handles runs without complete kilometres', () => {
    const { activity } = run({ distanceKm: 0.6 })
    const table = splitTable(activity.splits)
    expect(table.rows).toHaveLength(1)
    expect(table.rows[0].isFastest).toBe(false)
    expect(table.summary).toBe('No complete kilometres.')
  })

  it('handles negative split distances and invalid paces without crashing', () => {
    const table = splitTable([
      {
        index: 1, startMs: 0, endMs: 60_000, isPartial: true, distanceM: -20, elapsedMs: 60_000,
        movingMs: 60_000, paceSPerKm: -300, elevationDeltaM: null, avgHeartRateBpm: null, avgCadenceSpm: null,
      },
      {
        index: 2, startMs: 60_000, endMs: 360_000, isPartial: false, distanceM: 1000, elapsedMs: 300_000,
        movingMs: 300_000, paceSPerKm: 300, elevationDeltaM: null, avgHeartRateBpm: null, avgCadenceSpm: null,
      },
    ])
    expect(table.rows[0].distance).toBe('0.00 km')
    expect(table.rows.every(r => r.barPct >= 0 && r.barPct <= 100)).toBe(true)
    expect(table.rows[1].isFastest).toBe(false)
  })
})

describe('routeGeometry', () => {
  it('draws one path per GPS segment so gaps are never bridged', () => {
    const { replayed } = run({ dropouts: [{ fromS: 300, toS: 360 }] })
    const g = routeGeometry(replayed.points)
    expect(g).not.toBeNull()
    expect(g?.paths).toHaveLength(2)
    expect(g?.lines).toHaveLength(2)
    expect(g?.width).toBe(600)
    for (const d of g?.paths ?? []) expect(d.startsWith('M')).toBe(true)
    expect(g?.lines[0][0]).toEqual([replayed.points[0].lon, replayed.points[0].lat])
  })

  it('keeps the route inside the box with its shape', () => {
    const fixes: RawFix[] = []
    for (let s = 0; s <= 300; s++) {
      const [lat, lon] = offsetLatLon(51.5, -0.15, 0, s * 3)
      fixes.push({ tMs: s * 1000, lat, lon, accM: 4, speedMps: 3 })
    }
    const g = routeGeometry(processTrack({ fixes }).points, 600, 24)
    if (!g) throw new Error('expected geometry')
    const coords = (g.paths[0].match(/[\d.]+ [\d.]+/g) ?? []).map(p => p.split(' ').map(Number))
    for (const [x, y] of coords) {
      expect(x).toBeGreaterThanOrEqual(24 - 0.1)
      expect(x).toBeLessThanOrEqual(576 + 0.1)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(g.height)
    }
    // A straight east-west line uses the full width and is clamped to a sensible height.
    expect(g.start.x).toBeCloseTo(24, 0)
    expect(g.finish.x).toBeCloseTo(576, 0)
    expect(g.height).toBeGreaterThan(200)
  })

  it('returns null without a route and limits points per path', () => {
    expect(routeGeometry([])).toBeNull()
    const { replayed } = run({ distanceKm: 10 })
    const g = routeGeometry(replayed.points, 600, 24, 200)
    expect(g?.paths[0].split('L').length).toBe(200)
  })

  it('drops one-point segments so lines and paths stay valid', () => {
    const pts = [
      { lat: 51.5, lon: -0.15, segment: 0 },
      { lat: 51.501, lon: -0.149, segment: 1 },
      { lat: 51.502, lon: -0.148, segment: 2 },
    ]
    const g = routeGeometry(pts)
    expect(g).not.toBeNull()
    expect(g?.paths).toHaveLength(0)
    expect(g?.lines).toHaveLength(0)
    expect(g?.projected).toHaveLength(0)
  })

  it('anchors start and finish to the drawn route when edge segments are dropped', () => {
    const pts = [
      { lat: 51.5, lon: -0.15, segment: 0 },
      { lat: 51.501, lon: -0.149, segment: 1 },
      { lat: 51.502, lon: -0.148, segment: 1 },
      { lat: 51.503, lon: -0.147, segment: 2 },
    ]
    const g = routeGeometry(pts)
    if (!g) throw new Error('expected geometry')
    expect(g.lines).toEqual([[[pts[1].lon, pts[1].lat], [pts[2].lon, pts[2].lat]]])
    expect(g.lineIndices).toEqual([[1, 2]])
    expect(g.start).toEqual(projectRoutePoint(g, pts[1].lat, pts[1].lon))
    expect(g.finish).toEqual(projectRoutePoint(g, pts[2].lat, pts[2].lon))
  })
})

describe('chartSeries', () => {
  it('builds pace, elevation and heart rate along the distance', () => {
    const { replayed, stream } = run()
    const series = chartSeries(replayed, stream)
    expect(series.map(s => s.id)).toEqual(['pace', 'elevation', 'heartRate'])
    const pace = series[0]
    expect(pace.invert).toBe(true)
    // Synthetic run at 3 m/s ≈ 5:33/km.
    const ys = pace.parts.flat().map(p => p.y)
    expect(Math.min(...ys)).toBeGreaterThan(270)
    expect(Math.max(...ys)).toBeLessThan(420)
    const xs = pace.parts.flat().map(p => p.x)
    expect(Math.max(...xs)).toBeLessThanOrEqual(replayed.summary.distanceM / 1000 + 0.01)
    expect(pace.parts.flat().length).toBeLessThanOrEqual(260)
    expect(series[2].summary).toMatch(/^Heart rate between \d+ and \d+ bpm\.$/)
  })

  it('gives a steady pace without GPS speed (browser recordings)', () => {
    const { trace } = syntheticRun({ seed: 6, distanceKm: 3, gpsSpeed: false, accuracyM: 8, noiseM: 5 })
    const processed = processTrack(trace)
    const stream = buildActivityStream(trace, processed, { source: 'phone', platform: 'web', provider: 'browser' })
    const pace = chartSeries(processed, stream)[0]
    const ys = pace.parts.flat().map(p => p.y)
    expect(Math.min(...ys)).toBeGreaterThan(250)
    expect(Math.max(...ys)).toBeLessThan(450)
  })

  it('breaks the pace line at a stop instead of drawing through it', () => {
    const { replayed, stream } = run({ stops: [{ fromS: 400, toS: 520 }] })
    const pace = chartSeries(replayed, stream).find(s => s.id === 'pace')
    expect(pace?.parts.length).toBeGreaterThanOrEqual(2)
  })

  it('omits series without data', () => {
    const { trace } = syntheticRun({ seed: 2, distanceKm: 1 })
    const flat = trace.fixes.map(f => ({ ...f, altMslM: undefined }))
    const processed = processTrack({ ...trace, fixes: flat })
    const stream = buildActivityStream({ ...trace, fixes: flat }, processed, { source: 'phone' })
    expect(chartSeries(processed, stream).map(s => s.id)).toEqual(['pace'])
  })

  it('lays series out in a 100×100 box with axis labels and an accessible sample', () => {
    const { replayed, stream } = run()
    const [pace, elevation] = chartSeries(replayed, stream)
    const g = chartGeometry(pace, replayed.summary.distanceM / 1000)
    for (const d of g.paths) {
      for (const n of d.replace(/[ML]/g, ' ').trim().split(/\s+/).map(Number)) {
        expect(n).toBeGreaterThanOrEqual(0)
        expect(n).toBeLessThanOrEqual(100)
      }
    }
    expect(g.yLabels).toHaveLength(3)
    expect(g.xLabels[0]).toBe('0')
    expect(g.xLabels).toContain('3')
    // Faster pace (smaller number) is at the top of an inverted axis.
    const [top, , bottom] = g.yLabels.map(l => { const [m, s] = l.split(':').map(Number); return m * 60 + s })
    expect(top).toBeLessThan(bottom)
    const eg = chartGeometry(elevation, 3.4)
    expect(Number.parseInt(eg.yLabels[0], 10)).toBeGreaterThan(Number.parseInt(eg.yLabels[2], 10))
    const sample = seriesSample(pace)
    expect(sample.length).toBeLessThanOrEqual(12)
    expect(sample[0].km).toMatch(/^\d+\.\d$/)
    expect(seriesSample(pace, 0)).toEqual([])
    expect(seriesSample(pace, 1)).toHaveLength(1)
  })

  it('computes geometry for very large series without spreading points into Math.max', () => {
    const part = Array.from({ length: 150_000 }, (_, i) => ({ x: i / 1000, y: i % 100 }))
    const series: ChartSeries = {
      id: 'elevation', label: 'Elevation', unit: 'm', invert: false, parts: [part],
      min: 0, max: 99, format: v => `${Math.round(v)} m`, summary: '',
    }
    expect(() => chartGeometry(series, 150)).not.toThrow()
  })
})

describe('pauseSummary', () => {
  it('summarises pauses and hidden-screen time', () => {
    expect(pauseSummary([{ startMs: 0, endMs: 65_000, kind: 'manual' }], [{ startMs: 100_000, endMs: 130_000, reason: 'hidden_tab' }]))
      .toBe('paused 1:05 · screen off 0:30 (not recorded)')
    expect(pauseSummary([], [{ startMs: 0, endMs: 3000, reason: 'acquiring' }])).toBeNull()
  })
})
