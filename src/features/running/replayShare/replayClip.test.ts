import { describe, expect, it } from 'vitest'
import { sampleRun } from '../snapshot/testRuns'
import { fakeCanvas } from '../snapshot/fakeCanvas'
import type { MapCapture } from '../snapshot/mapCapture'
import { routeGeometry } from '../detail/runDetailModel'
import { buildRouteReplay } from '../detail/routeReplay'
import {
  REPLAY_CLIP_FPS, REPLAY_CLIP_HEIGHT, REPLAY_CLIP_MAP_HEIGHT, REPLAY_CLIP_WIDTH,
  buildReplayClipModel, formatReplayClipDistance, formatReplayClipDuration, formatReplayClipPace,
  projectMapPoint, replayClipDurationMs, replayClipFileName, replayClipFrameAt, replayClipFrameAtMovingTime,
  type ReplayClipModel,
} from './replayClipModel'
import { REPLAY_CLIP_THEMES, clipTheme, drawReplayClip, layoutReplayClip } from './replayClipRender'

function clipFixture(km = 3.2, dark = true, units: 'metric' | 'imperial' = 'metric') {
  const run = sampleRun(km)
  const geometry = routeGeometry(run.processed.points)
  if (!geometry) throw new Error('expected route geometry')
  const replay = buildRouteReplay(run.processed, geometry.lineIndices)
  if (!replay) throw new Error('expected route replay')
  const model = buildReplayClipModel({
    activity: run.activity, processed: run.processed, replay, units, dark, speed: 4,
  })
  if (!model) throw new Error('expected replay clip model')
  return { run, geometry, replay, model }
}

function mapBounds(model: ReplayClipModel) {
  const coords = (model.route?.lines ?? []).flat()
  const lons = coords.map(c => c[0])
  const lats = coords.map(c => c[1])
  const padLon = Math.max(0.002, (Math.max(...lons) - Math.min(...lons)) * 0.15)
  const padLat = Math.max(0.002, (Math.max(...lats) - Math.min(...lats)) * 0.15)
  return {
    west: Math.min(...lons) - padLon,
    east: Math.max(...lons) + padLon,
    south: Math.min(...lats) - padLat,
    north: Math.max(...lats) + padLat,
  }
}

describe('replay clip model', () => {
  it('gives a 1080×1920 30 fps portrait clip whose length follows replay speed', () => {
    expect(REPLAY_CLIP_WIDTH).toBe(1080)
    expect(REPLAY_CLIP_HEIGHT).toBe(1920)
    expect(REPLAY_CLIP_FPS).toBe(30)
    expect(REPLAY_CLIP_MAP_HEIGHT / REPLAY_CLIP_WIDTH).toBeGreaterThan(0.9)
    expect(replayClipDurationMs(1)).toBe(30_000)
    expect(replayClipDurationMs(2)).toBe(15_000)
    expect(replayClipDurationMs(4)).toBe(7_500)
    expect(replayClipDurationMs(8)).toBe(3_750)
    expect(replayClipDurationMs(0)).toBe(7_500)
    expect(formatReplayClipDuration(7_500)).toBe('7.5 s')
    expect(formatReplayClipDuration(30_000)).toBe('30 s')
    expect(formatReplayClipDuration(3_750)).toBe('3.75 s')
  })

  it('formats distance and pace in the run’s units', () => {
    expect(formatReplayClipDistance(2500, 'metric')).toBe('2.50 km')
    expect(formatReplayClipDistance(1609.344, 'imperial')).toBe('1.00 mi')
    expect(formatReplayClipPace(300, 'metric')).toBe('5:00 /km')
    expect(formatReplayClipPace(300, 'imperial')).toBe('8:03 /mi')
    expect(formatReplayClipPace(null, 'metric')).toBe('—')
    expect(formatReplayClipPace(Number.NaN, 'metric')).toBe('—')
  })

  it('builds the model from the replay and names the shared file', () => {
    const { run, model } = clipFixture()
    expect(model.activityId).toBe(run.activity.id)
    expect(model.title).toBe(run.activity.title)
    expect(model.speed).toBe(4)
    expect(model.durationMs).toBe(7_500)
    expect(model.route?.lines.length).toBeGreaterThan(0)
    expect(model.totalDistanceM).toBeGreaterThan(3000)
    expect(model.totalMovingMs).toBeGreaterThan(0)
    expect(replayClipFileName(run.activity, 'mp4')).toMatch(/-replay\.mp4$/)
    expect(replayClipFileName(run.activity, 'png')).toMatch(/-replay\.png$/)
    expect(replayClipFileName(run.activity, '../webm')).toMatch(/-replay\.webm$/)
  })

  it('returns null without a replay and still builds from replay samples without a processed track', () => {
    const { run, replay } = clipFixture()
    expect(buildReplayClipModel({
      activity: run.activity, processed: null, replay: null, units: 'metric', dark: true, speed: 4,
    })).toBeNull()
    const model = buildReplayClipModel({
      activity: run.activity, processed: null, replay, units: 'metric', dark: true, speed: 4,
    })
    expect(model?.route?.lines.length).toBeGreaterThan(0)
    expect(model?.durationMs).toBe(7_500)
  })

  it('maps real-time elapsed frames onto the moving replay timeline', () => {
    const { replay, model } = clipFixture()
    const start = replayClipFrameAt(model, 0)
    expect(start.fraction).toBe(0)
    expect(start.done).toBe(false)
    expect(start.distanceLabel).toBe('0.00 km')

    const half = replayClipFrameAt(model, model.durationMs / 2)
    expect(half.fraction).toBeCloseTo(0.5, 2)
    expect(half.movingTimeMs).toBeCloseTo(replay.durationMs / 2, 0)
    expect(half.distanceM).toBeGreaterThan(0)
    expect(half.paceLabel).toMatch(/^\d+:\d{2} \/km$/)

    const end = replayClipFrameAt(model, model.durationMs)
    expect(end.fraction).toBe(1)
    expect(end.done).toBe(true)
    expect(end.distanceM).toBeCloseTo(replay.distanceM, 1)

    const still = replayClipFrameAtMovingTime(model, replay.durationMs / 4)
    expect(still.fraction).toBeCloseTo(0.25, 2)
    expect(still.movingTimeMs).toBeCloseTo(replay.durationMs / 4, 0)
    expect(still.elapsedMs).toBeCloseTo(model.durationMs / 4, 0)
  })

  it('projects map points linearly from the captured viewport bounds', () => {
    expect(projectMapPoint(-0.5, 50.45, { west: -1, east: 0, south: 50, north: 51 }, 100, 200)?.x).toBe(50)
    const top = projectMapPoint(-0.5, 51, { west: -1, east: 0, south: 50, north: 51 }, 100, 200)
    const bottom = projectMapPoint(-0.5, 50, { west: -1, east: 0, south: 50, north: 51 }, 100, 200)
    expect(top?.y).toBeCloseTo(0, 6)
    expect(bottom?.y).toBeCloseTo(200, 6)
    const mid = projectMapPoint(-0.5, 50.5, { west: -1, east: 0, south: 50, north: 51 }, 100, 200)
    expect(mid?.y).toBeGreaterThan(0)
    expect(mid?.y).toBeLessThan(200)
    expect(projectMapPoint(-0.5, 50.5, { west: 0, east: 0, south: 50, north: 51 }, 100, 200)).toBeNull()
    expect(projectMapPoint(-0.5, 50.5, { west: -1, east: 0, south: 51, north: 50 }, 100, 200)).toBeNull()
    expect(projectMapPoint(-0.5, 50.5, { west: -1, east: 0, south: 50, north: 51 }, 0, 200)).toBeNull()
  })
})

describe('replay clip renderer', () => {
  it('lays out title, ledger and non-overlapping metric columns inside the portrait frame', () => {
    const { model } = clipFixture()
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    expect(layout.width).toBe(1080)
    expect(layout.height).toBe(1920)
    expect(layout.mapHeight).toBe(REPLAY_CLIP_MAP_HEIGHT)
    expect(layout.title.lines.length).toBeGreaterThan(0)
    expect(layout.metrics.columns.map(c => c.id)).toEqual(['distance', 'time', 'pace'])
    for (let i = 0; i < layout.metrics.columns.length - 1; i++) {
      const col = layout.metrics.columns[i]
      const next = layout.metrics.columns[i + 1]
      expect(col.x + col.maxWidth).toBeLessThan(next.x)
    }
    const last = layout.metrics.columns[layout.metrics.columns.length - 1]
    expect(last.x + last.maxWidth).toBe(REPLAY_CLIP_WIDTH - 72)
    const progress = layout.progressY
    expect(progress).toBeGreaterThan(layout.metrics.valueY)
    expect(progress).toBeLessThan(layout.footerRuleY)
    expect(layout.footerRuleY).toBeLessThan(layout.footerY)
    expect(layout.footerY).toBeLessThan(layout.height)
  })

  it('draws the route-only fallback clip with the Race Roadbook ledger', () => {
    const { model } = clipFixture(3.2, true)
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.durationMs / 2)
    drawReplayClip(canvas.ctx, model, layout, frame, null)
    expect(canvas.bad).toEqual([])
    expect(canvas.images).toBe(0)
    const texts = canvas.texts.map(t => t.text)
    for (const expected of ['T', 'Trakio', '4×', 'Distance', 'Moving time', 'Pace', 'Made with Trakio', 'Route replay']) {
      expect(texts).toContain(expected)
    }
    expect(texts).toContain(frame.distanceLabel)
    expect(texts).toContain(frame.timeLabel)
    expect(texts).toContain(frame.paceLabel)
    const footer = canvas.texts.find(t => t.text === 'Made with Trakio')
    expect(footer?.color).toBe(REPLAY_CLIP_THEMES.dark.accent)
  })

  it('uses the captured map and projects the route over it when bounds are present', () => {
    const { model } = clipFixture(3.2, false)
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.durationMs / 2)
    const map: MapCapture = {
      image: {} as HTMLCanvasElement,
      attribution: '© Test tiles',
      bounds: mapBounds(model),
    }
    drawReplayClip(canvas.ctx, model, layout, frame, map)
    expect(canvas.bad).toEqual([])
    expect(canvas.images).toBe(1)
    const footer = canvas.texts.find(t => t.text === 'Made with Trakio')
    expect(footer?.color).toBe(REPLAY_CLIP_THEMES.light.accent)
    expect(clipTheme(false).bg).toBe('#F2F5EE')
  })

  it('falls back to the route diagram when the capture has no usable bounds', () => {
    const { model } = clipFixture(3.2, true)
    const layout = layoutReplayClip(fakeCanvas().ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.durationMs / 2)
    const map: MapCapture = { image: {} as HTMLCanvasElement, attribution: '© Test tiles' }
    drawReplayClip(canvas.ctx, model, layout, frame, map)
    expect(canvas.bad).toEqual([])
    expect(canvas.images).toBe(0)
    expect(canvas.texts.some(t => t.text === 'Route replay')).toBe(true)
  })

  it('shrinks long metric values and keeps titles to two lines', () => {
    const { model } = clipFixture()
    const longModel: ReplayClipModel = {
      ...model,
      title: 'An extremely long run title that keeps going and going through the city and back again',
    }
    const layout = layoutReplayClip(fakeCanvas().ctx, longModel)
    expect(layout.title.lines).toHaveLength(2)
    expect(layout.title.lines[1].endsWith('…')).toBe(true)

    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = { ...replayClipFrameAt(model, model.durationMs / 2), distanceLabel: '123.45 km' }
    drawReplayClip(canvas.ctx, longModel, layout, frame, null)
    expect(canvas.bad).toEqual([])
    const distance = canvas.texts.find(t => t.text === '123.45 km')
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(distance?.font ?? '')?.[1] ?? 0)
    expect(size).toBeGreaterThan(26)
    expect(size).toBeLessThan(88)
  })
})
