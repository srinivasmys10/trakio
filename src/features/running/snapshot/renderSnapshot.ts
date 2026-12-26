import { chartGeometry, type RouteGeometry } from '../detail/runDetailModel'
import { getUnits } from '../../../lib/units'
import { SNAPSHOT_PADDING, SNAPSHOT_WIDTH, MAP_ASPECT, type SnapshotModel } from './snapshotModel'

// ─── Snapshot renderer: Canvas 2D, no DOM (PLAN §3.11, M8) ────────────────────
// `layoutSnapshot` measures text with any 2D context and returns every block's
// position and the image height; `drawSnapshot` paints it. Both only use the
// standard CanvasRenderingContext2D API, so the same code runs in browsers,
// the Android WebView, and Node (tests use a recording fake; visual checks use
// @napi-rs/canvas). Long runs grow taller and put splits in 2–3 columns; the
// pixel ratio is lowered so the canvas stays inside mobile memory limits.

export type SnapshotCtx = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline' | 'lineCap' | 'lineJoin' | 'globalAlpha'
  | 'fillRect' | 'fillText' | 'measureText' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'fill' | 'arc' | 'arcTo'
  | 'closePath' | 'save' | 'restore' | 'clip' | 'drawImage' | 'setLineDash' | 'setTransform'
>

export interface SnapshotTheme {
  name: 'dark' | 'light'
  bg: string
  card: string
  text: string
  secondary: string
  muted: string
  track: string
  grid: string
  accent: string
  slowest: string
  casing: string
}

// The app's palette (src/index.css). The accent on light is the darker green that passes contrast on white.
export const SNAPSHOT_THEMES: Record<'dark' | 'light', SnapshotTheme> = {
  dark: {
    name: 'dark', bg: '#000000', card: '#1c1c1c', text: '#ffffff', secondary: 'rgba(255,255,255,0.78)', muted: 'rgba(255,255,255,0.62)',
    track: 'rgba(255,255,255,0.22)', grid: 'rgba(255,255,255,0.10)', accent: '#b9f94f', slowest: '#ff9a1f', casing: '#000000',
  },
  light: {
    name: 'light', bg: '#eef0e8', card: '#ffffff', text: '#0b0b0b', secondary: 'rgba(0,0,0,0.72)', muted: 'rgba(0,0,0,0.62)',
    track: 'rgba(0,0,0,0.20)', grid: 'rgba(0,0,0,0.08)', accent: '#2f7a00', slowest: '#a85a00', casing: '#ffffff',
  },
}

export const FONTS = {
  display: "'Oswald', 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif",
  body: "'DM Sans', 'Helvetica Neue', Arial, sans-serif",
  mono: "'DM Mono', 'Menlo', 'Courier New', monospace",
}
const START_COLOR = '#2bb24c'
const FINISH_COLOR = '#e0402b'

const W = SNAPSHOT_WIDTH
const PAD = SNAPSHOT_PADDING
const INNER = W - 2 * PAD
const GAP = 40
const RADIUS = 28

/** The map picture for the route block (captured MapLibre canvas), and its attribution text. */
export interface SnapshotMap {
  image: CanvasImageSource
  attribution: string
}

// ─── Text helpers ─────────────────────────────────────────────────────────────

const font = (weight: number, size: number, family: string) => `${weight} ${size}px ${family}`

function ellipsize(ctx: SnapshotCtx, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(`${text.slice(0, mid).trimEnd()}…`).width <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return `${text.slice(0, lo).trimEnd()}…`
}

/** Word-wraps (and breaks over-long words), keeping paragraph breaks; the last line is ellipsized when cut. */
export function wrapText(ctx: SnapshotCtx, text: string, maxWidth: number, maxLines: number): string[] {
  const out: string[] = []
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n')
  for (let p = 0; p < paragraphs.length; p++) {
    const words = paragraphs[p].split(/\s+/).filter(Boolean)
    let line = ''
    const push = (l: string) => { out.push(l) }
    for (let word of words) {
      // Break a word that is wider than the line on its own.
      while (ctx.measureText(word).width > maxWidth && word.length > 1) {
        let n = word.length - 1
        while (n > 1 && ctx.measureText(word.slice(0, n)).width > maxWidth) n--
        if (line) { push(line); line = '' }
        push(word.slice(0, n))
        word = word.slice(n)
      }
      const candidate = line ? `${line} ${word}` : word
      if (ctx.measureText(candidate).width <= maxWidth) line = candidate
      else {
        push(line)
        line = word
      }
    }
    if (line || words.length === 0) push(line)
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  if (out.length > maxLines) {
    const kept = out.slice(0, maxLines)
    kept[maxLines - 1] = ellipsize(ctx, `${kept[maxLines - 1]} …`, maxWidth)
    return kept
  }
  return out
}

// ─── Layout ───────────────────────────────────────────────────────────────────

export interface SplitColumns {
  columns: number
  rowsPerColumn: number
  rowHeight: number
  fontSize: number
  /** Which optional columns are shown. */
  elevation: boolean
  heartRate: boolean
}

export interface SnapshotLayout {
  width: number
  height: number
  title: { lines: string[]; y: number; size: number }
  dateY: number
  sourceY: number
  map: { y: number; h: number } | null
  metrics: { y: number; rows: number; rowHeight: number; columns: number }
  breaks: { y: number; lines: string[] } | null
  bars: { y: number; h: number; labelEvery: number } | null
  splitList: { y: number; h: number; cols: SplitColumns } | null
  charts: { y: number; h: number }[]
  notes: { y: number; rpeY: number | null; lines: string[]; lineHeight: number } | null
  footerY: number
}

export function splitColumns(rows: number, hasElevation: boolean, hasHeartRate: boolean): SplitColumns {
  const columns = rows <= 14 ? 1 : rows <= 50 ? 2 : 3
  return {
    columns,
    rowsPerColumn: Math.ceil(rows / columns),
    rowHeight: columns === 3 ? 38 : 44,
    fontSize: columns === 3 ? 21 : columns === 2 ? 24 : 27,
    // Three narrow columns keep pace and time only.
    elevation: hasElevation && columns < 3,
    heartRate: hasHeartRate && columns < 3,
  }
}

const TITLE_SIZE = 64
const SECTION_TITLE = 32
const BAR_CHART_H = 280
const CHART_H = 250
const NOTES_LINE = 42
const MAX_NOTE_LINES = 14

export function layoutSnapshot(ctx: SnapshotCtx, model: SnapshotModel): SnapshotLayout {
  let y = PAD + 28 // brand line
  y += 26
  ctx.font = font(700, TITLE_SIZE, FONTS.display)
  const titleLines = wrapText(ctx, model.title.toUpperCase(), INNER, 2)
  const title = { lines: titleLines, y: y + TITLE_SIZE * 0.85, size: TITLE_SIZE }
  y += titleLines.length * (TITLE_SIZE * 1.08)
  const dateY = y + 34
  y += 46
  const sourceY = y + 28
  y += 40 + GAP

  let map: SnapshotLayout['map'] = null
  if (model.route) {
    const h = Math.round(INNER * MAP_ASPECT)
    map = { y, h }
    y += h + GAP
  }

  const columns = 3
  const rows = Math.ceil(model.metrics.length / columns)
  const metrics = { y, rows, rowHeight: 128, columns }
  y += rows * metrics.rowHeight + 12

  let breaks: SnapshotLayout['breaks'] = null
  if (model.breaks) {
    ctx.font = font(400, 24, FONTS.body)
    const lines = wrapText(ctx, model.breaks, INNER, 3)
    breaks = { y: y + 24, lines }
    y += lines.length * 34 + 12
  }
  y += GAP - 12

  let bars: SnapshotLayout['bars'] = null
  // Bars need at least two full kilometres to compare; shorter runs get the pace line chart instead.
  if (model.bars.filter(b => !b.isPartial && b.pct > 0).length >= 2) {
    const labelEvery = model.bars.length <= 25 ? 1 : model.bars.length <= 60 ? 5 : 10
    bars = { y, h: SECTION_TITLE + 24 + BAR_CHART_H + 40, labelEvery }
    y += bars.h + GAP
  }

  let splitList: SnapshotLayout['splitList'] = null
  if (model.splits.rows.length > 0) {
    const cols = splitColumns(model.splits.rows.length, model.splits.hasElevation, model.splits.hasHeartRate)
    const h = SECTION_TITLE + 24 + cols.rowHeight * (cols.rowsPerColumn + 1)
    splitList = { y, h, cols }
    y += h + GAP
  }

  const charts: { y: number; h: number }[] = []
  for (let i = 0; i < model.charts.length; i++) {
    const h = SECTION_TITLE + 24 + CHART_H + 40
    charts.push({ y, h })
    y += h + GAP
  }

  let notes: SnapshotLayout['notes'] = null
  if (model.notes || model.rpe) {
    const startY = y
    y += SECTION_TITLE + 20
    let rpeY: number | null = null
    if (model.rpe) {
      rpeY = y + 28
      y += 48
    }
    ctx.font = font(400, 28, FONTS.body)
    const lines = model.notes ? wrapText(ctx, model.notes, INNER, MAX_NOTE_LINES) : []
    notes = { y: startY, rpeY, lines, lineHeight: NOTES_LINE }
    y += lines.length * NOTES_LINE + GAP
  }

  const footerY = y + 12
  y += 12 + 120
  return { width: W, height: Math.ceil(y + PAD - 40), title, dateY, sourceY, map, metrics, breaks, bars, splitList, charts, notes, footerY }
}

/**
 * Device pixels per logical pixel: up to 2 (or the screen's ratio), lowered so
 * the canvas stays under `maxPixels` (iOS Safari's ~16.7 M limit, with room)
 * and no side exceeds `maxSide`. Never below 0.5.
 */
export function snapshotPixelRatio(height: number, screenRatio = 2, maxPixels = 16_000_000, maxSide = 16_000): number {
  const wanted = Math.min(2, Math.max(1, Number.isFinite(screenRatio) ? screenRatio : 1))
  const byArea = Math.sqrt(maxPixels / (W * Math.max(1, height)))
  const bySide = maxSide / Math.max(W, height)
  const ratio = Math.min(wanted, byArea, bySide)
  return Math.max(0.5, Math.floor(ratio * 4) / 4)
}

// ─── Drawing ──────────────────────────────────────────────────────────────────

function roundRect(ctx: SnapshotCtx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function text(ctx: SnapshotCtx, value: string, x: number, y: number, style: { font: string; color: string; align?: CanvasTextAlign }) {
  ctx.font = style.font
  ctx.fillStyle = style.color
  ctx.textAlign = style.align ?? 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(value, x, y)
}

function sectionTitle(ctx: SnapshotCtx, t: SnapshotTheme, value: string, y: number) {
  text(ctx, value.toUpperCase(), PAD, y + SECTION_TITLE * 0.8, { font: font(600, SECTION_TITLE, FONTS.display), color: t.text })
}

function drawRoute(ctx: SnapshotCtx, t: SnapshotTheme, route: RouteGeometry, box: { x: number; y: number; w: number; h: number }) {
  const scale = Math.min(box.w / route.width, box.h / route.height)
  const ox = box.x + (box.w - route.width * scale) / 2
  const oy = box.y + (box.h - route.height * scale) / 2
  const px = (p: { x: number; y: number }) => [ox + p.x * scale, oy + p.y * scale] as const
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const [width, color] of [[14, t.casing], [7, t.accent]] as const) {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    for (const line of route.projected) {
      ctx.beginPath()
      line.forEach((p, i) => { const [x, y] = px(p); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y) })
      ctx.stroke()
    }
  }
  for (const [p, color] of [[route.finish, FINISH_COLOR], [route.start, START_COLOR]] as const) {
    const [x, y] = px(p)
    ctx.beginPath()
    ctx.arc(x, y, 13, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x, y, 9, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
  }
}

function drawMapBlock(ctx: SnapshotCtx, t: SnapshotTheme, model: SnapshotModel, box: { y: number; h: number }, map: SnapshotMap | null) {
  if (!model.route) return
  ctx.save()
  roundRect(ctx, PAD, box.y, INNER, box.h, RADIUS)
  ctx.clip()
  ctx.fillStyle = t.card
  ctx.fillRect(PAD, box.y, INNER, box.h)
  if (map) {
    ctx.drawImage(map.image, PAD, box.y, INNER, box.h)
  } else {
    // Faint grid so the route-only block doesn't read as an empty map.
    ctx.strokeStyle = t.grid
    ctx.lineWidth = 1
    for (let gx = PAD + 60; gx < PAD + INNER; gx += 60) { ctx.beginPath(); ctx.moveTo(gx, box.y); ctx.lineTo(gx, box.y + box.h); ctx.stroke() }
    for (let gy = box.y + 60; gy < box.y + box.h; gy += 60) { ctx.beginPath(); ctx.moveTo(PAD, gy); ctx.lineTo(PAD + INNER, gy); ctx.stroke() }
    drawRoute(ctx, t, model.route, { x: PAD + 36, y: box.y + 36, w: INNER - 72, h: box.h - 96 })
    text(ctx, 'Route from GPS · no map', PAD + 28, box.y + box.h - 26, { font: font(500, 22, FONTS.body), color: t.muted })
  }
  ctx.restore()
}

function drawMetrics(ctx: SnapshotCtx, t: SnapshotTheme, model: SnapshotModel, m: SnapshotLayout['metrics']) {
  const colW = INNER / m.columns
  model.metrics.forEach((item, i) => {
    const col = i % m.columns
    const row = Math.floor(i / m.columns)
    const x = PAD + col * colW
    const y = m.y + row * m.rowHeight
    ctx.font = font(500, 24, FONTS.body)
    text(ctx, ellipsize(ctx, item.label.toUpperCase(), colW - 16), x, y + 28, { font: font(500, 24, FONTS.body), color: t.muted })
    const big = item.id === 'distance'
    ctx.font = font(600, big ? 56 : 50, FONTS.display)
    text(ctx, ellipsize(ctx, item.value, colW - 16), x, y + 92, { font: font(600, big ? 56 : 50, FONTS.display), color: big ? t.accent : t.text })
  })
}

/**
 * Bar height (0–1) for a relative speed (0–100). Even-paced runs differ by a
 * few percent, so bars span the run's own speed range (at least 10%) from 35%
 * to 100% of the chart, instead of starting at zero. Partial splits are clamped.
 */
export function barScale(model: Pick<SnapshotModel, 'bars'>): (pct: number) => number {
  const full = model.bars.filter(b => !b.isPartial && b.pct > 0).map(b => b.pct)
  const values = full.length ? full : model.bars.map(b => b.pct)
  const hi = Math.max(...values)
  // At least a 10% speed range, so a one-second difference doesn't look dramatic.
  const lo = Math.min(Math.min(...values), hi * 0.9)
  if (!(hi > lo)) return () => 0.8
  return (pct) => 0.35 + 0.65 * Math.min(1, Math.max(0, (pct - lo) / (hi - lo)))
}

function drawBars(ctx: SnapshotCtx, t: SnapshotTheme, model: SnapshotModel, b: NonNullable<SnapshotLayout['bars']>) {
  sectionTitle(ctx, t, getUnits() === 'imperial' ? 'Pace per mile' : 'Pace per km', b.y)
  const top = b.y + SECTION_TITLE + 24
  const n = model.bars.length
  const gap = n > 40 ? 3 : n > 20 ? 6 : 10
  const barW = Math.min(64, (INNER - gap * (n - 1)) / n)
  const total = barW * n + gap * (n - 1)
  const x0 = PAD + (INNER - total) / 2
  const base = top + BAR_CHART_H
  // Baseline
  ctx.fillStyle = t.grid
  ctx.fillRect(PAD, base, INNER, 2)
  const scale = barScale(model)
  model.bars.forEach((bar, i) => {
    const h = Math.max(4, (BAR_CHART_H - 40) * scale(bar.pct))
    const x = x0 + i * (barW + gap)
    ctx.globalAlpha = bar.isPartial ? 0.45 : 1
    ctx.fillStyle = bar.isFastest ? t.accent : bar.isSlowest ? t.slowest : t.track
    ctx.fillRect(x, base - h, barW, h)
    ctx.globalAlpha = 1
    if (i % b.labelEvery === 0 || i === n - 1) {
      text(ctx, bar.label, x + barW / 2, base + 32, { font: font(400, n > 25 ? 18 : 22, FONTS.mono), color: t.muted, align: 'center' })
    }
    if ((bar.isFastest || bar.isSlowest) && barW >= 28) {
      text(ctx, bar.pace.replace(/ \/(km|mi)$/, ''), x + barW / 2, base - h - 12, { font: font(500, n > 12 ? 18 : 22, FONTS.mono), color: bar.isFastest ? t.accent : t.slowest, align: 'center' })
    }
  })
  if (model.averagePct !== null && model.averagePace) {
    const y = base - (BAR_CHART_H - 40) * scale(model.averagePct)
    ctx.strokeStyle = t.secondary
    ctx.lineWidth = 2
    ctx.setLineDash([10, 8])
    ctx.beginPath()
    ctx.moveTo(PAD, y)
    ctx.lineTo(PAD + INNER, y)
    ctx.stroke()
    ctx.setLineDash([])
    text(ctx, `avg ${model.averagePace}`, PAD + INNER, top + 4, { font: font(500, 22, FONTS.mono), color: t.secondary, align: 'right' })
  }
}

function drawSplitList(ctx: SnapshotCtx, t: SnapshotTheme, model: SnapshotModel, s: NonNullable<SnapshotLayout['splitList']>) {
  sectionTitle(ctx, t, 'Splits', s.y)
  const { cols } = s
  const colGap = 32
  const colW = (INNER - colGap * (cols.columns - 1)) / cols.columns
  const fields: { key: 'label' | 'time' | 'pace' | 'elevation' | 'heartRate'; title: string; weight: number; align: CanvasTextAlign }[] = [
    { key: 'label', title: getUnits() === 'imperial' ? 'MI' : 'KM', weight: 0.8, align: 'left' },
    { key: 'time', title: 'TIME', weight: 1.3, align: 'right' },
    { key: 'pace', title: 'PACE', weight: 1.5, align: 'right' },
  ]
  if (cols.elevation) fields.push({ key: 'elevation', title: 'ELEV', weight: 1.1, align: 'right' })
  if (cols.heartRate) fields.push({ key: 'heartRate', title: 'HR', weight: 0.8, align: 'right' })
  const totalWeight = fields.reduce((a, f) => a + f.weight, 0)
  const top = s.y + SECTION_TITLE + 24
  for (let c = 0; c < cols.columns; c++) {
    const rows = model.splits.rows.slice(c * cols.rowsPerColumn, (c + 1) * cols.rowsPerColumn)
    if (rows.length === 0) continue
    const x0 = PAD + c * (colW + colGap)
    const anchor = (fi: number) => {
      let acc = 0
      for (let k = 0; k <= fi; k++) acc += fields[k].weight
      return fields[fi].align === 'left' ? x0 + ((acc - fields[fi].weight) / totalWeight) * colW : x0 + (acc / totalWeight) * colW
    }
    fields.forEach((f, fi) => text(ctx, f.title, anchor(fi), top + cols.rowHeight * 0.62, { font: font(500, cols.fontSize - 4, FONTS.body), color: t.muted, align: f.align }))
    rows.forEach((r, ri) => {
      const y = top + cols.rowHeight * (ri + 1)
      if (ri % 2 === 0) {
        ctx.fillStyle = t.grid
        ctx.fillRect(x0 - 8, y, colW + 16, cols.rowHeight)
      }
      fields.forEach((f, fi) => {
        const raw = f.key === 'label' ? (r.isPartial ? `${r.index}*` : String(r.index)) : f.key === 'pace' ? r.pace.replace(/ \/(km|mi)$/, '') : (r[f.key] ?? '—')
        const color = f.key === 'pace' && r.isFastest ? t.accent : f.key === 'pace' && r.isSlowest ? t.slowest : t.text
        text(ctx, String(raw), anchor(fi), y + cols.rowHeight * 0.68, { font: font(f.key === 'pace' ? 500 : 400, cols.fontSize, FONTS.mono), color, align: f.align })
      })
    })
  }
  if (model.splits.rows.some(r => r.isPartial)) {
    text(ctx, getUnits() === 'imperial' ? '* final part-mile · pace in min/mi' : '* final part-kilometre · pace in min/km', PAD + INNER, s.y + SECTION_TITLE * 0.8, { font: font(400, 20, FONTS.body), color: t.muted, align: 'right' })
  }
}

function drawChart(ctx: SnapshotCtx, t: SnapshotTheme, model: SnapshotModel, index: number, box: { y: number; h: number }) {
  const series = model.charts[index]
  sectionTitle(ctx, t, `${series.label} (${series.unit})`, box.y)
  const g = chartGeometry(series, model.totalKm)
  const axisW = 96
  const x0 = PAD + axisW
  const w = INNER - axisW
  const top = box.y + SECTION_TITLE + 24
  const h = CHART_H
  ctx.strokeStyle = t.grid
  ctx.lineWidth = 2
  for (let k = 0; k < 3; k++) {
    const y = top + (h * k) / 2
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + w, y); ctx.stroke()
    text(ctx, g.yLabels[k] ?? '', x0 - 14, y + 8, { font: font(400, 20, FONTS.mono), color: t.muted, align: 'right' })
  }
  // Same x scale as chartGeometry.
  const xMax = Math.max(model.totalKm, ...series.parts.flat().map(p => p.x), 0.001)
  const xl = g.xLabels
  const step = Math.max(1, Math.ceil(xl.length / 10))
  xl.forEach((label, i) => {
    if (i % step !== 0) return
    const x = x0 + (Number(label) / xMax) * w
    // Leave room for the "km" unit at the right end.
    if (x <= x0 + w - 48) text(ctx, label, x, top + h + 32, { font: font(400, 20, FONTS.mono), color: t.muted, align: i === 0 ? 'left' : 'center' })
  })
  ctx.strokeStyle = t.accent
  ctx.lineWidth = 4
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const line of g.lines) {
    ctx.beginPath()
    line.forEach((p, i) => {
      const x = x0 + (p.x / 100) * w
      const y = top + (p.y / 100) * h
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
    })
    ctx.stroke()
  }
  text(ctx, 'km', x0 + w, top + h + 32, { font: font(400, 20, FONTS.body), color: t.muted, align: 'right' })
}

/** Paints the snapshot. `ctx` must already be scaled to logical pixels. */
export function drawSnapshot(ctx: SnapshotCtx, model: SnapshotModel, layout: SnapshotLayout, theme: SnapshotTheme, map: SnapshotMap | null): void {
  const t = theme
  ctx.fillStyle = t.bg
  ctx.fillRect(0, 0, layout.width, layout.height)

  // Header
  text(ctx, 'TRAKIO', PAD, PAD + 22, { font: font(700, 28, FONTS.display), color: t.accent })
  layout.title.lines.forEach((line, i) => {
    text(ctx, line, PAD, layout.title.y + i * layout.title.size * 1.08, { font: font(700, layout.title.size, FONTS.display), color: t.text })
  })
  text(ctx, model.dateLine, PAD, layout.dateY, { font: font(500, 30, FONTS.body), color: t.secondary })
  text(ctx, model.sourceLine, PAD, layout.sourceY, { font: font(400, 24, FONTS.body), color: t.muted })

  if (layout.map) drawMapBlock(ctx, t, model, layout.map, map)
  drawMetrics(ctx, t, model, layout.metrics)
  layout.breaks?.lines.forEach((line, i) => text(ctx, line, PAD, layout.breaks!.y + i * 34, { font: font(400, 24, FONTS.body), color: t.muted }))
  if (layout.bars) drawBars(ctx, t, model, layout.bars)
  if (layout.splitList) drawSplitList(ctx, t, model, layout.splitList)
  layout.charts.forEach((box, i) => drawChart(ctx, t, model, i, box))

  if (layout.notes) {
    const n = layout.notes
    sectionTitle(ctx, t, 'Notes', n.y)
    let y = n.y + SECTION_TITLE + 20
    if (model.rpe && n.rpeY !== null) {
      text(ctx, `Effort ${model.rpe}`, PAD, n.rpeY, { font: font(600, 28, FONTS.body), color: t.text })
      y += 48
    }
    n.lines.forEach((line, i) => text(ctx, line, PAD, y + 30 + i * n.lineHeight, { font: font(400, 28, FONTS.body), color: t.secondary }))
  }

  // Footer
  ctx.fillStyle = t.grid
  ctx.fillRect(PAD, layout.footerY, INNER, 2)
  text(ctx, model.footer, PAD, layout.footerY + 56, { font: font(600, 30, FONTS.display), color: t.accent })
  if (map?.attribution) {
    ctx.font = font(400, 20, FONTS.body)
    text(ctx, ellipsize(ctx, `Map: ${map.attribution}`, INNER), PAD, layout.footerY + 92, { font: font(400, 20, FONTS.body), color: t.muted })
  }
}
