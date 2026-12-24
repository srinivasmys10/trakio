import type { ExerciseType } from '../../types'
import type { CanonicalMuscle } from '../muscles'

// Pure notational helpers for Cadence. Exercises become notes with a shape
// (exercise type), pitch (primary muscle), and solid/outline state (done).

export type NoteShape = 'round' | 'diamond' | 'square' | 'triangle' | 'cross' | 'ring'
export type NoteTone = 'ink' | 'blue' | 'red' | 'gold' | 'teal' | 'violet'

export const NOTE_SHAPES: readonly NoteShape[] = ['round', 'diamond', 'square', 'triangle', 'cross', 'ring']

export function noteShape(type: ExerciseType): NoteShape {
  switch (type) {
    case 'upper_body': return 'diamond'
    case 'lower_body': return 'square'
    case 'core': return 'triangle'
    case 'cardio': return 'ring'
    case 'full_body': return 'cross'
    case 'flexibility': return 'round'
    default: return 'round'
  }
}

export function noteTone(type: ExerciseType, muscles: readonly CanonicalMuscle[]): NoteTone {
  switch (type) {
    case 'upper_body': return 'blue'
    case 'lower_body': return 'red'
    case 'core': return 'gold'
    case 'cardio': return 'violet'
    case 'full_body': return 'teal'
    case 'flexibility': return 'teal'
    default: return muscles.length > 0 ? 'ink' : 'ink'
  }
}

const MUSCLE_PITCH: Record<CanonicalMuscle, number> = {
  quads: 0, hamstrings: 0, glutes: 1, calves: 1, adductors: 1,
  core: 2, obliques: 2, 'lower back': 2, 'hip flexors': 2,
  chest: 3, lats: 3, 'upper back': 3, forearms: 4,
  back: 4, shoulders: 4, triceps: 4, biceps: 4,
  traps: 5, 'full body': 5, cardio: 6,
}

/** Staff pitch 0 (low) … 6 (high) from the primary mover. */
export function notePitch(muscles: readonly CanonicalMuscle[]): number {
  const primary = muscles[0]
  return primary ? MUSCLE_PITCH[primary] ?? 3 : 3
}

export interface CadenceSlotLike {
  id: number
  done: boolean
  sets: number
  exercise: {
    exerciseType: ExerciseType
    muscles: readonly CanonicalMuscle[]
  }
}

export interface CadenceNoteLayout {
  slotId: number
  index: number
  xPct: number
  yPct: number
  pitch: number
  shape: NoteShape
  tone: NoteTone
  done: boolean
  sets: number
}

/** Position each slot inside a measure (x) and on the staff (y, as a percent). */
export function layoutNotes(slots: readonly CadenceSlotLike[]): CadenceNoteLayout[] {
  const count = slots.length
  return slots.map((slot, index) => {
    const exercise = slot.exercise
    const pitch = notePitch(exercise.muscles)
    const xPct = count <= 1 ? 50 : 13 + (index / (count - 1)) * 74
    return {
      slotId: slot.id,
      index,
      xPct,
      yPct: 84 - pitch * 11,
      pitch,
      shape: noteShape(exercise.exerciseType),
      tone: noteTone(exercise.exerciseType, exercise.muscles),
      done: slot.done,
      sets: Math.max(1, slot.sets),
    }
  })
}

// ─── Run ribbons ────────────────────────────────────────────────────────────

export interface RibbonRun {
  distanceM?: number | null
  durationS?: number | null
}

export interface RibbonShape {
  path: string
  strokeWidth: number
  xEnd: number
  amplitude: number
  waves: number
  km: number
  paceSecPerKm: number | null
}

/**
 * A wavy ribbon for a day's runs: longer runs reach further and stroke wider,
 * faster pace adds a little amplitude and wave density. null when unmeasured.
 */
export function ribbonShape(runs: readonly RibbonRun[]): RibbonShape | null {
  const measured = runs.filter(run => (run.distanceM ?? 0) > 0 || (run.durationS ?? 0) > 0)
  if (measured.length === 0) return null
  const distanceM = measured.reduce((sum, run) => sum + (run.distanceM ?? 0), 0)
  const durationS = measured.reduce((sum, run) => sum + (run.durationS ?? 0), 0)
  const km = distanceM / 1000
  const paceSecPerKm = distanceM > 0 && durationS > 0 ? durationS / km : null
  const paceBoost = paceSecPerKm !== null ? Math.max(0, (330 - paceSecPerKm) / 80) : 0
  const xEnd = Math.min(100, Math.max(22, 24 + km * 9))
  const amplitude = Math.min(7.5, 2 + Math.log1p(km) * 1.7 + paceBoost)
  const waves = Math.max(1.5, Math.min(7, 1.6 + km / 3))
  const samples = 28
  const points: Array<{ x: number; y: number }> = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    points.push({
      x: t * xEnd,
      y: 13 + Math.sin(t * waves * Math.PI * 2) * amplitude,
    })
  }
  return {
    path: points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' '),
    strokeWidth: Math.min(8, Math.max(2.6, 2.4 + km * 1.3)),
    xEnd,
    amplitude,
    waves,
    km,
    paceSecPerKm,
  }
}

// ─── Motif Index cards ──────────────────────────────────────────────────────

export interface MotifNote {
  x: number
  y: number
  shape: NoteShape
  tone: NoteTone
  filled: boolean
}

export interface MotifExercise {
  id: number
  exerciseType: ExerciseType
  muscles: readonly CanonicalMuscle[]
}

/** Deterministic four-to-six note motif for an exercise card. */
export function motifFor(exercise: MotifExercise): MotifNote[] {
  const seed = Math.abs(Math.round(exercise.id)) * 2654435761
  const count = 4 + (seed % 3)
  const baseShape = noteShape(exercise.exerciseType)
  const baseTone = noteTone(exercise.exerciseType, exercise.muscles)
  const basePitch = notePitch(exercise.muscles)
  const shapes: readonly NoteShape[] = [baseShape, 'round', 'diamond', 'square', 'triangle', 'ring', 'cross']
  const tones: readonly NoteTone[] = [baseTone, 'blue', 'red', 'gold', 'teal', 'violet', 'ink']
  const notes: MotifNote[] = []
  for (let i = 0; i < count; i++) {
    const mix = (seed >> (i * 3)) & 7
    const pitch = (basePitch + (i === 0 ? 0 : (mix % 5) - 2) + 7) % 7
    notes.push({
      x: count <= 1 ? 50 : 12 + (i / (count - 1)) * 76,
      y: 76 - pitch * 9.5,
      shape: i === 0 ? baseShape : shapes[(i + mix) % shapes.length],
      tone: i === 0 ? baseTone : tones[(i + (mix % 2)) % tones.length],
      filled: i === 0 || ((seed >> (i * 2)) & 1) === 1,
    })
  }
  return notes
}

/** How many exercises in a week are already sounded (done). */
export function soundedCount(slots: ReadonlyArray<{ done: boolean }>): number {
  return slots.filter(slot => slot.done).length
}

export function formatKm(metres: number | null | undefined): string {
  if (!metres || metres <= 0) return ''
  return `${Math.round(metres / 100) / 10} km`
}
