import { mergeIntervals, overlapMs } from '../../../lib/running/trackProcessing'
import type { ProcessedTrack } from '../../../lib/running/trackTypes'

// ─── Route replay (pure) ──────────────────────────────────────────────────────
// Turns the processed track into a moving-time timeline for the route replay.
// Uses the same simplified point indices as the drawn route, so the marker and
// travelled line stay exactly on the visible path. Pauses and GPS gaps are
// collapsed out of the timeline; the marker never draws across a gap.

export interface ReplaySample {
  /** Moving time from the first sample, ms. */
  atMs: number
  /** Original elapsed time from the first recorded fix, ms. */
  tMs: number
  lat: number
  lon: number
  /** Distance covered since the first sample, m. */
  distanceM: number
  segment: number
}

export interface ReplaySegment {
  /** Inclusive start index in `samples`. */
  start: number
  /** Exclusive end index in `samples`. */
  end: number
}

export interface RouteReplay {
  samples: ReplaySample[]
  segments: ReplaySegment[]
  /** Moving duration of the replayed route, ms. */
  durationMs: number
  /** Distance covered between the first and last sample, m. */
  distanceM: number
  /** Pauses and GPS gaps omitted from the timeline, ms. */
  skippedMs: number
}

export interface ReplayFrame {
  /** Clamped moving-timeline position, ms. */
  timeMs: number
  lat: number
  lon: number
  distanceM: number
  segment: number
  /** Index of the sample at or before this frame. */
  sampleIndex: number
  done: boolean
}

/** [lon, lat] lines travelled so far, plus the marker position ([lon, lat]). */
export interface ReplayProgress {
  lines: [number, number][][]
  position: [number, number] | null
}

function lerp(a: number, b: number, fraction: number): number {
  return a + (b - a) * fraction
}

/**
 * Builds the replay from the processed track and the point indices used by the
 * route geometry. Returns null when there is no drawable route with positive
 * moving duration.
 */
export function buildRouteReplay(
  processed: ProcessedTrack,
  lineIndices: readonly (readonly number[])[],
): RouteReplay | null {
  const points = processed.points
  if (points.length < 2) return null
  const lines = lineIndices.filter(segment => segment.length >= 2)
  if (lines.length === 0) return null

  const firstPoint = points[lines[0][0]]
  if (!firstPoint) return null
  const baseT = firstPoint.tMs
  const excluded = mergeIntervals([...processed.pauses, ...processed.gaps])
  const moveTime = (tMs: number) => Math.max(0, tMs - baseT - overlapMs(excluded, baseT, tMs))

  const samples: ReplaySample[] = []
  const segments: ReplaySegment[] = []
  let firstDistance: number | null = null

  for (const indices of lines) {
    const start = samples.length
    for (const index of indices) {
      const point = points[index]
      if (!point) continue
      if (firstDistance === null) firstDistance = point.distanceM
      samples.push({
        atMs: moveTime(point.tMs),
        tMs: point.tMs,
        lat: point.lat,
        lon: point.lon,
        distanceM: Math.max(0, point.distanceM - firstDistance),
        segment: point.segment,
      })
    }
    if (samples.length - start >= 2) {
      segments.push({ start, end: samples.length })
    } else {
      samples.length = start
    }
  }

  if (samples.length < 2 || segments.length === 0) return null
  const last = samples[samples.length - 1]
  const durationMs = last.atMs
  if (!(durationMs > 0)) return null
  const elapsedSpanMs = Math.max(0, last.tMs - samples[0].tMs)
  return {
    samples,
    segments,
    durationMs,
    distanceM: last.distanceM,
    skippedMs: Math.max(0, elapsedSpanMs - durationMs),
  }
}

/** Position and progress on the route at a moving-timeline time. */
export function replayFrameAt(replay: RouteReplay, timeMs: number): ReplayFrame {
  const samples = replay.samples
  const first = samples[0]
  const last = samples[samples.length - 1]
  const t = Number.isFinite(timeMs) ? Math.max(0, Math.min(replay.durationMs, timeMs)) : 0

  if (t <= 0) {
    return { timeMs: t, lat: first.lat, lon: first.lon, distanceM: first.distanceM, segment: first.segment, sampleIndex: 0, done: replay.durationMs === 0 }
  }
  if (t >= replay.durationMs) {
    return {
      timeMs: t,
      lat: last.lat,
      lon: last.lon,
      distanceM: last.distanceM,
      segment: last.segment,
      sampleIndex: samples.length - 1,
      done: true,
    }
  }

  // Rightmost sample whose timeline time is at or before t.
  let lo = 0
  let hi = samples.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (samples[mid].atMs <= t) lo = mid
    else hi = mid - 1
  }
  const a = samples[lo]
  const b = samples[lo + 1]
  if (b && a.segment === b.segment && b.atMs > a.atMs) {
    const fraction = (t - a.atMs) / (b.atMs - a.atMs)
    return {
      timeMs: t,
      lat: lerp(a.lat, b.lat, fraction),
      lon: lerp(a.lon, b.lon, fraction),
      distanceM: lerp(a.distanceM, b.distanceM, fraction),
      segment: a.segment,
      sampleIndex: lo,
      done: false,
    }
  }
  // At a segment boundary separated by time, hold the previous segment until the next fix.
  return {
    timeMs: t,
    lat: a.lat,
    lon: a.lon,
    distanceM: a.distanceM,
    segment: a.segment,
    sampleIndex: lo,
    done: false,
  }
}

// ─── Replay clock (pure) ─────────────────────────────────────────────────────

/** Full-route playback duration at 1×, ms. */
export const REPLAY_BASE_MS = 30_000
/** Reduced-motion mode repaints the marker at most this often, ms. */
export const REPLAY_REDUCED_BUCKET_MS = 250

/** Moving-time ms per real-time ms at the given playback speed. */
export function replayRate(durationMs: number, speed: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || !Number.isFinite(speed) || speed <= 0) return 0
  return durationMs / (REPLAY_BASE_MS / speed)
}

export interface ReplayClockAdvance {
  timeMs: number
  done: boolean
}

/**
 * Advances the moving-time clock by one animation frame. Delta is clamped to
 * 100 ms so returning from a hidden tab does not jump to the end.
 */
export function advanceReplayClock(currentMs: number, deltaMs: number, rate: number, durationMs: number): ReplayClockAdvance {
  const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0
  const base = Number.isFinite(currentMs) ? Math.min(safeDuration, Math.max(0, currentMs)) : 0
  const delta = Number.isFinite(deltaMs) ? Math.min(Math.max(deltaMs, 0), 100) : 0
  const safeRate = Number.isFinite(rate) ? Math.max(0, rate) : 0
  const timeMs = Math.min(safeDuration, base + delta * safeRate)
  return { timeMs, done: timeMs >= safeDuration }
}

/** Bucket index used to throttle repaints under reduced motion. */
export function replayPaintBucket(timeMs: number): number {
  return Math.floor(timeMs / REPLAY_REDUCED_BUCKET_MS)
}

/** Whether a clock update should repaint the SVG/map marker. */
export function shouldPaintReplayFrame(timeMs: number, reduced: boolean, paintedBucket: number, done: boolean): boolean {
  return !reduced || done || replayPaintBucket(timeMs) !== paintedBucket
}

/** Traveled [lon, lat] lines for the current frame. Segments are never joined across gaps. */
export function replayTraveledLines(replay: RouteReplay, frame: ReplayFrame): [number, number][][] {
  const lines: [number, number][][] = []
  const samples = replay.samples
  for (const segment of replay.segments) {
    if (segment.start > frame.sampleIndex) break
    if (segment.end - 1 < frame.sampleIndex) {
      const coords = samples.slice(segment.start, segment.end).map(s => [s.lon, s.lat] as [number, number])
      if (coords.length >= 2) lines.push(coords)
      continue
    }
    const coords = samples.slice(segment.start, frame.sampleIndex + 1).map(s => [s.lon, s.lat] as [number, number])
    const current = samples[frame.sampleIndex]
    if (current && (frame.lon !== current.lon || frame.lat !== current.lat)) coords.push([frame.lon, frame.lat])
    if (coords.length >= 2) lines.push(coords)
    break
  }
  return lines
}

/** Builds the combined progress object consumed by the map and SVG route. */
export function replayProgress(replay: RouteReplay, frame: ReplayFrame): ReplayProgress {
  return {
    lines: replayTraveledLines(replay, frame),
    position: [frame.lon, frame.lat],
  }
}
