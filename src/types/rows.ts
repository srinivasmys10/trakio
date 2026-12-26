// Generated-database row aliases used by the data layer and mappers.
// Shapes come from src/types/supabase.ts (regenerate with `npm run db:types`).
import type { Database } from './supabase'

type PublicTables = Database['public']['Tables']

export type UserProfileRow = PublicTables['user_profiles']['Row']
export type ExerciseLibraryRow = PublicTables['exercise_library']['Row']
export type WorkoutPlanRow = PublicTables['workout_plans']['Row']
export type WorkoutDayCompletionRow = PublicTables['workout_day_completions']['Row']
export type MarathonCompletionRow = PublicTables['marathon_completions']['Row']
export type ExerciseFavouriteRow = PublicTables['exercise_favourites']['Row']
export type MarathonRunLogRow = PublicTables['marathon_run_logs']['Row']
export type ArcadeXpEventRow = PublicTables['arcade_xp_events']['Row']
export type RunningEnrollmentRow = PublicTables['running_enrollments']['Row']
export type FreeRunRow = PublicTables['free_runs']['Row']
export type SavedWeekSplitRow = PublicTables['saved_week_splits']['Row']
export type HiddenExerciseRow = PublicTables['hidden_exercises']['Row']
export type FeatureRequestRow = PublicTables['feature_requests']['Row']
export type UserModeStateRow = PublicTables['user_mode_state']['Row']
export type RunActivityRow = PublicTables['run_activities']['Row']
export type RunActivitySplitRow = PublicTables['run_activity_splits']['Row']
export type RunActivityStreamRow = PublicTables['run_activity_streams']['Row']
export type RunActivityTombstoneRow = PublicTables['run_activity_tombstones']['Row']

export type WorkoutPlanRowWithExercise = WorkoutPlanRow & {
  exercise_library: ExerciseLibraryRow | null
}
