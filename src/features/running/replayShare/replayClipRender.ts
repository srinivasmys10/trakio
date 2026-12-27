import { projectRoutePoint } from '../detail/runDetailModel'
import type { MapCapture } from '../snapshot/mapCapture'
import { wrapText, type SnapshotCtx } from '../snapshot/renderSnapshot'
import {
  REPLAY_CLIP_HEIGHT, REPLAY_CLIP_MAP_HEIGHT, REPLAY_CLIP_PADDING, REPLAY_CLIP_WIDTH,
  projectMapPoint, type MapBounds, type ReplayClipFrame, type ReplayClipModel,
  type ReplayClipPartId, type ReplayClipSummaryMetric,
} from './replayClipModel'

// ─── Race Roadbook replay clip renderer (Canvas 2D) ──────────────────────────
// 1080×1920 portrait frame: a full-bleed map/route band with the travelling
// route and marker, then a Chalk & Cobalt ledger with live distance, moving
// time and pace. When the replay finishes, a Race Roadbook activity-summary
// end card replaces the ledger. Each part can be hidden by the share options.
// Pure canvas drawing so it runs in browsers, WebViews and tests.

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
const SUMMARY_FOOTER_RULE_Y = 1788
const SUMMARY_FOOTER_Y = 1844
const SUMMARY_TITLE_SIZE = 64
const SUMMARY_TITLE_LINE = 74

interface MetricDef {
  id: 'distance' | 'time' | 'pace'
  label: string
  size: number
}

const METRIC_DEFS: readonly MetricDef[] = [
  { id: 'distance', label: 'Distance', size: 88 },
  { id: 'time', label: 'Moving time', size: 52 },
  { id: 'pace', label: 'Pace', size: 46 },
]

export interface ReplayClipMetricColumn {
  id: 'distance' | 'time' | 'pace'
  label: string
  x: number
  /** Largest width the value may use before the font is scaled down. */
  maxWidth: number
  size: number
}

export interface ReplayClipTextBlock {
  lines: string[]
  firstBaseline: number
  size: number
  lineHeight: number
}

export interface ReplayClipLayout {
  width: number
  height: number
  mapHeight: number
  title: ReplayClipTextBlock | null
  dateY: number | null
  sourceY: number | null
  ruleY: number | null
  metrics: { labelY: number; valueY: number; columns: ReplayClipMetricColumn[] } | null
  progressY: number | null
  footerRuleY: number | null
  footerY: number | null
}

function cleanTitle(model: ReplayClipModel): string {
  return model.title.trim() || 'Run'
}

/** Layout of the live replay ledger, respecting the selected parts. */
export function layoutReplayClip(ctx: SnapshotCtx, model: ReplayClipModel): ReplayClipLayout {
  const { parts } = model
  ctx.font = clipFont(800, TITLE_SIZE, REPLAY_CLIP_FONTS.display)
  let title: ReplayClipTextBlock | null = null
  let cursor = MAP_H + 86
  if (parts.title) {
    const lines = wrapText(ctx, cleanTitle(model), INNER, 2)
    title = { lines, firstBaseline: cursor, size: TITLE_SIZE, lineHeight: TITLE_LINE }
    cursor += Math.max(0, lines.length - 1) * TITLE_LINE
  }
  let dateY: number | null = null
  if (parts.date) {
    dateY = title ? cursor + 54 : cursor
    cursor = dateY
  }
  let sourceY: number | null = null
  if (parts.source) {
    sourceY = dateY !== null ? dateY + 40 : (title ? cursor + 54 : cursor)
    cursor = sourceY
  }
  const hasHeader = title !== null || dateY !== null || sourceY !== null
  const ruleY = hasHeader ? cursor + 36 : MAP_H + 72
  const metricsTop = hasHeader ? ruleY + 54 : ruleY + 44

  const activeDefs = METRIC_DEFS.filter(def => parts[def.id])
  let metrics: ReplayClipLayout['metrics'] = null
  if (activeDefs.length > 0) {
    let columns: ReplayClipMetricColumn[]
    if (activeDefs.length === 3) {
      columns = [
        { ...METRIC_DEFS[0], x: PAD, maxWidth: TIME_X - PAD - 18 },
        { ...METRIC_DEFS[1], x: TIME_X, maxWidth: PACE_X - TIME_X - 18 },
        { ...METRIC_DEFS[2], x: PACE_X, maxWidth: W - PAD - PACE_X },
      ]
    } else if (activeDefs.length === 2) {
      const gap = 30
      const width = (INNER - gap) / 2
      columns = activeDefs.map((def, index) => ({
        ...def, x: PAD + index * (width + gap), maxWidth: width,
      }))
    } else {
      columns = [{ ...activeDefs[0], x: PAD, maxWidth: INNER }]
    }
    metrics = { labelY: metricsTop + 28, valueY: metricsTop + VALUE_Y_OFFSET, columns }
  }

  return {
    width: W,
    height: H,
    mapHeight: MAP_H,
    title,
    dateY,
    sourceY,
    ruleY,
    metrics,
    progressY: parts.progress ? 1704 : null,
    footerRuleY: parts.footer ? 1788 : null,
    footerY: parts.footer ? 1844 : null,
  }
}

export interface ReplayClipSummaryCell {
  metric: ReplayClipSummaryMetric
  x: number
  maxWidth: number
  labelY: number
  valueY: number
  size: number
}

export interface ReplayClipSummaryLayout {
  eyebrowY: number
  title: ReplayClipTextBlock | null
  dateY: number | null
  sourceY: number | null
  ruleY: number
  cells: ReplayClipSummaryCell[]
  footerRuleY: number | null
  footerY: number | null
}

/** Layout of the activity-summary end card, respecting the selected parts. */
export function layoutReplaySummary(ctx: SnapshotCtx, model: ReplayClipModel): ReplayClipSummaryLayout {
  const { parts } = model
  ctx.font = clipFont(800, SUMMARY_TITLE_SIZE, REPLAY_CLIP_FONTS.display)
  // Without the top Trakio bar the summary starts closer to the top edge.
  const eyebrowY = parts.header ? 206 : 84
  let cursor = eyebrowY + 86
  let title: ReplayClipTextBlock | null = null
  if (parts.title) {
    const lines = wrapText(ctx, cleanTitle(model), INNER, 2)
    title = {
      lines, firstBaseline: cursor, size: SUMMARY_TITLE_SIZE, lineHeight: SUMMARY_TITLE_LINE,
    }
    cursor += Math.max(0, lines.length - 1) * SUMMARY_TITLE_LINE + 60
  }
  let dateY: number | null = null
  if (parts.date) {
    dateY = cursor
    cursor = dateY + 44
  }
  let sourceY: number | null = null
  if (parts.source) {
    sourceY = cursor
    cursor = sourceY + 44
  }
  const hasHeader = parts.title || parts.date || parts.source
  const ruleY = hasHeader ? cursor + 12 : eyebrowY + 58

  const metrics = model.summaryMetrics
  const columns = 2
  const gapX = 36
  const colWidth = (INNER - gapX) / columns
  const rows = Math.max(1, Math.ceil(metrics.length / columns))
  const metricsTop = ruleY + 56
  const bottomLimit = parts.footer ? SUMMARY_FOOTER_RULE_Y - 48 : H - 96
  const available = bottomLimit - metricsTop
  const rowStep = Math.max(96, Math.min(210, available / rows))
  const valueSize = rows <= 2 ? 76 : 60
  const cells: ReplayClipSummaryCell[] = metrics.map((metric, index) => {
    const row = Math.floor(index / columns)
    const col = index % columns
    const rowTop = metricsTop + row * rowStep
    return {
      metric,
      x: PAD + col * (colWidth + gapX),
      maxWidth: colWidth,
      labelY: rowTop + 30,
      valueY: rowTop + Math.min(rowStep - 18, 172),
      size: valueSize,
    }
  })

  return {
    eyebrowY,
    title,
    dateY,
    sourceY,
    ruleY,
    cells,
    footerRuleY: parts.footer ? SUMMARY_FOOTER_RULE_Y : null,
    footerY: parts.footer ? SUMMARY_FOOTER_Y : null,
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

function fitTextSize(ctx: SnapshotCtx, value: string, baseSize: number, maxWidth: number, minSize = 26): number {
  ctx.font = clipFont(800, baseSize, REPLAY_CLIP_FONTS.display)
  const measured = ctx.measureText(value).width
  if (measured > maxWidth && measured > 0) return Math.max(minSize, Math.floor((baseSize * maxWidth) / measured))
  return baseSize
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
  const topInset = model.parts.header ? TOP_BAR_H + 48 : 48
  const box = { x: PAD, y: topInset, w: INNER, h: MAP_H - topInset - 70 }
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

function drawTopBar(ctx: SnapshotCtx, theme: ReplayClipTheme, model: ReplayClipModel, solid = false): void {
  if (solid) {
    ctx.fillStyle = theme.bg
    ctx.fillRect(0, 0, W, TOP_BAR_H)
    ctx.fillStyle = theme.accent
    ctx.fillRect(0, TOP_BAR_H - 4, W, 4)
  } else {
    ctx.fillStyle = theme.scrim
    ctx.fillRect(0, 0, W, TOP_BAR_H)
  }

  roundRect(ctx, PAD, 34, 60, 60, 18)
  ctx.fillStyle = theme.accent
  ctx.fill()
  clipText(ctx, 'T', PAD + 30, 78, {
    font: clipFont(800, 38, REPLAY_CLIP_FONTS.display), color: theme.onAccent, align: 'center',
  })
  clipText(ctx, 'Trakio', PAD + 78, 80, {
    font: clipFont(800, 42, REPLAY_CLIP_FONTS.display), color: solid ? theme.ink : '#EEF3EC',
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

function drawMetricValue(
  ctx: SnapshotCtx,
  theme: ReplayClipTheme,
  metric: ReplayClipSummaryMetric | { id: ReplayClipPartId | 'distance' | 'time' | 'pace' },
  value: string,
  x: number,
  y: number,
  baseSize: number,
  maxWidth: number,
): void {
  const size = fitTextSize(ctx, value, baseSize, maxWidth)
  clipText(ctx, value, x, y, {
    font: clipFont(800, size, REPLAY_CLIP_FONTS.display),
    color: metric.id === 'distance' ? theme.accent : theme.ink,
  })
}

function drawLedger(ctx: SnapshotCtx, theme: ReplayClipTheme, model: ReplayClipModel, layout: ReplayClipLayout, frame: ReplayClipFrame): void {
  // Accent rule marks the full-bleed map band.
  ctx.fillStyle = theme.accent
  ctx.fillRect(0, MAP_H, W, 8)

  if (layout.title) {
    layout.title.lines.forEach((line, index) => {
      clipText(ctx, line, PAD, layout.title!.firstBaseline + index * layout.title!.lineHeight, {
        font: clipFont(800, layout.title!.size, REPLAY_CLIP_FONTS.display), color: theme.ink,
      })
    })
  }
  if (layout.dateY !== null) {
    clipText(ctx, model.dateLine, PAD, layout.dateY, {
      font: clipFont(600, 30, REPLAY_CLIP_FONTS.body), color: theme.secondary,
    })
  }
  if (layout.sourceY !== null) {
    clipText(ctx, model.sourceLine, PAD, layout.sourceY, {
      font: clipFont(400, 26, REPLAY_CLIP_FONTS.body), color: theme.muted,
    })
  }
  if (layout.ruleY !== null) {
    ctx.fillStyle = theme.rule
    ctx.fillRect(PAD, layout.ruleY, INNER, 2)
  }

  if (layout.metrics) {
    const values: Record<ReplayClipMetricColumn['id'], string> = {
      distance: frame.distanceLabel,
      time: frame.timeLabel,
      pace: frame.paceLabel,
    }
    for (const column of layout.metrics.columns) {
      clipText(ctx, column.label, column.x, layout.metrics.labelY, {
        font: clipFont(600, 26, REPLAY_CLIP_FONTS.body), color: theme.muted,
      })
      drawMetricValue(
        ctx, theme, { id: column.id }, values[column.id], column.x,
        layout.metrics.valueY, column.size, column.maxWidth,
      )
    }
  }

  if (layout.progressY !== null) {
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
  }

  if (layout.footerRuleY !== null && layout.footerY !== null) {
    ctx.fillStyle = theme.rule
    ctx.fillRect(PAD, layout.footerRuleY, INNER, 2)
    clipText(ctx, 'Made with Trakio', PAD, layout.footerY, {
      font: clipFont(700, 30, REPLAY_CLIP_FONTS.display), color: theme.accent,
    })
    clipText(ctx, 'Route replay', W - PAD, layout.footerY, {
      font: clipFont(500, 24, REPLAY_CLIP_FONTS.body), color: theme.muted, align: 'right',
    })
  }
}

function drawSummaryCard(
  ctx: SnapshotCtx,
  theme: ReplayClipTheme,
  model: ReplayClipModel,
  layout: ReplayClipSummaryLayout,
  frame: ReplayClipFrame,
): void {
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = theme.accent
  ctx.fillRect(0, 0, W, 8)

  // The end card fades in over the first frames of the summary hold, then stays put.
  const appear = Math.max(0, Math.min(1, frame.summaryProgress / 0.12))
  const previousAlpha = ctx.globalAlpha
  ctx.globalAlpha = previousAlpha * appear
  clipText(ctx, 'Activity summary', PAD, layout.eyebrowY, {
    font: clipFont(700, 28, REPLAY_CLIP_FONTS.display), color: theme.accent,
  })
  if (layout.title) {
    layout.title.lines.forEach((line, index) => {
      clipText(ctx, line, PAD, layout.title!.firstBaseline + index * layout.title!.lineHeight, {
        font: clipFont(800, layout.title!.size, REPLAY_CLIP_FONTS.display), color: theme.ink,
      })
    })
  }
  if (layout.dateY !== null) {
    clipText(ctx, model.dateLine, PAD, layout.dateY, {
      font: clipFont(600, 30, REPLAY_CLIP_FONTS.body), color: theme.secondary,
    })
  }
  if (layout.sourceY !== null) {
    clipText(ctx, model.sourceLine, PAD, layout.sourceY, {
      font: clipFont(400, 26, REPLAY_CLIP_FONTS.body), color: theme.muted,
    })
  }
  ctx.fillStyle = theme.rule
  ctx.fillRect(PAD, layout.ruleY, INNER, 2)

  for (const cell of layout.cells) {
    clipText(ctx, cell.metric.label, cell.x, cell.labelY, {
      font: clipFont(600, 26, REPLAY_CLIP_FONTS.body), color: theme.muted,
    })
    drawMetricValue(
      ctx, theme, cell.metric, cell.metric.value, cell.x,
      cell.valueY, cell.size, cell.maxWidth,
    )
  }

  if (layout.footerRuleY !== null && layout.footerY !== null) {
    ctx.fillStyle = theme.rule
    ctx.fillRect(PAD, layout.footerRuleY, INNER, 2)
    clipText(ctx, 'Made with Trakio', PAD, layout.footerY, {
      font: clipFont(700, 30, REPLAY_CLIP_FONTS.display), color: theme.accent,
    })
    clipText(ctx, 'Activity summary', W - PAD, layout.footerY, {
      font: clipFont(500, 24, REPLAY_CLIP_FONTS.body), color: theme.muted, align: 'right',
    })
  }
  ctx.globalAlpha = previousAlpha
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
  if (frame.phase === 'summary' && model.summaryDurationMs > 0) {
    drawSummaryCard(ctx, theme, model, layoutReplaySummary(ctx, model), frame)
    if (model.parts.header) drawTopBar(ctx, theme, model, true)
    return
  }
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, W, H)
  drawMapBand(ctx, theme, model, frame, map)
  if (model.parts.header) drawTopBar(ctx, theme, model)
  drawLedger(ctx, theme, model, layout, frame)
}
