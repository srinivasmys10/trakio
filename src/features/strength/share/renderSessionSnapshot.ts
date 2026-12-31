import type { StrengthSession, StrengthSet } from '../../../types'
import type { Units } from '../../../lib/units'
import { formatWeightKg, formatVolumeKg } from '../../../lib/strengthFormat'
import { summarizeSession } from '../../../lib/strengthStats'
import { formatDuration } from '../../../lib/strengthModel'
import { formatDateMedium } from '../../../lib/dates'

// ─── Strength session share card (Phase 3B) ──────────────────────────────────
// Pure model, layout and Canvas 2D drawing for a workout summary image. The
// same code renders in the browser/WebView and in Node tests (recording fake
// context). Session data only: no bodyweight, measurements, health or account
// details are ever included, and notes stay out unless explicitly enabled.

export const SESSION_SNAPSHOT_WIDTH = 1080
export const SESSION_SNAPSHOT_PADDING = 48
export const MAX_SNAPSHOT_EXERCISES = 12
export const MAX_SNAPSHOT_SETS = 10

export type SessionSnapshotCtx = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline' | 'lineCap' | 'lineJoin' | 'globalAlpha'
  | 'fillRect' | 'fillText' | 'measureText' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'fill' | 'arc' | 'arcTo'
  | 'closePath' | 'save' | 'restore' | 'clip' | 'setLineDash' | 'setTransform' | 'drawImage'
>

export interface SessionSnapshotTheme {
  name: 'dark' | 'light'
  bg: string
  card: string
  text: string
  secondary: string
  muted: string
  line: string
  accent: string
}

export const SESSION_SNAPSHOT_THEMES: Record<'dark' | 'light', SessionSnapshotTheme> = {
  dark: {
    name: 'dark', bg: '#000000', card: '#1c1c1c', text: '#ffffff',
    secondary: 'rgba(255,255,255,0.78)', muted: 'rgba(255,255,255,0.60)', line: 'rgba(255,255,255,0.14)', accent: '#b9f94f',
  },
  light: {
    name: 'light', bg: '#eef0e8', card: '#ffffff', text: '#0b0b0b',
    secondary: 'rgba(0,0,0,0.72)', muted: 'rgba(0,0,0,0.58)', line: 'rgba(0,0,0,0.12)', accent: '#2f7a00',
  },
}

export const SESSION_FONTS = {
  display: "'Oswald', 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif",
  body: "'DM Sans', 'Helvetica Neue', Arial, sans-serif",
  mono: "'DM Mono', 'Menlo', 'Courier New', monospace",
}

export interface SessionSnapshotOptions {
  units: Units
  /** Session and exercise notes are opt-in for privacy; off by default. */
  includeNotes?: boolean
  /** Optional PR badges keyed by exercise id from the session detail page. */
  prExerciseIds?: ReadonlySet<number>
}

export interface SessionSnapshotMetric {
  label: string
  value: string
  emphasis?: boolean
}

export interface SessionSnapshotExercise {
  name: string
  /** Formatted set lines, e.g. "8 × 60 kg". */
  sets: string[]
  /** True when more sets existed than the card shows. */
  truncatedSets: boolean
  notes: string | null
  pr: boolean
}

export interface SessionSnapshotModel {
  sessionId: string
  title: string
  dateLine: string
  metrics: SessionSnapshotMetric[]
  exercises: SessionSnapshotExercise[]
  hiddenExerciseCount: number
  sessionNotes: string | null
  footer: string
}

function formatSetLine(set: StrengthSet, units: Units): string {
  const prefix = set.setKind === 'warmup' ? 'Warm-up · '
    : set.setKind === 'drop' ? 'Drop · '
      : set.setKind === 'failure' ? 'Failure · ' : ''
  const parts: string[] = []
  if (set.reps !== null) parts.push(String(set.reps))
  if (set.weightKg !== null) parts.push(formatWeightKg(set.weightKg, units))
  if (set.durationSec !== null) parts.push(formatDuration(set.durationSec))
  if (set.distanceM !== null) parts.push(`${set.distanceM} m`)
  const body = parts.length === 0
    ? 'Not logged'
    : set.reps !== null && set.weightKg !== null
      ? `${set.reps} × ${formatWeightKg(set.weightKg, units)}`
      : set.reps !== null && parts.length === 1
        ? `${set.reps} reps`
        : parts.join(' · ')
  return `${prefix}${body}${set.rpe !== null ? ` · RPE ${set.rpe}` : ''}`
}

function cleanNotes(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function buildSessionSnapshotModel(
  session: StrengthSession,
  options: SessionSnapshotOptions,
): SessionSnapshotModel {
  const { units } = options
  const includeNotes = options.includeNotes === true
  const summary = summarizeSession(session)
  const exercises: SessionSnapshotExercise[] = session.exercises
    .slice()
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
    .slice(0, MAX_SNAPSHOT_EXERCISES)
    .map(exercise => {
      const orderedSets = exercise.sets.slice().sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
      const shownSets = orderedSets.slice(0, MAX_SNAPSHOT_SETS)
      return {
        name: exercise.exerciseName.trim() || 'Exercise',
        sets: shownSets.map(set => formatSetLine(set, units)),
        truncatedSets: orderedSets.length > shownSets.length,
        notes: includeNotes ? cleanNotes(exercise.notes) : null,
        pr: options.prExerciseIds?.has(exercise.exerciseId) ?? false,
      }
    })
  return {
    sessionId: session.id,
    title: session.name.trim() || 'Workout',
    dateLine: formatDateMedium(session.localDate),
    metrics: [
      { label: 'Exercises', value: String(summary.exercises) },
      { label: 'Working sets', value: String(summary.workingSets) },
      { label: 'Volume', value: formatVolumeKg(summary.volumeKg, units), emphasis: true },
      { label: 'Duration', value: formatDuration(summary.durationSec) },
    ],
    exercises,
    hiddenExerciseCount: Math.max(0, session.exercises.length - exercises.length),
    sessionNotes: includeNotes ? cleanNotes(session.notes) : null,
    footer: 'Made with Trakio',
  }
}

/** Plain-text fallback and screen-reader summary for the share card. */
export function sessionSnapshotText(model: SessionSnapshotModel): string {
  const lines = [`${model.title} — ${model.dateLine}`]
  lines.push(model.metrics.map(m => `${m.label}: ${m.value}`).join(' · '))
  for (const exercise of model.exercises) {
    const sets = exercise.sets.length > 0 ? ` — ${exercise.sets.join(', ')}${exercise.truncatedSets ? ', …' : ''}` : ''
    lines.push(`${exercise.name}${exercise.pr ? ' (PR)' : ''}${sets}`)
    if (exercise.notes) lines.push(`  Note: ${exercise.notes}`)
  }
  if (model.hiddenExerciseCount > 0) lines.push(`+${model.hiddenExerciseCount} more exercise${model.hiddenExerciseCount === 1 ? '' : 's'}`)
  if (model.sessionNotes) lines.push(`Notes: ${model.sessionNotes}`)
  lines.push(model.footer)
  return lines.join('\n')
}

export function sessionSnapshotAlt(model: SessionSnapshotModel): string {
  const metrics = model.metrics.map(m => `${m.label} ${m.value}`).join(', ')
  return `Workout summary image: ${model.title}, ${model.dateLine}, ${metrics}, ${model.exercises.length} exercise${model.exercises.length === 1 ? '' : 's'}`
}

// ─── Text + measurement helpers ──────────────────────────────────────────────

const font = (weight: number, size: number, family: string) => `${weight} ${size}px ${family}`
const W = SESSION_SNAPSHOT_WIDTH
const PAD = SESSION_SNAPSHOT_PADDING
const INNER = W - 2 * PAD
const GAP = 40

function ellipsize(ctx: SessionSnapshotCtx, text: string, maxWidth: number): string {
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

/** Word-wraps text, keeping paragraph breaks and ellipsizing at the line limit. */
export function wrapSessionText(ctx: SessionSnapshotCtx, text: string, maxWidth: number, maxLines: number): string[] {
  const out: string[] = []
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n')
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    let line = ''
    for (let word of words) {
      while (ctx.measureText(word).width > maxWidth && word.length > 1) {
        let n = word.length - 1
        while (n > 1 && ctx.measureText(word.slice(0, n)).width > maxWidth) n--
        if (line) { out.push(line); line = '' }
        out.push(word.slice(0, n))
        word = word.slice(n)
      }
      const candidate = line ? `${line} ${word}` : word
      if (ctx.measureText(candidate).width <= maxWidth) line = candidate
      else { out.push(line); line = word }
    }
    if (line || words.length === 0) out.push(line)
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  if (out.length > maxLines) {
    const kept = out.slice(0, maxLines)
    kept[maxLines - 1] = ellipsize(ctx, `${kept[maxLines - 1]} …`, maxWidth)
    return kept
  }
  return out
}

/** Lowers the pixel ratio so tall cards stay within mobile canvas limits. */
export function sessionSnapshotPixelRatio(height: number, screenRatio = 2, maxPixels = 16_000_000, maxSide = 16_000): number {
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1
  const dpr = Number.isFinite(screenRatio) && screenRatio > 0 ? Math.min(screenRatio, 2) : 1
  const byPixels = Math.sqrt(maxPixels / (W * safeHeight))
  const bySide = maxSide / Math.max(W, safeHeight)
  const ratio = Math.min(dpr, byPixels, bySide)
  return Math.max(0.25, Math.floor(ratio * 20) / 20)
}

// ─── Layout ──────────────────────────────────────────────────────────────────

const TITLE_SIZE = 60
const METRIC_ROW_H = 128
const EXERCISE_GAP = 26
const SET_LINE_H = 36
const EXERCISE_NOTES_LINE_H = 34
const SESSION_NOTES_LINE_H = 36

export interface SessionSnapshotExerciseLayout {
  name: string
  /** Wrapped lines for the set list (already formatted). */
  setLines: string[]
  noteLines: string[]
  pr: boolean
  top: number
  height: number
}

export interface SessionSnapshotLayout {
  width: number
  height: number
  title: { lines: string[]; y: number; size: number }
  dateY: number
  metrics: { y: number; rows: number; columns: number; rowHeight: number }
  exercisesTitleY: number
  exercises: SessionSnapshotExerciseLayout[]
  hiddenY: number | null
  sessionNotes: { y: number; lines: string[] } | null
  footerY: number
}

export function layoutSessionSnapshot(ctx: SessionSnapshotCtx, model: SessionSnapshotModel): SessionSnapshotLayout {
  let y = PAD + 28
  y += 26
  ctx.font = font(700, TITLE_SIZE, SESSION_FONTS.display)
  const titleLines = wrapSessionText(ctx, model.title.toUpperCase(), INNER, 2)
  const title = { lines: titleLines, y: y + TITLE_SIZE * 0.85, size: TITLE_SIZE }
  y += titleLines.length * (TITLE_SIZE * 1.08)
  const dateY = y + 34
  y += 46 + GAP

  const columns = 4
  const rows = Math.ceil(model.metrics.length / columns)
  const metrics = { y, rows, columns, rowHeight: METRIC_ROW_H }
  y += rows * metrics.rowHeight + 16

  const exercisesTitleY = y
  y += 58

  const exercises: SessionSnapshotExerciseLayout[] = []
  const setFont = font(400, 26, SESSION_FONTS.mono)
  ctx.font = setFont
  for (const exercise of model.exercises) {
    const top = y
    const nameText = exercise.pr ? `${exercise.name}  ·  PR` : exercise.name
    ctx.font = font(600, 34, SESSION_FONTS.display)
    const name = ellipsize(ctx, nameText.toUpperCase(), INNER)
    let blockHeight = 46
    const setText = exercise.sets.length > 0
      ? `${exercise.sets.join('   ·   ')}${exercise.truncatedSets ? '   ·   …' : ''}`
      : 'No sets recorded'
    ctx.font = setFont
    const setLines = wrapSessionText(ctx, setText, INNER, 3)
    blockHeight += setLines.length * SET_LINE_H
    let noteLines: string[] = []
    if (exercise.notes) {
      ctx.font = font(400, 24, SESSION_FONTS.body)
      noteLines = wrapSessionText(ctx, exercise.notes, INNER, 2)
      blockHeight += noteLines.length * EXERCISE_NOTES_LINE_H + 4
    }
    exercises.push({ name, setLines, noteLines, pr: exercise.pr, top, height: blockHeight })
    y += blockHeight + EXERCISE_GAP
  }

  let hiddenY: number | null = null
  if (model.hiddenExerciseCount > 0) {
    hiddenY = y + 6
    y += 42 + 16
  } else {
    y += 8
  }

  let sessionNotes: SessionSnapshotLayout['sessionNotes'] = null
  if (model.sessionNotes) {
    ctx.font = font(400, 26, SESSION_FONTS.body)
    const lines = wrapSessionText(ctx, model.sessionNotes, INNER, 8)
    sessionNotes = { y, lines }
    y += 46 + lines.length * SESSION_NOTES_LINE_H + 8
  }

  const footerY = y + 18
  const height = footerY + 110
  return { width: W, height, title, dateY, metrics, exercisesTitleY, exercises, hiddenY, sessionNotes, footerY }
}

// ─── Drawing ─────────────────────────────────────────────────────────────────

export function drawSessionSnapshot(
  ctx: SessionSnapshotCtx,
  model: SessionSnapshotModel,
  layout: SessionSnapshotLayout,
  theme: SessionSnapshotTheme,
): void {
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, layout.width, layout.height)

  ctx.font = font(700, 28, SESSION_FONTS.display)
  ctx.fillStyle = theme.accent
  ctx.fillText('TRAKIO', PAD, PAD + 22)

  layout.title.lines.forEach((line, index) => {
    ctx.font = font(700, layout.title.size, SESSION_FONTS.display)
    ctx.fillStyle = theme.text
    ctx.fillText(line, PAD, layout.title.y + index * layout.title.size * 1.08)
  })

  ctx.font = font(500, 30, SESSION_FONTS.body)
  ctx.fillStyle = theme.secondary
  ctx.fillText(model.dateLine, PAD, layout.dateY)

  // Metrics grid
  const m = layout.metrics
  const colW = INNER / m.columns
  model.metrics.forEach((metric, index) => {
    const col = index % m.columns
    const row = Math.floor(index / m.columns)
    const x = PAD + col * colW
    const top = m.y + row * m.rowHeight
    ctx.font = font(500, 22, SESSION_FONTS.body)
    ctx.fillStyle = theme.muted
    ctx.fillText(ellipsize(ctx, metric.label.toUpperCase(), colW - 18), x, top + 28)
    const size = metric.emphasis ? 52 : 48
    ctx.font = font(600, size, SESSION_FONTS.display)
    ctx.fillStyle = metric.emphasis ? theme.accent : theme.text
    ctx.fillText(ellipsize(ctx, metric.value, colW - 18), x, top + 88)
  })

  // Exercises section
  ctx.font = font(600, 28, SESSION_FONTS.display)
  ctx.fillStyle = theme.accent
  ctx.fillText('WORKOUT', PAD, layout.exercisesTitleY + 28)

  layout.exercises.forEach((exercise, index) => {
    const modelExercise = model.exercises[index]
    if (!modelExercise) return
    ctx.font = font(600, 34, SESSION_FONTS.display)
    ctx.fillStyle = exercise.pr ? theme.accent : theme.text
    ctx.fillText(exercise.name, PAD, exercise.top + 36)
    ctx.font = font(400, 26, SESSION_FONTS.mono)
    ctx.fillStyle = theme.secondary
    exercise.setLines.forEach((line, lineIndex) => {
      ctx.fillText(line, PAD, exercise.top + 78 + lineIndex * SET_LINE_H)
    })
    if (exercise.noteLines.length > 0) {
      ctx.font = font(400, 24, SESSION_FONTS.body)
      ctx.fillStyle = theme.muted
      const noteStart = exercise.top + 78 + exercise.setLines.length * SET_LINE_H + 8
      exercise.noteLines.forEach((line, lineIndex) => {
        ctx.fillText(line, PAD, noteStart + lineIndex * EXERCISE_NOTES_LINE_H)
      })
    }
    if (index < layout.exercises.length - 1) {
      ctx.strokeStyle = theme.line
      ctx.lineWidth = 2
      const lineY = exercise.top + exercise.height + EXERCISE_GAP / 2
      ctx.beginPath()
      ctx.moveTo(PAD, lineY)
      ctx.lineTo(PAD + INNER, lineY)
      ctx.stroke()
    }
  })

  if (!model.exercises.length) {
    ctx.font = font(400, 26, SESSION_FONTS.body)
    ctx.fillStyle = theme.muted
    ctx.fillText('No exercises recorded.', PAD, layout.exercisesTitleY + 86)
  }

  if (layout.hiddenY !== null && model.hiddenExerciseCount > 0) {
    ctx.font = font(500, 24, SESSION_FONTS.body)
    ctx.fillStyle = theme.muted
    ctx.fillText(`+${model.hiddenExerciseCount} more exercise${model.hiddenExerciseCount === 1 ? '' : 's'}`, PAD, layout.hiddenY + 26)
  }

  const notesLayout = layout.sessionNotes
  if (notesLayout && model.sessionNotes) {
    ctx.font = font(600, 24, SESSION_FONTS.body)
    ctx.fillStyle = theme.muted
    ctx.fillText('NOTES', PAD, notesLayout.y + 26)
    ctx.font = font(400, 26, SESSION_FONTS.body)
    ctx.fillStyle = theme.secondary
    notesLayout.lines.forEach((line, index) => {
      ctx.fillText(line, PAD, notesLayout.y + 68 + index * SESSION_NOTES_LINE_H)
    })
  }

  // Footer
  ctx.fillStyle = theme.line
  ctx.fillRect(PAD, layout.footerY, INNER, 2)
  ctx.font = font(600, 30, SESSION_FONTS.display)
  ctx.fillStyle = theme.accent
  ctx.fillText(model.footer, PAD, layout.footerY + 56)
}

// ─── Browser image export ────────────────────────────────────────────────────

export interface SessionSnapshotImage {
  blob: Blob
  width: number
  height: number
}

const FONT_FACES = [
  '700 60px Oswald', '600 34px Oswald', '600 28px Oswald',
  '400 26px "DM Sans"', '500 24px "DM Sans"', '400 26px "DM Mono"',
]

async function waitForSessionFonts(timeoutMs = 2500): Promise<void> {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined
  if (!fonts) return
  const load = Promise.all(FONT_FACES.map(face => fonts.load(face).catch(() => []))).then(() => fonts.ready)
  await Promise.race([load, new Promise(resolve => setTimeout(resolve, timeoutMs))])
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The image could not be encoded.'))), 'image/png')
  })
}

export async function renderSessionSnapshotImage(
  model: SessionSnapshotModel,
  theme: SessionSnapshotTheme,
): Promise<SessionSnapshotImage> {
  await waitForSessionFonts()
  const measureCanvas = document.createElement('canvas')
  measureCanvas.width = 1
  measureCanvas.height = 1
  const measure = measureCanvas.getContext('2d')
  if (!measure) throw new Error('This device can’t draw images.')
  const layout = layoutSessionSnapshot(measure as unknown as SessionSnapshotCtx, model)
  const ratio = sessionSnapshotPixelRatio(layout.height, typeof window !== 'undefined' ? window.devicePixelRatio : 1)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(layout.width * ratio)
  canvas.height = Math.round(layout.height * ratio)
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This device can’t draw an image this large.')
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    drawSessionSnapshot(ctx as unknown as SessionSnapshotCtx, model, layout, theme)
    const blob = await canvasToBlob(canvas)
    return { blob, width: canvas.width, height: canvas.height }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/** Safe download file name for a session share card. */
export function sessionSnapshotFileName(session: StrengthSession): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(session.localDate) ? session.localDate : 'workout'
  const slug = session.name.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workout'
  return `trakio-workout-${date}-${slug}.png`
}
