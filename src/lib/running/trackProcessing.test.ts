import { describe, expect, it } from 'vitest'
import { trackConfig } from './accuracyConstants'
import { offsetLatLon } from './geo'
import {
  buildSplits, createTrackProcessor, detectApproximateLocation, distanceAtTime, gpsSignalState, mergeIntervals,
  overlapMs, processTrack,
} from './trackProcessing'
import type { RawFix, RawTrace } from './trackTypes'
import { straightLine, syntheticRun } from './__fixtures__/syntheticTraces'

const ORIGIN_LAT = 51.5
const ORIGIN_LON = -0.15

function fixAt(tS: number, northM: number, extra: Partial<RawFix> = {}): RawFix {
  const [lat, lon] = offsetLatLon(ORIGIN_LAT, ORIGIN_LON, northM, 0)
  return { tMs: tS * 1000, lat, lon, accM: 5, speedMps: 3, ...extra }
}

function relErrorPct(measured: number, truth: number): number {
  return ((measured - truth) / truth) * 100
}

describe('interval helpers', () => {
  it('merges overlapping intervals and measures overlap', () => {
    const merged = mergeIntervals([
      { startMs: 50, endMs: 60 }, { startMs: 0, endMs: 10 }, { startMs: 5, endMs: 20 }, { startMs: 30, endMs: 30 },
    ])
    expect(merged).toEqual([{ startMs: 0, endMs: 20 }, { startMs: 50, endMs: 60 }])
    expect(overlapMs(merged, 15, 55)).toBe(10)
  })

  it('interpolates distance between marks', () => {
    const marks = [{ tMs: 0, distanceM: 0 }, { tMs: 10, distanceM: 100 }, { tMs: 20, distanceM: 100 }]
    expect(distanceAtTime(marks, 5)).toBe(50)
    expect(distanceAtTime(marks, 15)).toBe(100)
    expect(distanceAtTime(marks, 99)).toBe(100)
    expect(distanceAtTime([], 5)).toBe(0)
  })
})

describe('buildSplits', () => {
  it('interpolates kilometre crossings and keeps a final partial split', () => {
    const marks = [{ tMs: 0, distanceM: 0 }, { tMs: 400_000, distanceM: 1600 }, { tMs: 600_000, distanceM: 2400 }]
    const splits = buildSplits({
      marks, endMs: 610_000, splitDistanceM: 1000, minPartialSplitM: 1,
      excluded: [{ startMs: 100_000, endMs: 110_000 }], includePartial: true,
      elevationAt: t => t / 10_000, heartRate: [{ tMs: 1000, value: 150 }, { tMs: 300_000, value: 160 }], cadence: [],
    })
    expect(splits.map(s => [s.index, Math.round(s.endMs), s.distanceM, s.isPartial])).toEqual([
      [1, 250_000, 1000, false], [2, 500_000, 1000, false], [3, 610_000, 400, true],
    ])
    expect(splits[0].elapsedMs).toBe(250_000)
    expect(splits[0].movingMs).toBe(240_000)
    expect(splits[0].paceSPerKm).toBe(240)
    expect(splits[0].elevationDeltaM).toBeCloseTo(25)
    expect(splits[0].avgHeartRateBpm).toBe(150)
    expect(splits[1].avgHeartRateBpm).toBe(160)
    expect(splits[2].avgCadenceSpm).toBeNull()
  })
})

describe('processTrack — basics', () => {
  it('measures a noise-free straight line within 1% and splits it by kilometre', () => {
    // Smoothing lag and the last unfinished chord cost a few metres per segment, never more.
    const result = processTrack(straightLine(2500, 4))
    expect(Math.abs(relErrorPct(result.summary.distanceM, 2500))).toBeLessThan(1)
    expect(result.splits.filter(s => !s.isPartial)).toHaveLength(2)
    expect(result.splits[0].elapsedMs).toBeGreaterThan(249_000)
    expect(result.splits[0].elapsedMs).toBeLessThan(252_500)
    expect(result.splits[2].isPartial).toBe(true)
    expect(result.summary.movingMs).toBe(result.summary.elapsedMs)
    expect(result.summary.avgPaceSPerKm).toBeCloseTo(250, -1)
    expect(result.summary.hasRoute).toBe(true)
    expect(result.summary.gps.speedCoverage).toBe(1)
    expect(result.engineVersion).toBe(1)
  })

  it('is deterministic', () => {
    const { trace } = syntheticRun({ seed: 9, distanceKm: 2 })
    expect(JSON.stringify(processTrack(trace))).toBe(JSON.stringify(processTrack(trace)))
  })

  it('rejects invalid, out-of-order, mock and inaccurate fixes', () => {
    const p = createTrackProcessor()
    expect(p.pushFix(fixAt(0, 0))).toBe('accepted')
    expect(p.pushFix({ tMs: 1000, lat: Number.NaN, lon: 0 })).toBe('invalid')
    expect(p.pushFix(fixAt(0, 3))).toBe('time')
    expect(p.pushFix(fixAt(1, 3, { mock: true }))).toBe('mock')
    expect(p.pushFix(fixAt(2, 6, { accM: 45 }))).toBe('accuracy')
    expect(p.pushFix(fixAt(3, 9))).toBe('accepted')
    const result = p.finish(3000)
    expect(result.summary.gps.rejected).toEqual({ invalid: 1, time: 1, mock: 1, accuracy: 1, jump: 0 })
    expect(result.summary.gps.acceptedFixes).toBe(2)
  })

  it('accepts up to 50 m as low quality only after 20 s without a good fix', () => {
    const p = createTrackProcessor()
    p.pushFix(fixAt(0, 0))
    expect(p.pushFix(fixAt(10, 30, { accM: 45 }))).toBe('accuracy')
    expect(p.pushFix(fixAt(21, 63, { accM: 45 }))).toBe('accepted_low_quality')
    expect(p.pushFix(fixAt(22, 66, { accM: 45 }))).toBe('accepted_low_quality')
    expect(p.pushFix(fixAt(23, 69, { accM: 80 }))).toBe('accuracy')
    expect(p.finish().summary.gps.lowQualityFixes).toBe(2)
  })

  it('flags runs longer than free_runs allows', () => {
    const p = createTrackProcessor()
    p.pushFix(fixAt(0, 0))
    expect(p.finish(25 * 3600 * 1000).summary.exceedsLimits).toBe(true)
  })
})

describe('processTrack — outliers, gaps and pauses', () => {
  it('drops a single outlier without adding distance', () => {
    const clean = processTrack(straightLine(600, 3))
    const trace = straightLine(600, 3)
    const [lat, lon] = offsetLatLon(ORIGIN_LAT, ORIGIN_LON, 100 * 3, 400)
    trace.fixes[100] = { ...trace.fixes[100], lat, lon }
    const result = processTrack(trace)
    expect(result.summary.gps.rejected.jump).toBe(1)
    expect(Math.abs(result.summary.distanceM - clean.summary.distanceM)).toBeLessThan(10)
    expect(new Set(result.points.map(p => p.segment)).size).toBe(1)
  })

  it('confirms a real relocation after two consistent fixes and never bridges it', () => {
    const fixes: RawFix[] = []
    for (let s = 0; s <= 100; s++) fixes.push(fixAt(s, s * 3))
    for (let s = 101; s <= 200; s++) fixes.push(fixAt(s, 2000 + s * 3))
    const result = processTrack({ fixes })
    expect(new Set(result.points.map(p => p.segment)).size).toBe(2)
    // ~597 m run in total; each segment may lose up to one chord plus smoothing lag.
    expect(result.summary.distanceM).toBeGreaterThan(575)
    expect(result.summary.distanceM).toBeLessThan(605)
    expect(result.gaps.filter(g => g.reason !== 'acquiring')).toHaveLength(0)
  })

  it('starts a new segment after a signal gap, labels it, and excludes it from moving time', () => {
    const { trace } = syntheticRun({ seed: 4, distanceKm: 3, dropouts: [{ fromS: 300, toS: 360 }], hidden: [{ fromS: 600, toS: 630 }] })
    const result = processTrack(trace)
    const gaps = result.gaps.filter(g => g.reason !== 'acquiring')
    expect(gaps.map(g => g.reason)).toEqual(['signal', 'hidden_tab'])
    expect(new Set(result.points.map(p => p.segment)).size).toBe(3)
    expect(result.summary.gps.gapCount).toBe(2)
    expect(result.summary.elapsedMs - result.summary.movingMs).toBeGreaterThanOrEqual(85_000)
    // Distance run during the gaps (~270 m) is not invented.
    expect(result.summary.distanceM).toBeLessThan(3000 - 200)
  })

  it('treats time before the first usable fix as acquiring, not moving', () => {
    const { trace } = syntheticRun({ seed: 5, distanceKm: 1, startDelayS: 20 })
    const result = processTrack(trace)
    expect(result.gaps[0]).toEqual({ startMs: 0, endMs: 20_000, reason: 'acquiring' })
    expect(result.summary.elapsedMs - result.summary.movingMs).toBeGreaterThanOrEqual(20_000)
    expect(result.summary.gps.gapCount).toBe(0)
  })

  it('does not count movement while manually paused', () => {
    const { trace, truth } = syntheticRun({
      seed: 6, distanceKm: 3, manualPauses: [{ fromS: 400, toS: 520, moveMps: 2 }],
    })
    const result = processTrack(trace)
    expect(Math.abs(relErrorPct(result.summary.distanceM, truth.distanceM))).toBeLessThan(2.5)
    expect(result.pauses.filter(p => p.kind === 'manual')).toEqual([{ startMs: 400_000, endMs: 520_000, kind: 'manual' }])
    expect(result.summary.elapsedMs - result.summary.movingMs).toBeGreaterThanOrEqual(120_000)
    expect(result.gaps.filter(g => g.reason === 'signal')).toHaveLength(0)
  })

  it('auto-pauses at traffic lights so moving time matches the time actually running', () => {
    const { trace, truth } = syntheticRun({
      seed: 7, distanceKm: 5, stops: [{ fromS: 300, toS: 360 }, { fromS: 900, toS: 990 }, { fromS: 1300, toS: 1345 }],
    })
    const on = processTrack(trace)
    const off = processTrack(trace, { autoPause: false })
    expect(on.pauses.filter(p => p.kind === 'auto').length).toBeGreaterThanOrEqual(3)
    expect(Math.abs(on.summary.movingMs - truth.movingMs)).toBeLessThan(20_000)
    expect(off.summary.movingMs).toBe(off.summary.elapsedMs)
    expect(Math.abs(relErrorPct(on.summary.distanceM, truth.distanceM))).toBeLessThan(2)
  })
})

describe('processTrack — stationary jitter', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`adds under 20 m in 5 min standing still with GPS speed (seed ${seed})`, () => {
      const { trace } = syntheticRun({ seed, distanceKm: 0.001, speedMps: 0.001, stationaryS: 300 })
      expect(processTrack(trace).summary.distanceM).toBeLessThan(20)
    })
    it(`adds under 30 m in 5 min standing still without GPS speed (seed ${seed})`, () => {
      const { trace } = syntheticRun({
        seed, distanceKm: 0.001, speedMps: 0.001, stationaryS: 300, gpsSpeed: false, accuracyM: 8, noiseM: 5,
      })
      expect(processTrack(trace).summary.distanceM).toBeLessThan(30)
    })
  }
})

describe('processTrack — elevation and sensors', () => {
  it('measures a hill from GPS altitude and prefers the barometer when present', () => {
    const gpsOnly = syntheticRun({ seed: 8, distanceKm: 4, climbM: 20, altitudeNoiseM: 3 })
    const gps = processTrack(gpsOnly.trace).summary
    expect(gps.elevationSource).toBe('gps')
    expect(gps.elevationGainM ?? 0).toBeGreaterThan(gpsOnly.truth.elevationGainM * 0.7)
    expect(gps.elevationGainM ?? 0).toBeLessThan(gpsOnly.truth.elevationGainM * 1.5)

    const withBaro = syntheticRun({ seed: 8, distanceKm: 4, climbM: 20, altitudeNoiseM: 3, baroNoiseM: 0.2 })
    const baro = processTrack(withBaro.trace).summary
    expect(baro.elevationSource).toBe('baro')
    expect(Math.abs(((baro.elevationGainM ?? 0) - withBaro.truth.elevationGainM) / withBaro.truth.elevationGainM)).toBeLessThan(0.15)
  })

  it('averages heart rate per split and overall', () => {
    const { trace } = syntheticRun({ seed: 2, distanceKm: 2, heartRateBpm: 150 })
    const result = processTrack(trace)
    expect(result.summary.avgHeartRateBpm ?? 0).toBeCloseTo(150, 0)
    expect(result.summary.maxHeartRateBpm ?? 0).toBeGreaterThan(150)
    expect(result.splits[0].avgHeartRateBpm ?? 0).toBeCloseTo(150, 0)
  })
})

describe('createTrackProcessor — live state', () => {
  it('shows the same distance, moving time and splits live as when saved', () => {
    const { trace } = syntheticRun({ seed: 11, distanceKm: 3, stops: [{ fromS: 400, toS: 460 }] })
    const live = createTrackProcessor()
    let last = live.snapshot(0)
    for (const fix of trace.fixes) {
      live.pushFix(fix)
      last = live.snapshot(fix.tMs)
    }
    const endMs = trace.endMs ?? 0
    last = live.snapshot(endMs)
    const saved = live.finish(endMs)
    const batch = processTrack(trace)
    expect(last.distanceM).toBe(saved.summary.distanceM)
    expect(last.movingMs).toBe(saved.summary.movingMs)
    expect(saved.summary.distanceM).toBe(batch.summary.distanceM)
    expect(saved.summary.movingMs).toBe(batch.summary.movingMs)
    expect(last.completedSplits).toEqual(saved.splits.filter(s => !s.isPartial))
    expect(saved.splits).toEqual(batch.splits)
  })

  it('reports current pace from GPS speed, none while paused, and derived pace without GPS speed', () => {
    const p = createTrackProcessor()
    for (let s = 0; s <= 60; s++) p.pushFix(fixAt(s, s * 3.33))
    expect(p.snapshot(60_000).currentPaceSPerKm ?? 0).toBeCloseTo(1000 / 3, -1)
    p.pause(60_500)
    const paused = p.snapshot(61_000)
    expect(paused.paused).toBe(true)
    expect(paused.currentPaceSPerKm).toBeNull()

    const web = createTrackProcessor()
    for (let s = 0; s <= 60; s++) web.pushFix(fixAt(s, s * 3.33, { speedMps: undefined }))
    const pace = web.snapshot(60_000).currentPaceSPerKm ?? 0
    expect(pace).toBeGreaterThan(280)
    expect(pace).toBeLessThan(330)
  })

  it('reports the GPS signal state', () => {
    const cfg = trackConfig()
    expect(gpsSignalState({ nowMs: 0, lastFixMs: null, recentAccuracyM: [], everReady: false }, cfg)).toBe('searching')
    expect(gpsSignalState({ nowMs: 5000, lastFixMs: 4000, recentAccuracyM: [40], everReady: false }, cfg)).toBe('weak')
    expect(gpsSignalState({ nowMs: 5000, lastFixMs: 4000, recentAccuracyM: [8, 6, 5], everReady: true }, cfg)).toBe('ready')
    expect(gpsSignalState({ nowMs: 5000, lastFixMs: 4000, recentAccuracyM: [8, 26, 5], everReady: true }, cfg)).toBe('weak')
    expect(gpsSignalState({ nowMs: 30_000, lastFixMs: 4000, recentAccuracyM: [5, 5, 5], everReady: true }, cfg)).toBe('lost')
    expect(gpsSignalState({ nowMs: 5000, lastFixMs: 4000, recentAccuracyM: [900], everReady: false }, cfg)).toBe('searching')

    const p = createTrackProcessor()
    for (let s = 0; s < 3; s++) p.pushFix(fixAt(s, s * 3))
    expect(p.snapshot(2500).signal).toBe('ready')
  })

  it('ignores pushes after finishing', () => {
    const p = createTrackProcessor()
    p.pushFix(fixAt(0, 0))
    const first = p.finish(1000)
    expect(p.pushFix(fixAt(2, 10))).toBe('invalid')
    expect(p.finish(5000)).toBe(first)
  })
})

describe('detectApproximateLocation', () => {
  it('flags approximate or desktop location', () => {
    expect(detectApproximateLocation([{ tMs: 1000, accM: 1500 }])).toBe(true)
    expect(detectApproximateLocation([{ tMs: 1000, accM: 300 }, { tMs: 61_000, accM: 250 }])).toBe(true)
    expect(detectApproximateLocation([{ tMs: 1000, accM: 300 }, { tMs: 30_000, accM: 250 }])).toBe(false)
    expect(detectApproximateLocation([{ tMs: 1000, accM: 300 }, { tMs: 61_000, accM: 12 }])).toBe(false)
    expect(detectApproximateLocation([])).toBe(false)
  })
})

describe('processTrack — robustness', () => {
  it('handles an empty trace', () => {
    const empty: RawTrace = { fixes: [], endMs: 60_000 }
    const result = processTrack(empty)
    expect(result.summary.distanceM).toBe(0)
    expect(result.summary.movingMs).toBe(0)
    expect(result.summary.hasRoute).toBe(false)
    expect(result.summary.routeBounds).toBeNull()
    expect(result.splits).toEqual([])
    expect(result.gaps).toEqual([{ startMs: 0, endMs: 60_000, reason: 'acquiring' }])
  })

  it('sorts unordered input fixes before processing', () => {
    const trace = straightLine(500, 3)
    const shuffled: RawTrace = { ...trace, fixes: [...trace.fixes].reverse() }
    expect(processTrack(shuffled).summary.distanceM).toBe(processTrack(trace).summary.distanceM)
  })
})
