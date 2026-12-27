import { describe, expect, it } from 'vitest'
import { sampleRun } from '../snapshot/testRuns'
import { fakeCanvas } from '../snapshot/fakeCanvas'
import type { MapCapture } from '../snapshot/mapCapture'
import { formatClock, formatRunDateTime, routeGeometry, sourceLabel } from '../detail/runDetailModel'
import { buildRouteReplay } from '../detail/routeReplay'
import {
  DEFAULT_REPLAY_CLIP_PARTS, REPLAY_CLIP_FPS, REPLAY_CLIP_HEIGHT, REPLAY_CLIP_MAP_HEIGHT,
  REPLAY_CLIP_PART_IDS, REPLAY_CLIP_PART_OPTIONS, REPLAY_CLIP_SUMMARY_MS, REPLAY_CLIP_WIDTH,
  buildReplayClipModel, formatReplayClipDistance, formatReplayClipDuration, formatReplayClipElevation,
  formatReplayClipPace, normalizeReplayClipParts, projectMapPoint, replayClipDurationMs, replayClipFileName,
  replayClipFrameAt, replayClipFrameAtMovingTime, replayClipTotalDurationMs,
  type ReplayClipModel, type ReplayClipParts,
} from './replayClipModel'
import {
  REPLAY_CLIP_THEMES, clipTheme, drawReplayClip, layoutReplayClip, layoutReplaySummary,
} from './replayClipRender'

function clipFixture(
  km = 3.2,
  dark = true,
  units: 'metric' | 'imperial' = 'metric',
  parts?: Partial<ReplayClipParts>,
) {
  const run = sampleRun(km)
  const geometry = routeGeometry(run.processed.points)
  if (!geometry) throw new Error('expected route geometry')
  const replay = buildRouteReplay(run.processed, geometry.lineIndices)
  if (!replay) throw new Error('expected route replay')
  const model = buildReplayClipModel({
    activity: run.activity, processed: run.processed, replay, units, dark, speed: 4, parts,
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
  it('gives a 1080×1920 30 fps portrait clip whose replay length follows speed', () => {
    expect(REPLAY_CLIP_WIDTH).toBe(1080)
    expect(REPLAY_CLIP_HEIGHT).toBe(1920)
    expect(REPLAY_CLIP_FPS).toBe(30)
    expect(REPLAY_CLIP_MAP_HEIGHT / REPLAY_CLIP_WIDTH).toBeGreaterThan(0.9)
    expect(replayClipDurationMs(1)).toBe(30_000)
    expect(replayClipDurationMs(2)).toBe(15_000)
    expect(replayClipDurationMs(4)).toBe(7_500)
    expect(replayClipDurationMs(8)).toBe(3_750)
    expect(replayClipDurationMs(0)).toBe(7_500)
    expect(REPLAY_CLIP_SUMMARY_MS).toBe(2500)
    expect(replayClipTotalDurationMs(4)).toBe(10_000)
    expect(replayClipTotalDurationMs(8)).toBe(6_250)
    expect(replayClipTotalDurationMs(4, { ...DEFAULT_REPLAY_CLIP_PARTS, summary: false })).toBe(7_500)
    expect(formatReplayClipDuration(7_500)).toBe('7.5 s')
    expect(formatReplayClipDuration(30_000)).toBe('30 s')
    expect(formatReplayClipDuration(3_750)).toBe('3.75 s')
  })

  it('formats distance, pace and elevation in the run’s units', () => {
    expect(formatReplayClipDistance(2500, 'metric')).toBe('2.50 km')
    expect(formatReplayClipDistance(1609.344, 'imperial')).toBe('1.00 mi')
    expect(formatReplayClipPace(300, 'metric')).toBe('5:00 /km')
    expect(formatReplayClipPace(300, 'imperial')).toBe('8:03 /mi')
    expect(formatReplayClipPace(null, 'metric')).toBe('—')
    expect(formatReplayClipPace(Number.NaN, 'metric')).toBe('—')
    expect(formatReplayClipElevation(120, 'metric')).toBe('120 m')
    expect(formatReplayClipElevation(100, 'imperial')).toBe('328 ft')
  })

  it('exposes editable parts, defaults everything on and normalises stored values', () => {
    expect(REPLAY_CLIP_PART_IDS).toEqual([
      'header', 'title', 'date', 'source', 'distance', 'time', 'pace', 'progress', 'footer', 'summary', 'extras',
    ])
    expect(REPLAY_CLIP_PART_OPTIONS.map(option => option.id)).toEqual([...REPLAY_CLIP_PART_IDS])
    expect(REPLAY_CLIP_PART_OPTIONS.filter(option => option.group === 'replay').map(option => option.id))
      .toEqual(['header', 'title', 'date', 'source', 'distance', 'time', 'pace', 'progress', 'footer'])
    expect(REPLAY_CLIP_PART_OPTIONS.filter(option => option.group === 'summary').map(option => option.id))
      .toEqual(['summary', 'extras'])
    for (const id of ['header', 'footer', 'source'] as const) {
      expect(DEFAULT_REPLAY_CLIP_PARTS[id]).toBe(true)
    }
    expect(REPLAY_CLIP_PART_OPTIONS.find(option => option.id === 'header')?.label).toBe('Trakio header')
    expect(REPLAY_CLIP_PART_OPTIONS.find(option => option.id === 'footer')?.label).toBe('Made with Trakio footer')
    expect(REPLAY_CLIP_PART_OPTIONS.find(option => option.id === 'source')?.label).toBe('Recorded in browser text')
    expect(normalizeReplayClipParts(null)).toEqual(DEFAULT_REPLAY_CLIP_PARTS)
    expect(normalizeReplayClipParts('{bad json')).toEqual(DEFAULT_REPLAY_CLIP_PARTS)
    expect(normalizeReplayClipParts({ summary: false, extras: 'nope' })).toEqual({
      ...DEFAULT_REPLAY_CLIP_PARTS, summary: false,
    })
    expect(normalizeReplayClipParts(JSON.stringify({ title: false, pace: true }))).toEqual({
      ...DEFAULT_REPLAY_CLIP_PARTS, title: false,
    })
    // Older stored preferences without header/footer keep showing both.
    expect(normalizeReplayClipParts({ title: false })).toEqual({
      ...DEFAULT_REPLAY_CLIP_PARTS, title: false,
    })
    expect(normalizeReplayClipParts({ header: false, footer: false, source: false })).toEqual({
      ...DEFAULT_REPLAY_CLIP_PARTS, header: false, footer: false, source: false,
    })
    const normalized = normalizeReplayClipParts({})
    normalized.summary = false
    expect(DEFAULT_REPLAY_CLIP_PARTS.summary).toBe(true)
  })

  it('builds the model from the replay, appends the summary hold and names the file', () => {
    const { run, model } = clipFixture()
    expect(model.activityId).toBe(run.activity.id)
    expect(model.title).toBe(run.activity.title)
    expect(model.speed).toBe(4)
    expect(model.replayDurationMs).toBe(7_500)
    expect(model.summaryDurationMs).toBe(REPLAY_CLIP_SUMMARY_MS)
    expect(model.durationMs).toBe(10_000)
    expect(model.parts).toEqual(DEFAULT_REPLAY_CLIP_PARTS)
    expect(model.route?.lines.length).toBeGreaterThan(0)
    expect(model.totalDistanceM).toBeGreaterThan(3000)
    expect(model.totalMovingMs).toBeGreaterThan(0)
    expect(replayClipFileName(run.activity, 'mp4')).toMatch(/-replay\.mp4$/)
    expect(replayClipFileName(run.activity, 'png')).toMatch(/-replay\.png$/)
    expect(replayClipFileName(run.activity, '../webm')).toMatch(/-replay\.webm$/)
  })

  it('builds the activity summary metrics from selected parts', () => {
    const { run, model } = clipFixture()
    const labels = model.summaryMetrics.map(metric => metric.label)
    expect(labels).toEqual(expect.arrayContaining(['Distance', 'Moving time', 'Average pace']))
    expect(labels).toEqual(expect.arrayContaining(['Elevation gain', 'Avg heart rate', 'Max heart rate']))
    const distance = model.summaryMetrics.find(metric => metric.id === 'distance')
    expect(distance?.value).toBe(formatReplayClipDistance(run.activity.distanceM, 'metric'))
    const time = model.summaryMetrics.find(metric => metric.id === 'time')
    expect(time?.value).toBe(formatClock(run.activity.movingS))

    const { replay } = clipFixture()
    const withMore = buildReplayClipModel({
      activity: { ...run.activity, caloriesKcal: 321, avgCadenceSpm: 176 },
      processed: run.processed, replay, units: 'metric', dark: true, speed: 4,
    })
    expect(withMore?.summaryMetrics.find(metric => metric.id === 'calories')?.value).toBe('321 kcal')
    expect(withMore?.summaryMetrics.find(metric => metric.id === 'cadence')?.value).toBe('176 spm')

    const withoutExtras = clipFixture(3.2, true, 'metric', { extras: false, pace: false }).model
    expect(withoutExtras.summaryMetrics.map(metric => metric.id)).toEqual(['distance', 'time'])
    const imperial = clipFixture(3.2, true, 'imperial').model
    expect(imperial.summaryMetrics.find(metric => metric.id === 'distance')?.value).toMatch(/ mi$/)
    expect(imperial.summaryMetrics.find(metric => metric.id === 'pace')?.value).toMatch(/\/mi$/)
    expect(imperial.summaryMetrics.find(metric => metric.id === 'gain')?.value).toMatch(/ ft$/)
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
    expect(model?.durationMs).toBe(10_000)
  })

  it('shortens the clip when the end summary is hidden', () => {
    const { model } = clipFixture(3.2, true, 'metric', { summary: false })
    expect(model.summaryDurationMs).toBe(0)
    expect(model.durationMs).toBe(7_500)
    expect(model.parts.summary).toBe(false)
    const total = replayClipFrameAt(model, model.durationMs)
    expect(total.phase).toBe('replay')
    expect(total.fraction).toBe(1)
    expect(total.done).toBe(true)
  })

  it('maps real-time elapsed frames onto the replay and then the summary hold', () => {
    const { replay, model } = clipFixture()
    const start = replayClipFrameAt(model, 0)
    expect(start.phase).toBe('replay')
    expect(start.fraction).toBe(0)
    expect(start.summaryProgress).toBe(0)
    expect(start.done).toBe(false)
    expect(start.distanceLabel).toBe('0.00 km')

    const half = replayClipFrameAt(model, model.replayDurationMs / 2)
    expect(half.phase).toBe('replay')
    expect(half.fraction).toBeCloseTo(0.5, 2)
    expect(half.movingTimeMs).toBeCloseTo(replay.durationMs / 2, 0)
    expect(half.distanceM).toBeGreaterThan(0)
    expect(half.paceLabel).toMatch(/^\d+:\d{2} \/km$/)

    const replayEnd = replayClipFrameAt(model, model.replayDurationMs)
    expect(replayEnd.phase).toBe('summary')
    expect(replayEnd.fraction).toBe(1)
    expect(replayEnd.done).toBe(true)
    expect(replayEnd.summaryProgress).toBe(0)

    const midSummary = replayClipFrameAt(model, model.replayDurationMs + model.summaryDurationMs / 2)
    expect(midSummary.phase).toBe('summary')
    expect(midSummary.fraction).toBe(1)
    expect(midSummary.summaryProgress).toBeCloseTo(0.5, 3)
    expect(midSummary.distanceM).toBeCloseTo(replay.distanceM, 1)

    const end = replayClipFrameAt(model, model.durationMs)
    expect(end.phase).toBe('summary')
    expect(end.fraction).toBe(1)
    expect(end.done).toBe(true)
    expect(end.summaryProgress).toBe(1)
    expect(end.distanceM).toBeCloseTo(replay.distanceM, 1)

    const still = replayClipFrameAtMovingTime(model, replay.durationMs / 4)
    expect(still.phase).toBe('replay')
    expect(still.fraction).toBeCloseTo(0.25, 2)
    expect(still.movingTimeMs).toBeCloseTo(replay.durationMs / 4, 0)
    expect(still.elapsedMs).toBeCloseTo(model.replayDurationMs / 4, 0)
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
    expect(layout.title?.lines.length).toBeGreaterThan(0)
    expect(layout.dateY).not.toBeNull()
    expect(layout.sourceY).not.toBeNull()
    const metrics = layout.metrics!
    expect(metrics.columns.map(c => c.id)).toEqual(['distance', 'time', 'pace'])
    for (let i = 0; i < metrics.columns.length - 1; i++) {
      const col = metrics.columns[i]
      const next = metrics.columns[i + 1]
      expect(col.x + col.maxWidth).toBeLessThan(next.x)
    }
    const last = metrics.columns[metrics.columns.length - 1]
    expect(last.x + last.maxWidth).toBe(REPLAY_CLIP_WIDTH - 72)
    const progress = layout.progressY!
    expect(progress).toBeGreaterThan(metrics.valueY)
    expect(progress).toBeLessThan(layout.footerRuleY!)
    expect(layout.footerRuleY!).toBeLessThan(layout.footerY!)
    expect(layout.footerY!).toBeLessThan(layout.height)
  })

  it('reflows and hides live parts chosen by the editor', () => {
    const { model } = clipFixture(3.2, true, 'metric', {
      title: false, date: false, source: false, pace: false, progress: false,
    })
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    expect(layout.title).toBeNull()
    expect(layout.dateY).toBeNull()
    expect(layout.sourceY).toBeNull()
    expect(layout.progressY).toBeNull()
    const metrics = layout.metrics!
    expect(metrics.columns.map(c => c.id)).toEqual(['distance', 'time'])
    expect(metrics.columns[0].x + metrics.columns[0].maxWidth).toBeLessThan(metrics.columns[1].x)
    expect(metrics.columns[1].x + metrics.columns[1].maxWidth).toBe(REPLAY_CLIP_WIDTH - 72)

    const bare = clipFixture(3.2, true, 'metric', {
      distance: false, time: false, pace: false, title: false, date: false, source: false, progress: false,
    }).model
    const bareLayout = layoutReplayClip(measure.ctx, bare)
    expect(bareLayout.metrics).toBeNull()
    expect(bareLayout.title).toBeNull()
    expect(bareLayout.ruleY).not.toBeNull()
  })

  it('lays out the end-of-replay activity summary with metric columns inside the frame', () => {
    const { model } = clipFixture()
    const measure = fakeCanvas()
    const layout = layoutReplaySummary(measure.ctx, model)
    expect(layout.eyebrowY).toBeGreaterThan(128)
    expect(layout.title?.lines.length).toBeGreaterThan(0)
    expect(layout.dateY).not.toBeNull()
    expect(layout.sourceY).not.toBeNull()
    expect(layout.cells.length).toBe(model.summaryMetrics.length)
    expect(layout.cells.length).toBeGreaterThan(3)
    for (const cell of layout.cells) {
      expect(cell.x).toBeGreaterThanOrEqual(72)
      expect(cell.x + cell.maxWidth).toBeLessThanOrEqual(REPLAY_CLIP_WIDTH - 72)
      expect(cell.valueY).toBeGreaterThan(cell.labelY)
      expect(cell.valueY).toBeLessThan(layout.footerRuleY!)
      expect(cell.x + cell.maxWidth).toBeLessThanOrEqual(REPLAY_CLIP_WIDTH - 72)
    }
    // Two-column cells in the same row do not overlap.
    expect(layout.cells[0].x + layout.cells[0].maxWidth).toBeLessThan(layout.cells[1].x)
    // Rows stay above the footer.
    const last = layout.cells[layout.cells.length - 1]
    expect(last.labelY).toBeGreaterThan(layout.ruleY)
    expect(last.valueY).toBeLessThan(layout.footerRuleY!)
    expect(layout.footerRuleY!).toBeLessThan(layout.footerY!)
    expect(layout.footerY!).toBeLessThan(REPLAY_CLIP_HEIGHT)
  })

  it('omits hidden parts from the end-of-replay summary layout', () => {
    const { model } = clipFixture(3.2, true, 'metric', {
      title: false, date: false, source: false, extras: false, pace: false,
    })
    const layout = layoutReplaySummary(fakeCanvas().ctx, model)
    expect(layout.title).toBeNull()
    expect(layout.dateY).toBeNull()
    expect(layout.sourceY).toBeNull()
    expect(layout.cells.map(cell => cell.metric.id)).toEqual(['distance', 'time'])
  })

  it('draws the route-only fallback clip with the Race Roadbook ledger', () => {
    const { model } = clipFixture(3.2, true)
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.replayDurationMs / 2)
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

  it('does not draw live parts hidden by the editor', () => {
    const { run, model } = clipFixture(3.2, true, 'metric', {
      title: false, date: false, source: false, distance: false, time: false, pace: false, progress: false,
    })
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.replayDurationMs / 2)
    drawReplayClip(canvas.ctx, model, layout, frame, null)
    expect(canvas.bad).toEqual([])
    const texts = canvas.texts.map(t => t.text)
    expect(texts).not.toContain(model.title)
    expect(texts).not.toContain(formatRunDateTime(run.activity.startedAt, run.activity.timezone))
    expect(texts).not.toContain(sourceLabel(run.activity.source, run.activity.recordingPlatform))
    expect(texts).not.toContain('Distance')
    expect(texts).not.toContain('Moving time')
    expect(texts).not.toContain('Pace')
    expect(texts).not.toContain(frame.distanceLabel)
    expect(texts).toContain('Made with Trakio')
  })

  it('uses the captured map and projects the route over it when bounds are present', () => {
    const { model } = clipFixture(3.2, false)
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.replayDurationMs / 2)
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
    const frame = replayClipFrameAt(model, model.replayDurationMs / 2)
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
    expect(layout.title?.lines).toHaveLength(2)
    expect(layout.title?.lines[1].endsWith('…')).toBe(true)

    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = { ...replayClipFrameAt(model, model.replayDurationMs / 2), distanceLabel: '123.45 km' }
    drawReplayClip(canvas.ctx, longModel, layout, frame, null)
    expect(canvas.bad).toEqual([])
    const distance = canvas.texts.find(t => t.text === '123.45 km')
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(distance?.font ?? '')?.[1] ?? 0)
    expect(size).toBeGreaterThan(26)
    expect(size).toBeLessThan(88)
  })

  it('shows the activity summary at the end of the replay', () => {
    const { run, model } = clipFixture(3.2, true)
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.durationMs)
    expect(frame.phase).toBe('summary')
    drawReplayClip(canvas.ctx, model, layout, frame, null)
    expect(canvas.bad).toEqual([])
    const texts = canvas.texts.map(t => t.text)
    expect(texts).toContain('Activity summary')
    expect(texts).toContain(model.title)
    expect(texts).toContain(formatRunDateTime(run.activity.startedAt, run.activity.timezone))
    expect(texts).toContain(sourceLabel(run.activity.source, run.activity.recordingPlatform))
    for (const label of ['Distance', 'Moving time', 'Average pace', 'Elevation gain', 'Avg heart rate']) {
      expect(texts).toContain(label)
    }
    for (const metric of model.summaryMetrics) {
      expect(texts).toContain(metric.label)
      expect(texts).toContain(metric.value)
    }
    expect(texts).toContain('Made with Trakio')
    expect(texts).not.toContain('Route replay')
    // Summary card paints its own background and never draws the map image.
    expect(canvas.images).toBe(0)
  })

  it('respects hidden parts on the activity summary end card', () => {
    const { model } = clipFixture(3.2, true, 'metric', {
      title: false, date: false, source: false, extras: false, distance: false,
    })
    const layout = layoutReplayClip(fakeCanvas().ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.durationMs)
    drawReplayClip(canvas.ctx, model, layout, frame, null)
    expect(canvas.bad).toEqual([])
    const texts = canvas.texts.map(t => t.text)
    expect(texts).toContain('Activity summary')
    expect(texts).not.toContain(model.title)
    expect(texts).not.toContain(model.dateLine)
    expect(texts).not.toContain(model.sourceLine)
    expect(texts).not.toContain('Distance')
    expect(texts).not.toContain('Elevation gain')
    expect(texts).not.toContain('Avg heart rate')
    expect(texts).toContain('Moving time')
    expect(texts).toContain('Average pace')
  })

  it('hides the Trakio header, recorded-in text and Made with Trakio footer on the live replay', () => {
    const { run, model } = clipFixture(3.2, true, 'metric', {
      header: false, source: false, footer: false,
    })
    const measure = fakeCanvas()
    const layout = layoutReplayClip(measure.ctx, model)
    expect(layout.footerRuleY).toBeNull()
    expect(layout.footerY).toBeNull()
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.replayDurationMs / 2)
    drawReplayClip(canvas.ctx, model, layout, frame, null)
    expect(canvas.bad).toEqual([])
    const texts = canvas.texts.map(t => t.text)
    expect(texts).not.toContain('T')
    expect(texts).not.toContain('Trakio')
    expect(texts).not.toContain('4×')
    expect(texts).not.toContain(sourceLabel(run.activity.source, run.activity.recordingPlatform))
    expect(texts).not.toContain('Made with Trakio')
    expect(texts).not.toContain('Route replay')
    // The rest of the ledger still draws.
    expect(texts).toContain(model.title)
    expect(texts).toContain(formatRunDateTime(run.activity.startedAt, run.activity.timezone))
    expect(texts).toContain('Distance')
    expect(texts).toContain(frame.distanceLabel)
  })

  it('hides the Trakio header, recorded-in text and Made with Trakio footer on the summary card', () => {
    const { run, model } = clipFixture(3.2, true, 'metric', {
      header: false, source: false, footer: false,
    })
    const measure = fakeCanvas()
    const layout = layoutReplaySummary(measure.ctx, model)
    const withHeader = layoutReplaySummary(measure.ctx, clipFixture().model)
    expect(layout.eyebrowY).toBeLessThan(withHeader.eyebrowY)
    expect(layout.footerRuleY).toBeNull()
    expect(layout.footerY).toBeNull()
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.durationMs)
    drawReplayClip(canvas.ctx, model, layoutReplayClip(measure.ctx, model), frame, null)
    expect(canvas.bad).toEqual([])
    const texts = canvas.texts.map(t => t.text)
    expect(texts).not.toContain('T')
    expect(texts).not.toContain('Trakio')
    expect(texts).not.toContain('4×')
    expect(texts).not.toContain(sourceLabel(run.activity.source, run.activity.recordingPlatform))
    expect(texts).not.toContain('Made with Trakio')
    // Only the eyebrow remains; the right-hand footer label is gone too.
    expect(texts.filter(text => text === 'Activity summary')).toHaveLength(1)
    expect(texts).toContain(model.title)
    for (const metric of model.summaryMetrics) expect(texts).toContain(metric.value)
  })

  it('does not show a summary card when the end summary is turned off', () => {
    const { model } = clipFixture(3.2, true, 'metric', { summary: false })
    const layout = layoutReplayClip(fakeCanvas().ctx, model)
    const canvas = fakeCanvas(REPLAY_CLIP_WIDTH, REPLAY_CLIP_HEIGHT)
    const frame = replayClipFrameAt(model, model.durationMs)
    expect(frame.phase).toBe('replay')
    drawReplayClip(canvas.ctx, model, layout, frame, null)
    expect(canvas.bad).toEqual([])
    const texts = canvas.texts.map(t => t.text)
    expect(texts).not.toContain('Activity summary')
    expect(texts).toContain('Route replay')
  })
})
