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

export type ExerciseDifficulty = 'beginner' | 'intermediate' | 'advanced'

export const EXERCISE_DIFFICULTIES: ExerciseDifficulty[] = ['beginner', 'intermediate', 'advanced']

export function isExerciseDifficulty(value: unknown): value is ExerciseDifficulty {
  return value === 'beginner' || value === 'intermediate' || value === 'advanced'
}

export interface ExerciseLibraryItem {
  id: number
  name: string
  description: string
  exercise_type: ExerciseType
  impact_areas: string[]      // e.g. ['chest','triceps'] (legacy free-text fields kept)
  default_sets: number
  default_reps: string        // e.g. "8-12" or "30 sec"
  sort_order: number
  created_by: string | null   // owner user id (null for legacy/starter rows)
  created_at: string
  // Structured metadata (Phase 1C). Optional for rows cached before the
  // migration; mappers and helpers normalize them to safe defaults.
  slug?: string | null
  primary_muscles?: string[]
  secondary_muscles?: string[]
  equipment?: string[]
  difficulty?: ExerciseDifficulty | null
  instructions?: string[]
  aliases?: string[]
  is_starter?: boolean
  /** True for an offline local draft that has not been published to the shared library. */
  is_draft?: boolean
}

export type ExerciseMetadataInput = Partial<Pick<
  ExerciseLibraryItem,
  'slug' | 'primary_muscles' | 'secondary_muscles' | 'equipment' | 'difficulty' | 'instructions' | 'aliases'
>>

export type NewExerciseLibraryItem = Omit<
  ExerciseLibraryItem,
  'id' | 'created_at' | 'created_by' | 'slug' | 'primary_muscles' | 'secondary_muscles' |
  'equipment' | 'difficulty' | 'instructions' | 'aliases' | 'is_starter'
> & ExerciseMetadataInput

// ─── Body measurements (Phase 1D / 2D) ───────────────────────────────────────

export type BodyMetric =
  | 'bodyweight'
  | 'neck'
  | 'shoulders'
  | 'chest'
  | 'upper_arm'
  | 'forearm'
  | 'waist'
  | 'hips'
  | 'thigh'
  | 'calf'
  | 'body_fat'
  | 'blood_pressure'
  | 'resting_pulse'
export type BodyMetricUnit = 'kg' | 'cm' | '%' | 'mmHg' | 'bpm'
export type BodySide = 'left' | 'right'

export interface BodyMeasurement {
  id: string
  measured_on: string
  metric: BodyMetric
  value: number
  secondary_value: number | null
  unit: BodyMetricUnit
  side: BodySide | null
  note: string | null
  created_at: string
  /** Local-only marker for an item waiting to sync from the offline queue. */
  pending?: boolean
}

export interface BodyMeasurementInput {
  id: string
  measured_on: string
  metric: BodyMetric
  value: number
  secondary_value: number | null
  unit: BodyMetricUnit
  side: BodySide | null
  note: string | null
}

// ─── Strength logging (Phase 2A) ──────────────────────────────────────────────

export type StrengthSetKind = 'working' | 'warmup' | 'drop' | 'failure'
export type StrengthSessionSource = 'manual' | 'import' | 'template'

export interface StrengthSet {
  id: string
  position: number
  reps: number | null
  weightKg: number | null
  setKind: StrengthSetKind
  rpe: number | null
  rir: number | null
  durationSec: number | null
  distanceM: number | null
  repsLeft: number | null
  repsRight: number | null
  note: string | null
}

export interface StrengthExercise {
  id: string
  exerciseId: number
  exerciseName: string
  position: number
  notes: string | null
  restSec: number | null
  sets: StrengthSet[]
}

export interface StrengthSession {
  id: string
  name: string
  notes: string | null
  startedAt: string
  endedAt: string
  durationSec: number
  timezone: string
  localDate: string
  isDeload: boolean
  source: StrengthSessionSource
  sourceUid: string | null
  clientUpdatedAt: string
  exercises: StrengthExercise[]
  /** Local-only markers for UI/cache; never sent to the server. */
  pending?: boolean
  updatedAt?: string
}

export type StrengthSessionInput = Omit<StrengthSession, 'pending' | 'updatedAt'>

export type ProgressionRuleKind = 'linear' | 'double' | 'volume' | 'amrap'

export interface ProgressionRuleConfig {
  increment_kg?: number
  min_reps?: number
  max_reps?: number
  target_sets?: number
  target_reps?: number
  rationale?: string
  deload_percent?: number
}

export interface ProgressionRule {
  id: string
  exerciseId: number
  exerciseName?: string
  kind: ProgressionRuleKind
  config: ProgressionRuleConfig
  updatedAt?: string
}

// ─── Gym places / equipment profiles (Phase 3C) ───────────────────────────────

export interface GymPlace {
  id: string
  name: string
  equipment: string[]
  plates: number[]
  barKg: number | null
  dumbbellsKg: number[]
  createdAt?: string
  updatedAt?: string
  /** Local-only marker for an item waiting to sync from the offline queue. */
  pending?: boolean
}

export interface GymPlaceInput {
  id: string
  name: string
  equipment: string[]
  plates: number[]
  barKg: number | null
  dumbbellsKg: number[]
}

export interface WorkoutTemplateExercise {
  name: string
  aliases?: string[]
  sets: number
  reps: number
  restSec?: number | null
  notes?: string | null
}

export interface WorkoutTemplate {
  id: string
  name: string
  description: string
  focus: string
  exercises: WorkoutTemplateExercise[]
}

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
