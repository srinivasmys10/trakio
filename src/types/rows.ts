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

export type WorkoutPlanRowWithExercise = WorkoutPlanRow & {
  exercise_library: ExerciseLibraryRow | null
}
