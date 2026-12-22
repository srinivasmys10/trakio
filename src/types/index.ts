// ─── Auth types ───────────────────────────────────────────────────────────────

export interface AuthUser {
  id: string
  email?: string | undefined
  name?: string | undefined  // from user_metadata.full_name (Google)
  avatarUrl?: string | undefined  // from user_metadata.avatar_url  (Google)
  provider: string              // 'email' | 'google'
}

export interface AuthState {
  user: AuthUser | null
  loading: boolean
}

// ─── Navigation types ─────────────────────────────────────────────────────────

export type NavId = 'workout' | 'marathon'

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

export const EXERCISE_TYPE_LABELS: Record<ExerciseType, { label: string; icon: string; color: string; border: string; bg: string }> = {
  upper_body: { label: 'Upper Body', icon: '💪', color: 'var(--blue)', border: 'rgba(255,255,255,0.35)', bg: 'rgba(255,255,255,0.08)' },
  lower_body: { label: 'Lower Body', icon: '🦵', color: 'var(--purple)', border: 'rgba(255,154,31,0.35)', bg: 'rgba(255,154,31,0.08)' },
  core: { label: 'Core', icon: '🎯', color: 'var(--amber)', border: 'rgba(255,154,31,0.35)', bg: 'rgba(255,154,31,0.08)' },
  cardio: { label: 'Cardio', icon: '🏃', color: 'var(--red)', border: 'rgba(248,113,113,0.35)', bg: 'rgba(248,113,113,0.08)' },
  full_body: { label: 'Full Body', icon: '⚡', color: 'var(--yellow)', border: 'rgba(250,204,21,0.35)', bg: 'rgba(250,204,21,0.08)' },
  flexibility: { label: 'Flexibility', icon: '🧘', color: 'var(--green)', border: 'rgba(185,249,79,0.35)', bg: 'rgba(185,249,79,0.08)' },
  other: { label: 'Other', icon: '🏅', color: 'var(--text-muted)', border: 'var(--border)', bg: 'var(--surface)' },
}

export interface ExerciseLibraryItem {
  id: number
  name: string
  description: string
  exercise_type: ExerciseType
  impact_areas: string[]      // e.g. ['chest','triceps']
  default_sets: number
  default_reps: string        // e.g. "8-12" or "30 sec"
  audio_url: string | null    // Supabase Storage public URL
  sort_order: number
  created_at: string
}

export type NewExerciseLibraryItem = Omit<ExerciseLibraryItem, 'id' | 'created_at'>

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
  completed_at: string
}
