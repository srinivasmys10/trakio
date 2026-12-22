import {
  isExerciseType, type ExerciseLibraryItem, type WorkoutSlot, type Weekday,
} from '../types'
import type {
  ExerciseLibraryRow, WorkoutPlanRowWithExercise, WorkoutDayCompletionRow,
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
    audio_url:     row.audio_url,
    sort_order:    row.sort_order,
    created_by:    row.created_by,
    created_at:    row.created_at,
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
        audio_url: null, sort_order: 0, created_by: null, created_at: row.created_at,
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

/**
 * Only accept media URLs pointing at our Supabase Storage bucket. Prevents a
 * malicious shared-library row from making every viewer's browser request an
 * arbitrary third-party URL.
 */
export function isBucketAudioUrl(url: string | null | undefined, baseUrl: string): url is string {
  if (!url || !baseUrl) return false
  try {
    const u = new URL(url)
    const base = new URL(baseUrl)
    return u.origin === base.origin &&
      u.pathname.startsWith('/storage/v1/object/public/exercise-audio/')
  } catch {
    return false
  }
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
