import { projectRoutePoint } from '../detail/runDetailModel'
import type { MapCapture } from '../snapshot/mapCapture'
import { wrapText, type SnapshotCtx } from '../snapshot/renderSnapshot'
import {
  REPLAY_CLIP_HEIGHT, REPLAY_CLIP_MAP_HEIGHT, REPLAY_CLIP_PADDING, REPLAY_CLIP_WIDTH,
  projectMapPoint, type MapBounds, type ReplayClipFrame, type ReplayClipModel,
} from './replayClipModel'

// ─── Race Roadbook replay clip renderer (Canvas 2D) ──────────────────────────
// 1080×1920 portrait frame: a full-bleed map/route band with the travelling
// route and marker, then a Chalk & Cobalt ledger with live distance, moving
// time and pace. Pure canvas drawing so it runs in browsers, WebViews and tests.

export interface ReplayClipTheme {
  name: 'light' | 'dark'
  bg: string
  ink: string
  secondary: string
  muted: string
  accent: string
  onAccent: string
  track: string
  flare: string
  rule: string
  mapBase: string
  mapGrid: string
  casing: string
  routeMuted: string
  scrim: string
}

export const REPLAY_CLIP_THEMES: Record<'light' | 'dark', ReplayClipTheme> = {
  dark: {
    name: 'dark',
    bg: '#0A1210',
    ink: '#EEF3EC',
    secondary: '#C3CEC7',
    muted: '#9AABA2',
    accent: '#7890FF',
    onAccent: '#08110E',
    track: '#4BC58C',
    flare: '#FF7A5A',
    rule: 'rgba(238,243,236,0.16)',
    mapBase: '#111C18',
    mapGrid: 'rgba(238,243,236,0.08)',
    casing: '#0A1210',
    routeMuted: 'rgba(120,144,255,0.35)',
    scrim: 'rgba(10,18,16,0.80)',
  },
  light: {
    name: 'light',
    bg: '#F2F5EE',
    ink: '#0D1714',
    secondary: '#35443D',
    muted: '#52605A',
    accent: '#2451FF',
    onAccent: '#FFFFFF',
    track: '#1B8A5A',
    flare: '#FF5C35',
    rule: 'rgba(13,23,20,0.16)',
    mapBase: '#E7ECE4',
    mapGrid: 'rgba(13,23,20,0.08)',
    casing: '#FAFBF8',
    routeMuted: 'rgba(36,81,255,0.32)',
    scrim: 'rgba(10,18,16,0.78)',
  },
}

export const REPLAY_CLIP_FONTS = {
  display: "'Anybody', 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif",
  body: "'Instrument Sans', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif",
}

export function clipFont(weight: number, size: number, family: string): string {
  return `${weight} ${size}px ${family}`
}

export function clipTheme(dark: boolean): ReplayClipTheme {
  return dark ? REPLAY_CLIP_THEMES.dark : REPLAY_CLIP_THEMES.light
}

const W = REPLAY_CLIP_WIDTH
const H = REPLAY_CLIP_HEIGHT
const MAP_H = REPLAY_CLIP_MAP_HEIGHT
const PAD = REPLAY_CLIP_PADDING
const INNER = W - PAD * 2
const TOP_BAR_H = 128
const TITLE_SIZE = 60
const TITLE_LINE = 66
const VALUE_Y_OFFSET = 140
const TIME_X = 500
const PACE_X = 756

export interface ReplayClipMetricColumn {
  id: 'distance' | 'time' | 'pace'
  label: string
  x: number
  /** Largest width the value may use before the font is scaled down. */
  maxWidth: number
  size: number
}

export interface ReplayClipLayout {
  width: number
  height: number
  mapHeight: number
  title: { lines: string[]; firstBaseline: number; size: number; lineHeight: number }
  dateY: number
  sourceY: number
  ruleY: number
  metrics: { labelY: number; valueY: number; columns: ReplayClipMetricColumn[] }
  progressY: number
  footerRuleY: number
  footerY: number
}

export function layoutReplayClip(ctx: SnapshotCtx, model: ReplayClipModel): ReplayClipLayout {
  ctx.font = clipFont(800, TITLE_SIZE, REPLAY_CLIP_FONTS.display)
  const titleLines = wrapText(ctx, model.title.trim() || 'Run', INNER, 2)
  const firstBaseline = MAP_H + 86
  const lastTitleBaseline = firstBaseline + Math.max(0, titleLines.length - 1) * TITLE_LINE
  const dateY = lastTitleBaseline + 54
  const sourceY = dateY + 40
  const ruleY = sourceY + 36
  const metricsTop = ruleY + 54
  return {
    width: W,
    height: H,
    mapHeight: MAP_H,
    title: { lines: titleLines, firstBaseline, size: TITLE_SIZE, lineHeight: TITLE_LINE },
    dateY,
    sourceY,
    ruleY,
    metrics: {
      labelY: metricsTop + 28,
      valueY: metricsTop + VALUE_Y_OFFSET,
      columns: [
        { id: 'distance', label: 'Distance', x: PAD, maxWidth: TIME_X - PAD - 18, size: 88 },
        { id: 'time', label: 'Moving time', x: TIME_X, maxWidth: PACE_X - TIME_X - 18, size: 52 },
        { id: 'pace', label: 'Pace', x: PACE_X, maxWidth: W - PAD - PACE_X, size: 46 },
      ],
    },
    progressY: 1704,
    footerRuleY: 1788,
    footerY: 1844,
  }
}

function clipText(
  ctx: SnapshotCtx,
  value: string,
  x: number,
  y: number,
  style: { font: string; color: string; align?: CanvasTextAlign },
): void {
  ctx.font = style.font
  ctx.fillStyle = style.color
  ctx.textAlign = style.align ?? 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(value, x, y)
}

function roundRect(ctx: SnapshotCtx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function strokePath(ctx: SnapshotCtx, points: { x: number; y: number }[], width: number, color: string): void {
  if (points.length < 2) return
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y)
    else ctx.lineTo(point.x, point.y)
  })
  ctx.stroke()
}

function drawDot(ctx: SnapshotCtx, x: number, y: number, radius: number, fill: string, stroke: string, strokeWidth: number): void {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = stroke
  ctx.lineWidth = strokeWidth
  ctx.stroke()
}

function clipMapBand(ctx: SnapshotCtx): void {
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(W, 0)
  ctx.lineTo(W, MAP_H)
  ctx.lineTo(0, MAP_H)
  ctx.closePath()
  ctx.clip()
}

function drawGrid(ctx: SnapshotCtx, theme: ReplayClipTheme): void {
  ctx.strokeStyle = theme.mapGrid
  ctx.lineWidth = 2
  for (let x = 0; x <= W; x += 90) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, MAP_H)
    ctx.stroke()
  }
  for (let y = 0; y <= MAP_H; y += 90) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(W, y)
    ctx.stroke()
  }
}

function drawFallbackRoute(ctx: SnapshotCtx, theme: ReplayClipTheme, model: ReplayClipModel, frame: ReplayClipFrame): void {
  drawGrid(ctx, theme)
  const route = model.route
  if (!route) return
  const box = { x: PAD, y: TOP_BAR_H + 48, w: INNER, h: MAP_H - TOP_BAR_H - 48 - 70 }
  const scale = Math.min(box.w / route.width, box.h / route.height)
  const offsetX = box.x + (box.w - route.width * scale) / 2
  const offsetY = box.y + (box.h - route.height * scale) / 2
  const point = (lat: number, lon: number) => {
    const projected = projectRoutePoint(route, lat, lon)
    return { x: offsetX + projected.x * scale, y: offsetY + projected.y * scale }
  }

  for (const line of route.projected) {
    strokePath(ctx, line.map(p => ({ x: offsetX + p.x * scale, y: offsetY + p.y * scale })), 28, theme.casing)
    strokePath(ctx, line.map(p => ({ x: offsetX + p.x * scale, y: offsetY + p.y * scale })), 13, theme.routeMuted)
  }
  for (const line of frame.progress.lines) {
    if (line.length < 2) continue
    const points = line.map(([lon, lat]) => point(lat, lon))
    strokePath(ctx, points, 30, theme.casing)
    strokePath(ctx, points, 14, theme.accent)
  }
  // route.finish/start are already projected into the route viewBox.
  const finishPoint = { x: offsetX + route.finish.x * scale, y: offsetY + route.finish.y * scale }
  const startPoint = { x: offsetX + route.start.x * scale, y: offsetY + route.start.y * scale }
  drawDot(ctx, finishPoint.x, finishPoint.y, 16, theme.flare, '#FFFFFF', 5)
  drawDot(ctx, startPoint.x, startPoint.y, 16, theme.track, '#FFFFFF', 5)
  const marker = frame.progress.position
  if (marker) {
    const p = point(marker[1], marker[0])
    ctx.globalAlpha = 0.22
    ctx.beginPath()
    ctx.arc(p.x, p.y, 44, 0, Math.PI * 2)
    ctx.fillStyle = theme.accent
    ctx.fill()
    ctx.globalAlpha = 1
    drawDot(ctx, p.x, p.y, 20, theme.accent, '#FFFFFF', 6)
  }
}

function drawMapBand(
  ctx: SnapshotCtx,
  theme: ReplayClipTheme,
  model: ReplayClipModel,
  frame: ReplayClipFrame,
  map: MapCapture | null,
): void {
  ctx.fillStyle = theme.mapBase
  ctx.fillRect(0, 0, W, MAP_H)
  clipMapBand(ctx)
  if (map && map.bounds) {
    const bounds: MapBounds = map.bounds
    ctx.drawImage(map.image, 0, 0, W, MAP_H)
    const project = (lon: number, lat: number) => projectMapPoint(lon, lat, bounds, W, MAP_H)
    const projectLine = (line: [number, number][]) => line
      .map(([lon, lat]) => project(lon, lat))
      .filter((p): p is { x: number; y: number } => p !== null)

    // Full route muted behind the travelled progress, matching the offline diagram.
    const fullLines = model.route?.lines ?? []
    for (const line of fullLines) {
      const points = projectLine(line)
      strokePath(ctx, points, 30, theme.casing)
      strokePath(ctx, points, 13, theme.routeMuted)
    }
    for (const line of frame.progress.lines) {
      if (line.length < 2) continue
      const points = projectLine(line)
      strokePath(ctx, points, 30, theme.casing)
      strokePath(ctx, points, 14, theme.accent)
    }
    const ends = fullLines.flat()
    if (ends.length >= 2) {
      const finish = project(ends[ends.length - 1][0], ends[ends.length - 1][1])
      const start = project(ends[0][0], ends[0][1])
      if (finish) drawDot(ctx, finish.x, finish.y, 16, theme.flare, '#FFFFFF', 5)
      if (start) drawDot(ctx, start.x, start.y, 16, theme.track, '#FFFFFF', 5)
    }
    const marker = frame.progress.position
    if (marker) {
      const p = project(marker[0], marker[1])
      if (p) {
        ctx.globalAlpha = 0.22
        ctx.beginPath()
        ctx.arc(p.x, p.y, 44, 0, Math.PI * 2)
        ctx.fillStyle = theme.accent
        ctx.fill()
        ctx.globalAlpha = 1
        drawDot(ctx, p.x, p.y, 20, theme.accent, '#FFFFFF', 6)
      }
    }
  } else {
    drawFallbackRoute(ctx, theme, model, frame)
  }
  ctx.restore()
}

function drawTopBar(ctx: SnapshotCtx, theme: ReplayClipTheme, model: ReplayClipModel): void {
  ctx.fillStyle = theme.scrim
  ctx.fillRect(0, 0, W, TOP_BAR_H)

  roundRect(ctx, PAD, 34, 60, 60, 18)
  ctx.fillStyle = theme.accent
  ctx.fill()
  clipText(ctx, 'T', PAD + 30, 78, {
    font: clipFont(800, 38, REPLAY_CLIP_FONTS.display), color: theme.onAccent, align: 'center',
  })
  clipText(ctx, 'Trakio', PAD + 78, 80, {
    font: clipFont(800, 42, REPLAY_CLIP_FONTS.display), color: '#EEF3EC',
  })

  const speedText = `${model.speed}×`
  const speedFont = clipFont(800, 32, REPLAY_CLIP_FONTS.display)
  ctx.font = speedFont
  const pillW = Math.max(88, ctx.measureText(speedText).width + 40)
  const pillH = 56
  const pillX = W - PAD - pillW
  const pillY = 36
  roundRect(ctx, pillX, pillY, pillW, pillH, 16)
  ctx.fillStyle = theme.accent
  ctx.fill()
  clipText(ctx, speedText, pillX + pillW / 2, pillY + 40, {
    font: speedFont, color: theme.onAccent, align: 'center',
  })
}

function drawLedger(ctx: SnapshotCtx, theme: ReplayClipTheme, model: ReplayClipModel, layout: ReplayClipLayout, frame: ReplayClipFrame): void {
  // Accent rule marks the full-bleed map band.
  ctx.fillStyle = theme.accent
  ctx.fillRect(0, MAP_H, W, 8)

  layout.title.lines.forEach((line, index) => {
    clipText(ctx, line, PAD, layout.title.firstBaseline + index * layout.title.lineHeight, {
      font: clipFont(800, layout.title.size, REPLAY_CLIP_FONTS.display), color: theme.ink,
    })
  })
  clipText(ctx, model.dateLine, PAD, layout.dateY, {
    font: clipFont(600, 30, REPLAY_CLIP_FONTS.body), color: theme.secondary,
  })
  clipText(ctx, model.sourceLine, PAD, layout.sourceY, {
    font: clipFont(400, 26, REPLAY_CLIP_FONTS.body), color: theme.muted,
  })
  ctx.fillStyle = theme.rule
  ctx.fillRect(PAD, layout.ruleY, INNER, 2)

  const values: Record<ReplayClipMetricColumn['id'], string> = {
    distance: frame.distanceLabel,
    time: frame.timeLabel,
    pace: frame.paceLabel,
  }
  for (const column of layout.metrics.columns) {
    clipText(ctx, column.label, column.x, layout.metrics.labelY, {
      font: clipFont(600, 26, REPLAY_CLIP_FONTS.body), color: theme.muted,
    })
    const value = values[column.id]
    let size = column.size
    ctx.font = clipFont(800, size, REPLAY_CLIP_FONTS.display)
    const measured = ctx.measureText(value).width
    if (measured > column.maxWidth && measured > 0) {
      size = Math.max(26, Math.floor((size * column.maxWidth) / measured))
    }
    clipText(ctx, value, column.x, layout.metrics.valueY, {
      font: clipFont(800, size, REPLAY_CLIP_FONTS.display),
      color: column.id === 'distance' ? theme.accent : theme.ink,
    })
  }

  ctx.fillStyle = theme.rule
  ctx.fillRect(PAD, layout.progressY, INNER, 12)
  const filled = Math.max(0, Math.min(1, frame.fraction)) * INNER
  if (filled > 0) {
    ctx.fillStyle = theme.accent
    ctx.fillRect(PAD, layout.progressY, filled, 12)
  }
  ctx.beginPath()
  ctx.arc(PAD + filled, layout.progressY + 6, 12, 0, Math.PI * 2)
  ctx.fillStyle = theme.accent
  ctx.fill()

  ctx.fillStyle = theme.rule
  ctx.fillRect(PAD, layout.footerRuleY, INNER, 2)
  clipText(ctx, 'Made with Trakio', PAD, layout.footerY, {
    font: clipFont(700, 30, REPLAY_CLIP_FONTS.display), color: theme.accent,
  })
  clipText(ctx, 'Route replay', W - PAD, layout.footerY, {
    font: clipFont(500, 24, REPLAY_CLIP_FONTS.body), color: theme.muted, align: 'right',
  })
}

/** Paints one clip frame. `ctx` must be scaled to the 1080×1920 logical canvas. */
export function drawReplayClip(
  ctx: SnapshotCtx,
  model: ReplayClipModel,
  layout: ReplayClipLayout,
  frame: ReplayClipFrame,
  map: MapCapture | null,
): void {
  const theme = clipTheme(model.dark)
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, W, H)
  drawMapBand(ctx, theme, model, frame, map)
  drawTopBar(ctx, theme, model)
  drawLedger(ctx, theme, model, layout, frame)
}
