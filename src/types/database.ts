// ─── Database row types ───────────────────────────────────────────────────────
// Single source of truth for the Postgres table shapes. Mirrors the committed
// schema in supabase/migrations. Regenerate/update this file when the schema
// changes instead of re-declaring row shapes inside lib modules.

export interface UserProfileRow {
  id: string
  username: string | null
  created_at?: string
}

export interface ExerciseLibraryRow {
  id: number
  name: string
  description: string
  exercise_type: string
  impact_areas: string[] | null
  default_sets: number
  default_reps: string
  audio_url: string | null
  sort_order: number
  created_by: string | null
  created_at: string
}

export interface WorkoutPlanRow {
  id: number
  user_id: string
  week_start: string
  weekday: string
  exercise_id: number
  custom_sets: number | null
  custom_reps: string | null
  notes: string
  sort_order: number
  completed: boolean
  completed_at: string | null
  created_at: string
}

export interface WorkoutPlanRowWithExercise extends WorkoutPlanRow {
  exercise_library: ExerciseLibraryRow | null
}

export interface WorkoutDayCompletionRow {
  id: number
  user_id: string
  week_start: string
  weekday: string
  completed: boolean
  completed_at: string | null
}
