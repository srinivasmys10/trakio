// ─── Auth types ───────────────────────────────────────────────────────────────

export interface AuthUser {
  id: string
  email?: string | undefined
  name?: string | undefined  // from user_metadata.full_name (Google)
  avatarUrl?: string | undefined  // from user_metadata.avatar_url  (Google, validated before render)
  provider: string              // 'email' | 'google'
}

export interface AuthState {
  user: AuthUser | null
  loading: boolean
}

// ─── Navigation types ─────────────────────────────────────────────────────────

export type NavId = 'workout' | 'running' | 'features'

export interface NavItem {
  id: NavId
  label: string
  icon: string
}

// ─── Component prop types ─────────────────────────────────────────────────────

export interface CardProps {
  children: React.ReactNode
  style?: React.CSSProperties
  accent?: string
}

export interface UserMenuProps {
  user: AuthUser
  onSignOut: () => Promise<void>
}

// ─── Theme ────────────────────────────────────────────────────────────────────

export type Theme = 'dark' | 'light'

// ─── Shared weekday types ─────────────────────────────────────────────────────

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export type Weekday = typeof WEEKDAYS[number]

// ─── Exercise Library / Workout Planner types ─────────────────────────────────

export type ExerciseType =
  | 'upper_body' | 'lower_body' | 'core' | 'cardio' | 'full_body' | 'flexibility' | 'other'

export const EXERCISE_TYPES: ExerciseType[] = [
  'upper_body', 'lower_body', 'core', 'cardio', 'full_body', 'flexibility', 'other',
]

export interface ExerciseTypeInfo {
  label: string
  icon: string
  color: string
  border: string
  bg: string
}

export const EXERCISE_TYPE_LABELS: Record<ExerciseType, ExerciseTypeInfo> = {
  upper_body: { label: 'Upper Body', icon: 'workout', color: 'var(--blue)', border: 'color-mix(in srgb, var(--blue) 35%, transparent)', bg: 'color-mix(in srgb, var(--blue) 8%, transparent)' },
  lower_body: { label: 'Lower Body', icon: 'running', color: 'var(--purple)', border: 'color-mix(in srgb, var(--purple) 35%, transparent)', bg: 'color-mix(in srgb, var(--purple) 8%, transparent)' },
  core: { label: 'Core', icon: 'target', color: 'var(--amber)', border: 'color-mix(in srgb, var(--amber) 35%, transparent)', bg: 'color-mix(in srgb, var(--amber) 8%, transparent)' },
  cardio: { label: 'Cardio', icon: 'running', color: 'var(--red)', border: 'color-mix(in srgb, var(--red) 35%, transparent)', bg: 'color-mix(in srgb, var(--red) 8%, transparent)' },
  full_body: { label: 'Full Body', icon: 'spark', color: 'var(--yellow)', border: 'color-mix(in srgb, var(--yellow) 35%, transparent)', bg: 'color-mix(in srgb, var(--yellow) 8%, transparent)' },
  flexibility: { label: 'Flexibility', icon: 'route', color: 'var(--green)', border: 'color-mix(in srgb, var(--green) 35%, transparent)', bg: 'color-mix(in srgb, var(--green) 8%, transparent)' },
  other: { label: 'Other', icon: 'flag', color: 'var(--text-muted)', border: 'var(--border)', bg: 'var(--surface)' },
}

export function isExerciseType(v: unknown): v is ExerciseType {
  return typeof v === 'string' && (EXERCISE_TYPES as string[]).includes(v)
}

/** Safe label lookup: unknown DB values fall back to `other` instead of crashing render. */
export function exerciseTypeInfo(type: string | null | undefined): ExerciseTypeInfo {
  return isExerciseType(type) ? EXERCISE_TYPE_LABELS[type] : EXERCISE_TYPE_LABELS.other
}

export interface ExerciseLibraryItem {
  id: number
  name: string
  description: string
  exercise_type: ExerciseType
  impact_areas: string[]      // e.g. ['chest','triceps']
  default_sets: number
  default_reps: string        // e.g. "8-12" or "30 sec"
  sort_order: number
  created_by: string | null   // owner user id (null for legacy rows)
  created_at: string
  /** True for an offline local draft that has not been published to the shared library. */
  is_draft?: boolean
}

export type NewExerciseLibraryItem = Omit<ExerciseLibraryItem, 'id' | 'created_at' | 'created_by'>

export interface WorkoutSlot {
  id: number
  user_id: string
  week_start: string
  weekday: Weekday
  exercise_id: number
  custom_sets: number | null
  custom_reps: string | null
  notes: string
  sort_order: number
  completed: boolean           // per-exercise completion
  created_at: string
  exercise: ExerciseLibraryItem   // joined
}

export type NewWorkoutSlot = Omit<WorkoutSlot, 'id' | 'user_id' | 'created_at' | 'exercise' | 'completed'>

export interface DayCompletion {
  id: number
  user_id: string
  week_start: string
  weekday: Weekday
  completed: boolean
  completed_at: string | null
}
