import type {
  ExerciseLibraryItem, StrengthSessionInput, StrengthSessionSource, Weekday, WorkoutSlot, WorkoutTemplate, WorkoutTemplateExercise,
} from '../types'
import {
  STRENGTH_LIMITS, createEmptySession, newStrengthExercise, parseRepsHint, parseSetsHint, sanitizeSession,
} from './strengthModel'

// ─── Workout template expansion (Phase 2E) ───────────────────────────────────
// Matches template exercise names (or aliases) to the user's exercise library.
// Unmatched entries are surfaced to the user; templates never create
// exercises, leave entries silently incomplete, or overwrite names.

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

/** All normalized names an exercise can be matched by. */
export function exerciseSearchNames(exercise: Pick<ExerciseLibraryItem, 'name' | 'aliases'>): string[] {
  const names = [exercise.name, ...(exercise.aliases ?? [])]
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of names) {
    const key = normalizeName(name ?? '')
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out
}

export interface TemplateMatch {
  templateExercise: WorkoutTemplateExercise
  exercise: ExerciseLibraryItem
}

export interface TemplateExpansion {
  template: WorkoutTemplate
  matched: TemplateMatch[]
  unmatched: WorkoutTemplateExercise[]
}

/**
 * Resolves a template against the library. Exact normalized name/alias matches
 * are preferred; aliases are checked after names so a canonical exercise wins.
 */
export function expandWorkoutTemplate(
  template: WorkoutTemplate,
  library: readonly ExerciseLibraryItem[],
): TemplateExpansion {
  const byName = new Map<string, ExerciseLibraryItem>()
  for (const exercise of library) {
    if (typeof exercise.id !== 'number' || exercise.id <= 0) continue
    for (const name of exerciseSearchNames(exercise)) {
      const existing = byName.get(name)
      if (!existing) byName.set(name, exercise)
      else if (normalizeName(existing.name) !== name && normalizeName(exercise.name) === name) {
        byName.set(name, exercise)
      }
    }
  }
  const matched: TemplateMatch[] = []
  const unmatched: WorkoutTemplateExercise[] = []
  for (const templateExercise of template.exercises) {
    const names = [templateExercise.name, ...(templateExercise.aliases ?? [])]
    let found: ExerciseLibraryItem | null = null
    for (const name of names) {
      const exercise = byName.get(normalizeName(name))
      if (exercise) { found = exercise; break }
    }
    if (found) matched.push({ templateExercise, exercise: found })
    else unmatched.push(templateExercise)
  }
  return { template, matched, unmatched }
}

export interface TemplateSessionOptions {
  now?: Date
  timezone?: string
  localDate?: string
  name?: string
  source?: StrengthSessionSource
  sourceUid?: string | null
}

/**
 * Creates a new draft session from matched template entries. Positions and
 * set counts are clamped to schema limits; every child gets a fresh UUID.
 */
export function createSessionFromTemplate(
  template: WorkoutTemplate,
  matches: readonly TemplateMatch[],
  options: TemplateSessionOptions = {},
): StrengthSessionInput {
  const session = createEmptySession({
    now: options.now,
    timezone: options.timezone,
    localDate: options.localDate,
    name: options.name?.trim() || template.name,
    source: options.source ?? 'template',
    // Template ids are not unique per session; only use a caller-supplied
    // source_uid so starting the same template twice never hits the
    // (user_id, source, source_uid) unique index.
    sourceUid: options.sourceUid ?? null,
  })
  const limited = matches.slice(0, STRENGTH_LIMITS.maxExercises)
  session.exercises = limited.map((match, index) => newStrengthExercise(
    match.exercise.id,
    match.exercise.name,
    index,
    {
      sets: Math.min(STRENGTH_LIMITS.maxSetsPerExercise, Math.max(1, Math.round(match.templateExercise.sets))),
      reps: Math.min(STRENGTH_LIMITS.maxReps, Math.max(0, Math.round(match.templateExercise.reps))),
      restSec: match.templateExercise.restSec ?? null,
      notes: match.templateExercise.notes ?? null,
    },
  ))
  return sanitizeSession(session)
}

export function templateExerciseCount(template: WorkoutTemplate): number {
  return template.exercises.length
}

export interface TemplateWeekEntry {
  weekday: Weekday
  exerciseId: number
  sortOrder: number
  customSets: number | null
  customReps: string | null
  notes: string
}

/**
 * Builds planner slot entries for applying matched template exercises to a
 * weekday. Existing slots on that day are kept; new rows follow their sort
 * order. Sets/reps/notes are carried over so the applied plan remains editable
 * in the normal planner.
 */
export function templateToWeekEntries(
  matches: readonly TemplateMatch[],
  weekday: Weekday,
  existingSlots: readonly Pick<WorkoutSlot, 'weekday' | 'sort_order'>[] = [],
): TemplateWeekEntry[] {
  const maxOrder = existingSlots
    .filter(slot => slot.weekday === weekday)
    .reduce((max, slot) => Math.max(max, slot.sort_order), 0)
  return matches.slice(0, STRENGTH_LIMITS.maxExercises).map((match, index) => ({
    weekday,
    exerciseId: match.exercise.id,
    sortOrder: maxOrder + index + 1,
    customSets: Math.min(STRENGTH_LIMITS.maxSetsPerExercise, Math.max(1, Math.round(match.templateExercise.sets))),
    customReps: String(Math.min(STRENGTH_LIMITS.maxReps, Math.max(0, Math.round(match.templateExercise.reps)))),
    notes: match.templateExercise.notes?.trim() ?? '',
  }))
}

export function templateToSessionInput(
  template: WorkoutTemplate,
  library: readonly ExerciseLibraryItem[],
  options: TemplateSessionOptions = {},
): { session: StrengthSessionInput; expansion: TemplateExpansion } {
  const expansion = expandWorkoutTemplate(template, library)
  return { session: createSessionFromTemplate(template, expansion.matched, options), expansion }
}

export interface PlanDaySessionResult {
  session: StrengthSessionInput
  skippedDraftExercises: string[]
}

/** Builds a draft session from a planner day's slots (published exercises only). */
export function createSessionFromPlanSlots(
  slots: readonly WorkoutSlot[],
  weekday: string,
  options: TemplateSessionOptions = {},
): PlanDaySessionResult {
  const ordered = [...slots].sort((a, b) => a.sort_order - b.sort_order)
  const skippedDraftExercises: string[] = []
  const usable = ordered.filter(slot => {
    if (slot.exercise_id > 0 && slot.exercise.id > 0) return true
    skippedDraftExercises.push(slot.exercise.name)
    return false
  })
  const session = createEmptySession({
    now: options.now,
    timezone: options.timezone,
    localDate: options.localDate,
    name: options.name?.trim() || `${weekday} workout`,
    source: options.source ?? 'manual',
    sourceUid: options.sourceUid ?? null,
  })
  session.exercises = usable.slice(0, STRENGTH_LIMITS.maxExercises).map((slot, index) => newStrengthExercise(
    slot.exercise_id,
    slot.exercise.name,
    index,
    {
      sets: parseSetsHint(slot.custom_sets ?? slot.exercise.default_sets, 3),
      reps: parseRepsHint(slot.custom_reps ?? slot.exercise.default_reps, 8),
      restSec: null,
      notes: slot.notes?.trim() ? slot.notes.trim() : null,
    },
  ))
  return { session: sanitizeSession(session), skippedDraftExercises }
}
