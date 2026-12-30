import {
  isExerciseDifficulty, isExerciseType, type ExerciseLibraryItem, type StrengthSession,
  type StrengthSessionSource, type StrengthSet, type StrengthSetKind, type WorkoutSlot, type Weekday,
} from '../types'
import type {
  ExerciseLibraryRow, StrengthSessionRowWithChildren, WorkoutPlanRowWithExercise,
  WorkoutDayCompletionRow,
} from '../types/rows'
import type { DayCompletion } from '../types'

/** Map an exercise_library row to the domain type, guarding unknown enum values. */
export function rowToExercise(row: ExerciseLibraryRow): ExerciseLibraryItem {
  return {
    id:            row.id,
    name:          row.name,
    description:   row.description ?? '',
    exercise_type: isExerciseType(row.exercise_type) ? row.exercise_type : 'other',
    impact_areas:  Array.isArray(row.impact_areas) ? row.impact_areas : [],
    default_sets:  row.default_sets,
    default_reps:  row.default_reps,
    sort_order:    row.sort_order,
    created_by:    row.created_by,
    created_at:    row.created_at,
    slug:              row.slug ?? null,
    primary_muscles:   Array.isArray(row.primary_muscles) ? row.primary_muscles : [],
    secondary_muscles: Array.isArray(row.secondary_muscles) ? row.secondary_muscles : [],
    equipment:         Array.isArray(row.equipment) ? row.equipment : [],
    difficulty:        isExerciseDifficulty(row.difficulty) ? row.difficulty : null,
    instructions:      Array.isArray(row.instructions) ? row.instructions : [],
    aliases:           Array.isArray(row.aliases) ? row.aliases : [],
    is_starter:        row.is_starter === true,
  }
}

/** Map a joined workout_plans row to a WorkoutSlot, tolerating a missing relation. */
export function rowToSlot(row: WorkoutPlanRowWithExercise): WorkoutSlot {
  const ex = row.exercise_library
  const exercise: ExerciseLibraryItem = ex
    ? rowToExercise(ex)
    : {
        id: row.exercise_id, name: 'Unknown exercise', description: '',
        exercise_type: 'other', impact_areas: [], default_sets: 0, default_reps: '',
        sort_order: 0, created_by: null, created_at: row.created_at,
        slug: null, primary_muscles: [], secondary_muscles: [], equipment: [],
        difficulty: null, instructions: [], aliases: [], is_starter: false,
      }
  return {
    id: row.id,
    user_id: row.user_id,
    week_start: row.week_start,
    weekday: row.weekday as Weekday,
    exercise_id: row.exercise_id,
    custom_sets: row.custom_sets ?? null,
    custom_reps: row.custom_reps ?? null,
    notes: row.notes ?? '',
    sort_order: row.sort_order,
    // Completion is represented by a timestamp; the domain keeps a boolean.
    completed: row.completed_at !== null,
    created_at: row.created_at,
    exercise,
  }
}

export function rowToDayCompletion(row: WorkoutDayCompletionRow): DayCompletion {
  return {
    id: row.id,
    user_id: row.user_id,
    week_start: row.week_start,
    weekday: row.weekday as Weekday,
    completed: row.completed_at !== null,
    completed_at: row.completed_at,
  }
}

/** A day is complete when it has at least one slot and every slot is completed. */
export function deriveDayCompletion(daySlots: Pick<WorkoutSlot, 'completed'>[]): boolean {
  return daySlots.length > 0 && daySlots.every(s => s.completed)
}

/** Only accept https avatar URLs from known identity-provider hosts. */
export function safeAvatarUrl(url: string | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return null
    const host = u.hostname.toLowerCase()
    const allowed = host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com') ||
      host === 'avatars.githubusercontent.com' || host === 'github.com'
    return allowed ? u.toString() : null
  } catch {
    return null
  }
}

const STRENGTH_SET_KINDS = new Set<StrengthSetKind>(['working', 'warmup', 'drop', 'failure'])
const STRENGTH_SOURCES = new Set<StrengthSessionSource>(['manual', 'import', 'template'])

function finiteOrNull(value: number | null | undefined): number | null {
  return value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value)
}

/** Map a joined strength_sessions row into the domain session, sorting children by position. */
export function rowToStrengthSession(row: StrengthSessionRowWithChildren): StrengthSession {
  const children = Array.isArray(row.strength_session_exercises) ? row.strength_session_exercises : []
  return {
    id: row.id,
    name: row.name ?? 'Workout',
    notes: row.notes ?? null,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    durationSec: Number(row.duration_s) || 0,
    timezone: row.timezone,
    localDate: row.local_date,
    isDeload: row.is_deload === true,
    source: STRENGTH_SOURCES.has(row.source as StrengthSessionSource)
      ? row.source as StrengthSessionSource
      : 'manual',
    sourceUid: row.source_uid ?? null,
    clientUpdatedAt: row.client_updated_at,
    updatedAt: row.updated_at,
    exercises: [...children]
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
      .map(exercise => ({
        id: exercise.id,
        exerciseId: Number(exercise.exercise_id),
        exerciseName: exercise.exercise_name,
        position: exercise.position,
        notes: exercise.notes ?? null,
        restSec: finiteOrNull(exercise.rest_s),
        sets: (Array.isArray(exercise.strength_sets) ? exercise.strength_sets : [])
          .map((set): StrengthSet => ({
            id: set.id,
            position: set.position,
            reps: finiteOrNull(set.reps),
            weightKg: finiteOrNull(set.weight_kg),
            setKind: STRENGTH_SET_KINDS.has(set.set_kind as StrengthSetKind)
              ? set.set_kind as StrengthSetKind
              : 'working',
            rpe: finiteOrNull(set.rpe),
            rir: finiteOrNull(set.rir),
            durationSec: finiteOrNull(set.duration_s),
            distanceM: finiteOrNull(set.distance_m),
            repsLeft: finiteOrNull(set.reps_left),
            repsRight: finiteOrNull(set.reps_right),
            note: set.note ?? null,
          }))
          .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)),
      })),
  }
}
