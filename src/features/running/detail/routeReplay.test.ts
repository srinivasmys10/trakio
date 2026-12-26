import { describe, expect, it } from 'vitest'
import { syntheticRun } from '../../../lib/running/__fixtures__/syntheticTraces'
import { buildActivityStream, streamToRawTrace } from '../../../lib/running/streamCodec'
import { processTrack } from '../../../lib/running/trackProcessing'
import { routeGeometry } from './runDetailModel'
import {
  advanceReplayClock, buildRouteReplay, REPLAY_BASE_MS, replayFrameAt, replayPaintBucket, replayProgress,
  replayRate, replayTraveledLines, shouldPaintReplayFrame, type RouteReplay,
} from './routeReplay'

function setup(options: Parameters<typeof syntheticRun>[0] = {}) {
  const { trace } = syntheticRun({ seed: 5, distanceKm: 2, climbM: 0, ...options })
  const stream = buildActivityStream(trace, processTrack(trace), { source: 'phone', platform: 'android', provider: 'fused' })
  const processed = processTrack(streamToRawTrace(stream))
  const geometry = routeGeometry(processed.points)
  if (!geometry) throw new Error('expected route geometry')
  const replay = buildRouteReplay(processed, geometry.lineIndices)
  if (!replay) throw new Error('expected route replay')
  return { processed, geometry, replay }
}

function frameAt(replay: RouteReplay, timeMs: number) {
  return replayFrameAt(replay, timeMs)
}

describe('buildRouteReplay', () => {
  it('builds a moving-time replay from the same simplified route points as the map', () => {
    const { processed, geometry, replay } = setup()
    expect(replay.segments).toHaveLength(1)
    expect(replay.durationMs).toBeGreaterThan(0)
    expect(replay.distanceM).toBeGreaterThan(1000)
    const rendered = geometry.lineIndices[0]
    expect(replay.samples).toHaveLength(rendered.length)
    replay.samples.forEach((sample, i) => {
      const point = processed.points[rendered[i]]
      expect(sample.lat).toBe(point.lat)
      expect(sample.lon).toBe(point.lon)
      expect(sample.tMs).toBe(point.tMs)
      expect(sample.atMs).toBeGreaterThanOrEqual(0)
      expect(sample.segment).toBe(point.segment)
    })
    const last = replay.samples[replay.samples.length - 1]
    expect(replay.durationMs).toBe(last.atMs)
    expect(replay.distanceM).toBe(last.distanceM)
  })

  it('splits replay samples at GPS gaps without bridging them', () => {
    const { geometry, replay } = setup({ dropouts: [{ fromS: 200, toS: 250 }] })
    expect(geometry.lineIndices.length).toBeGreaterThanOrEqual(2)
    expect(replay.segments.length).toBe(geometry.lineIndices.length)
    for (const segment of replay.segments) {
      const samples = replay.samples.slice(segment.start, segment.end)
      expect(samples.length).toBeGreaterThanOrEqual(2)
      expect(new Set(samples.map(s => s.segment)).size).toBe(1)
    }
  })

  it('collapses pauses and signal gaps out of the timeline', () => {
    const plain = setup({ dropouts: [] }).replay
    const withPause = setup({ manualPauses: [{ fromS: 100, toS: 130 }] }).replay
    expect(plain.skippedMs).toBe(0)
    expect(withPause.skippedMs).toBeGreaterThanOrEqual(25_000)
    // Moving time is unchanged by a pause; the pause only increases skipped time.
    expect(Math.abs(withPause.durationMs - plain.durationMs)).toBeLessThan(5000)
    const withGap = setup({ dropouts: [{ fromS: 200, toS: 250 }] })
    expect(withGap.replay.skippedMs).toBeGreaterThan(0)
    expect(withGap.replay.durationMs).toBeLessThan(plain.durationMs)
  })

  it('returns null without a drawable route or positive moving time', () => {
    const { processed, geometry } = setup()
    expect(buildRouteReplay(processed, [])).toBeNull()
    expect(buildRouteReplay(processed, geometry.lineIndices.map(line => line.slice(0, 1)))).toBeNull()
    const stopped = { ...processed, points: processed.points.map(point => ({ ...point, tMs: 0 })) }
    expect(buildRouteReplay(stopped, geometry.lineIndices)).toBeNull()
    const empty = { ...processed, points: [] }
    expect(buildRouteReplay(empty, geometry.lineIndices)).toBeNull()
  })
})

describe('replay frames', () => {
  it('interpolates between samples and clamps to the timeline ends', () => {
    const { replay } = setup()
    const first = frameAt(replay, 0)
    expect(first).toMatchObject({ timeMs: 0, sampleIndex: 0, done: false })
    expect(first.lat).toBe(replay.samples[0].lat)
    expect(first.lon).toBe(replay.samples[0].lon)

    const t = (replay.samples[0].atMs + replay.samples[1].atMs) / 2
    const mid = frameAt(replay, t)
    const a = replay.samples[0]
    const b = replay.samples[1]
    expect(mid.sampleIndex).toBe(0)
    expect(mid.lat).toBeCloseTo((a.lat + b.lat) / 2, 10)
    expect(mid.lon).toBeCloseTo((a.lon + b.lon) / 2, 10)
    expect(mid.distanceM).toBeCloseTo((a.distanceM + b.distanceM) / 2, 10)
    expect(mid.done).toBe(false)

    const end = frameAt(replay, replay.durationMs + 5000)
    expect(end.timeMs).toBe(replay.durationMs)
    expect(end.done).toBe(true)
    expect(end.sampleIndex).toBe(replay.samples.length - 1)
    expect(end.lat).toBe(replay.samples[replay.samples.length - 1].lat)

    expect(frameAt(replay, -100).timeMs).toBe(0)
    expect(frameAt(replay, Number.NaN).timeMs).toBe(0)
  })

  it('draws only travelled lines and jumps to the next segment across a gap', () => {
    const { geometry, replay } = setup({ dropouts: [{ fromS: 200, toS: 250 }] })
    const second = replay.segments[1]
    const boundary = replay.samples[second.start]

    const before = frameAt(replay, Math.max(0, boundary.atMs - 1))
    expect(before.sampleIndex).toBeLessThan(second.start)
    expect(before.segment).toBe(replay.samples[before.sampleIndex].segment)
    const beforeLines = replayTraveledLines(replay, before)
    expect(beforeLines).toHaveLength(1)
    expect(beforeLines[0].length).toBeLessThanOrEqual(geometry.lineIndices[0].length + 1)
    // The marker stays on the first segment, not interpolated across the gap.
    const beforeLine = beforeLines[0]
    expect(beforeLine[beforeLine.length - 1]).toEqual([before.lon, before.lat])
    expect([before.lon, before.lat]).not.toEqual([boundary.lon, boundary.lat])

    const after = frameAt(replay, boundary.atMs)
    expect(after.sampleIndex).toBe(second.start)
    expect(after.lat).toBe(boundary.lat)
    expect(after.lon).toBe(boundary.lon)
    const atBoundaryLines = replayTraveledLines(replay, after)
    // Only the completed first segment is drawn at the jump; nothing bridges the gap.
    expect(atBoundaryLines).toHaveLength(1)
    expect(atBoundaryLines[0]).toEqual(replay.samples.slice(replay.segments[0].start, replay.segments[0].end).map(s => [s.lon, s.lat]))

    const next = replay.samples[second.start + 1]
    if (next && next.atMs > boundary.atMs) {
      const into = frameAt(replay, boundary.atMs + (next.atMs - boundary.atMs) / 2)
      const afterLines = replayTraveledLines(replay, into)
      expect(afterLines).toHaveLength(2)
      // The second line starts at the first fix after the gap and never joins the first segment.
      expect(afterLines[1][0]).toEqual([boundary.lon, boundary.lat])
      expect(afterLines[1][afterLines[1].length - 1]).toEqual([into.lon, into.lat])
    }
  })

  it('adds the interpolated marker point to the travelled line', () => {
    const { replay } = setup()
    const t = (replay.samples[0].atMs + replay.samples[1].atMs) / 2
    const frame = frameAt(replay, t)
    const progress = replayProgress(replay, frame)
    expect(progress.position).toEqual([frame.lon, frame.lat])
    expect(progress.lines).toHaveLength(1)
    const line = progress.lines[0]
    expect(line.length).toBe(2)
    expect(line[0]).toEqual([replay.samples[0].lon, replay.samples[0].lat])
    expect(line[line.length - 1]).toEqual(progress.position)
  })
})

describe('replay clock helpers', () => {
  it('scales playback so 1× takes about 30 seconds regardless of route duration', () => {
    expect(REPLAY_BASE_MS).toBe(30_000)
    expect(replayRate(120_000, 1)).toBe(4)
    expect(replayRate(120_000, 2)).toBe(8)
    expect(replayRate(120_000, 4)).toBe(16)
    expect(replayRate(0, 1)).toBe(0)
    expect(replayRate(120_000, 0)).toBe(0)
    expect(replayRate(Number.NaN, 1)).toBe(0)
  })

  it('advances by clamped deltas and stops at the route end', () => {
    const rate = replayRate(120_000, 1)
    expect(advanceReplayClock(0, 16, rate, 120_000)).toEqual({ timeMs: 64, done: false })
    // Hidden tabs can return with huge frame gaps; they are clamped to 100 ms.
    expect(advanceReplayClock(0, 10_000, rate, 120_000)).toEqual({ timeMs: 400, done: false })
    expect(advanceReplayClock(100, -50, rate, 120_000)).toEqual({ timeMs: 100, done: false })
    expect(advanceReplayClock(100, Number.NaN, rate, 120_000)).toEqual({ timeMs: 100, done: false })
    expect(advanceReplayClock(119_900, 100, rate, 120_000)).toEqual({ timeMs: 120_000, done: true })
    expect(advanceReplayClock(120_000, 100, rate, 120_000)).toEqual({ timeMs: 120_000, done: true })
  })

  it('throttles reduced-motion repaints to buckets without going stale at the end', () => {
    expect(replayPaintBucket(0)).toBe(0)
    expect(replayPaintBucket(249)).toBe(0)
    expect(replayPaintBucket(250)).toBe(1)
    expect(shouldPaintReplayFrame(100, true, 0, false)).toBe(false)
    expect(shouldPaintReplayFrame(300, true, 1, false)).toBe(false)
    expect(shouldPaintReplayFrame(250, true, 0, false)).toBe(true)
    expect(shouldPaintReplayFrame(120_000, true, 479, true)).toBe(true)
    expect(shouldPaintReplayFrame(100, false, 0, false)).toBe(true)
  })
})
