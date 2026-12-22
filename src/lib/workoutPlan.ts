import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import type { WorkoutSlot, NewWorkoutSlot, DayCompletion, ExerciseLibraryItem, ExerciseType, Weekday } from '../types'

// ─── DB row shapes ────────────────────────────────────────────────────────────

interface WorkoutRow {
  id:          number
  user_id:     string
  week_start:  string
  weekday:     string
  exercise_id: number
  custom_sets: number | null
  custom_reps: string | null
  notes:       string
  sort_order:  number
  completed:   boolean
  created_at:  string
  exercise_library: {
    id: number; name: string; description: string; exercise_type: string
    impact_areas: string[]; default_sets: number; default_reps: string
    audio_url: string | null; sort_order: number; created_at: string
  }
}

function rowToSlot(row: WorkoutRow): WorkoutSlot {
  const ex = row.exercise_library
  const exercise: ExerciseLibraryItem = {
    id: ex.id, name: ex.name, description: ex.description,
    exercise_type: ex.exercise_type as ExerciseType,
    impact_areas: ex.impact_areas ?? [],
    default_sets: ex.default_sets, default_reps: ex.default_reps,
    audio_url: ex.audio_url ?? null, sort_order: ex.sort_order, created_at: ex.created_at,
  }
  return {
    id: row.id, user_id: row.user_id, week_start: row.week_start,
    weekday: row.weekday as Weekday, exercise_id: row.exercise_id,
    custom_sets: row.custom_sets ?? null, custom_reps: row.custom_reps ?? null,
    notes: row.notes, sort_order: row.sort_order, completed: row.completed ?? false,
    created_at: row.created_at, exercise,
  }
}

// ─── Read ─────────────────────────────────────────────────────────────────────

export async function loadWeekWorkout(weekStart: string): Promise<WorkoutSlot[]> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('workout_plans')
    .select(`
      id, user_id, week_start, weekday, exercise_id, custom_sets, custom_reps,
      notes, sort_order, completed, created_at,
      exercise_library ( id, name, description, exercise_type, impact_areas,
                         default_sets, default_reps, audio_url, sort_order, created_at )
    `)
    .eq('user_id', userId)
    .eq('week_start', weekStart)
    .order('weekday').order('sort_order')

  if (error) throw error
  return ((data ?? []) as unknown as WorkoutRow[]).map(rowToSlot)
}

export async function loadDayCompletions(weekStart: string): Promise<DayCompletion[]> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('workout_day_completions')
    .select('*')
    .eq('user_id', userId)
    .eq('week_start', weekStart)

  if (error) throw error
  return (data ?? []) as DayCompletion[]
}

// ─── Add slot ─────────────────────────────────────────────────────────────────

export async function addWorkoutSlot(
  slot: Omit<NewWorkoutSlot, 'sort_order'>,
  sortOrder?: number
): Promise<WorkoutSlot> {
  const userId = await getAuthUserId()
  let order = sortOrder
  if (order === undefined) {
    const { count } = await supabase
      .from('workout_plans')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId).eq('week_start', slot.week_start).eq('weekday', slot.weekday)
    order = (count ?? 0) + 1
  }

  const { data, error } = await supabase
    .from('workout_plans')
    .insert({
      user_id: userId, week_start: slot.week_start, weekday: slot.weekday,
      exercise_id: slot.exercise_id, custom_sets: slot.custom_sets ?? null,
      custom_reps: slot.custom_reps ?? null, notes: slot.notes,
      sort_order: order, completed: false,
    })
    .select(`
      id, user_id, week_start, weekday, exercise_id, custom_sets, custom_reps,
      notes, sort_order, completed, created_at,
      exercise_library ( id, name, description, exercise_type, impact_areas,
                         default_sets, default_reps, audio_url, sort_order, created_at )
    `)
    .single()

  if (error) throw error
  return rowToSlot(data as unknown as WorkoutRow)
}

// ─── Copy slots to another day / clear a day ─────────────────────────────────

/** Copies the given slots to a target week + weekday. Copies start uncompleted. */
export async function copyWorkoutSlots(
  source: WorkoutSlot[],
  targetWeekStart: string,
  targetWeekday: Weekday,
  baseSortOrder?: number
): Promise<WorkoutSlot[]> {
  if (source.length === 0) return []
  const userId = await getAuthUserId()
  let base = baseSortOrder
  if (base === undefined) {
    const { count } = await supabase
      .from('workout_plans')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId).eq('week_start', targetWeekStart).eq('weekday', targetWeekday)
    base = count ?? 0
  }

  const rows = source.map((s, i) => ({
    user_id: userId, week_start: targetWeekStart, weekday: targetWeekday,
    exercise_id: s.exercise_id, custom_sets: s.custom_sets, custom_reps: s.custom_reps,
    notes: s.notes, sort_order: base + i + 1, completed: false,
  }))

  const { data, error } = await supabase
    .from('workout_plans')
    .insert(rows)
    .select(`
      id, user_id, week_start, weekday, exercise_id, custom_sets, custom_reps,
      notes, sort_order, completed, created_at,
      exercise_library ( id, name, description, exercise_type, impact_areas,
                         default_sets, default_reps, audio_url, sort_order, created_at )
    `)

  if (error) throw error
  return ((data ?? []) as unknown as WorkoutRow[]).map(rowToSlot)
}

/** Deletes every exercise on a day and clears that day's completion mark. */
export async function clearWorkoutDay(weekStart: string, weekday: Weekday): Promise<void> {
  const userId = await getAuthUserId()
  const [del] = await Promise.all([
    supabase
      .from('workout_plans')
      .delete()
      .eq('user_id', userId).eq('week_start', weekStart).eq('weekday', weekday),
    setDayCompletion(weekStart, weekday, false),
  ])
  if (del.error) throw del.error
}

// ─── Toggle exercise completion ───────────────────────────────────────────────

type SupabaseErrorLike = { code?: string; message?: string } | null

function isMissingCompletedAtColumn(error: SupabaseErrorLike): boolean {
  if (!error) return false
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase()
  return text.includes('completed_at') && (text.includes('column') || text.includes('schema cache'))
}

export async function setWorkoutSlotsCompleted(
  ids: number[],
  completed: boolean,
  completedAt = new Date().toISOString()
): Promise<void> {
  if (ids.length === 0) return
  const stamp = completed ? completedAt : null
  const { error } = await supabase
    .from('workout_plans')
    .update({ completed, completed_at: stamp })
    .in('id', ids)

  if (error) {
    // Graceful fallback until the completed_at migration is applied.
    if (isMissingCompletedAtColumn(error)) {
      const { error: fallbackError } = await supabase
        .from('workout_plans')
        .update({ completed })
        .in('id', ids)
      if (fallbackError) throw fallbackError
      return
    }
    throw error
  }
}

export async function toggleSlotCompletion(
  id: number,
  completed: boolean,
  completedAt = new Date().toISOString()
): Promise<void> {
  return setWorkoutSlotsCompleted([id], completed, completedAt)
}

// ─── Last performed (prefetched for every exercise) ───────────────────────────

type LastPerformedMap = Map<number, string>

let lastPerformedCache: LastPerformedMap | null = null
let lastPerformedInflight: Promise<LastPerformedMap> | null = null
const lastPerformedListeners = new Set<() => void>()

function notifyLastPerformed(): void {
  for (const fn of lastPerformedListeners) fn()
}

export function getLastPerformedCache(): LastPerformedMap | null {
  return lastPerformedCache
}

export function subscribeLastPerformed(fn: () => void): () => void {
  lastPerformedListeners.add(fn)
  return () => { lastPerformedListeners.delete(fn) }
}

export function clearLastPerformedCache(): void {
  if (lastPerformedCache === null) return
  lastPerformedCache = null
  lastPerformedInflight = null
  notifyLastPerformed()
}

export function recordLastPerformed(exerciseId: number, at: string): void {
  if (!lastPerformedCache) return
  const prev = lastPerformedCache.get(exerciseId)
  if (prev && new Date(prev).getTime() >= new Date(at).getTime()) return
  const next = new Map(lastPerformedCache)
  next.set(exerciseId, at)
  lastPerformedCache = next
  notifyLastPerformed()
}

interface HistoryRow {
  exercise_id: number
  completed_at?: string | null
  created_at?: string | null
}

function buildLastPerformedMap(rows: HistoryRow[]): LastPerformedMap {
  const map: LastPerformedMap = new Map()
  for (const row of rows) {
    const stamp = row.completed_at ?? row.created_at
    if (!stamp) continue
    const prev = map.get(row.exercise_id)
    if (!prev || new Date(stamp).getTime() > new Date(prev).getTime()) {
      map.set(row.exercise_id, stamp)
    }
  }
  return map
}

async function fetchLastPerformedFallback(userId: string): Promise<HistoryRow[]> {
  const first = await supabase
    .from('workout_plans')
    .select('exercise_id, completed_at, created_at')
    .eq('user_id', userId)
    .eq('completed', true)

  if (!first.error) return (first.data ?? []) as unknown as HistoryRow[]

  if (!isMissingCompletedAtColumn(first.error)) throw first.error

  const fallback = await supabase
    .from('workout_plans')
    .select('exercise_id, created_at')
    .eq('user_id', userId)
    .eq('completed', true)

  if (fallback.error) throw fallback.error
  return (fallback.data ?? []) as unknown as HistoryRow[]
}

/**
 * Loads the latest completed timestamp for every exercise in one shot, either
 * from the aggregate RPC (when the migration is applied) or a small REST
 * fallback. Cached in memory and exposed via subscribeLastPerformed().
 */
export async function loadAllLastPerformed(): Promise<LastPerformedMap> {
  if (lastPerformedCache) return lastPerformedCache
  if (lastPerformedInflight) return lastPerformedInflight

  const request = (async () => {
    const { data, error } = await supabase.rpc('get_exercise_last_performed')
    let map: LastPerformedMap
    if (!error && Array.isArray(data)) {
      map = new Map()
      for (const row of data as { exercise_id: number; last_performed: string | null }[]) {
        if (row.last_performed) map.set(row.exercise_id, row.last_performed)
      }
    } else {
      const userId = await getAuthUserId()
      map = buildLastPerformedMap(await fetchLastPerformedFallback(userId))
    }
    lastPerformedCache = map
    notifyLastPerformed()
    return map
  })()

  lastPerformedInflight = request
  try {
    return await request
  } finally {
    if (lastPerformedInflight === request) lastPerformedInflight = null
  }
}

// ─── Day-level completion ─────────────────────────────────────────────────────

export async function setDayCompletion(
  weekStart: string,
  weekday:   Weekday,
  completed: boolean
): Promise<void> {
  const userId = await getAuthUserId()

  if (completed) {
    const { error } = await supabase
      .from('workout_day_completions')
      .upsert(
        { user_id: userId, week_start: weekStart, weekday, completed: true, completed_at: new Date().toISOString() },
        { onConflict: 'user_id,week_start,weekday' }
      )
    if (error) throw error
  } else {
    const { error } = await supabase
      .from('workout_day_completions')
      .delete()
      .eq('user_id', userId)
      .eq('week_start', weekStart)
      .eq('weekday', weekday)
    if (error) throw error
  }
}

// ─── Update / Remove slot ─────────────────────────────────────────────────────

export async function updateWorkoutSlot(
  id: number,
  fields: Partial<Pick<WorkoutSlot, 'custom_sets' | 'custom_reps' | 'notes'>>
): Promise<void> {
  const { error } = await supabase.from('workout_plans').update(fields).eq('id', id)
  if (error) throw error
}

export async function removeWorkoutSlot(id: number): Promise<void> {
  const { error } = await supabase.from('workout_plans').delete().eq('id', id)
  if (error) throw error
}

// ─── Load all completions for heatmap (past 52 weeks) ────────────────────────

export interface DailyActivity {
  date:              string   // "YYYY-MM-DD"
  exerciseCount:     number   // total exercises scheduled that day
  completedCount:    number   // how many were completed
  dayFullyDone:      boolean  // was the day marked fully done
}

export async function loadYearActivity(): Promise<DailyActivity[]> {
  const userId = await getAuthUserId()

  // Date range: 52 weeks back from today (364 days)
  const today  = new Date()
  const cutoff = new Date(today)
  cutoff.setDate(cutoff.getDate() - 364)
  const cutoffISO = `${cutoff.getFullYear()}-${String(cutoff.getMonth()+1).padStart(2,'0')}-${String(cutoff.getDate()).padStart(2,'0')}`

  // Load all workout slots in range + day completions in parallel
  const [planResult, dayResult] = await Promise.all([
    supabase
      .from('workout_plans')
      .select('week_start, weekday, completed')
      .eq('user_id', userId)
      .gte('week_start', cutoffISO),
    supabase
      .from('workout_day_completions')
      .select('week_start, weekday, completed')
      .eq('user_id', userId)
      .gte('week_start', cutoffISO),
  ])

  if (planResult.error) throw planResult.error
  if (dayResult.error) throw dayResult.error
  const planData = planResult.data
  const dayData  = dayResult.data

  // Build a map of date → { scheduled, completed, dayDone }
  const DOW: Record<string, number> = {
    Monday:0, Tuesday:1, Wednesday:2, Thursday:3, Friday:4, Saturday:5, Sunday:6
  }

  const activityMap = new Map<string, { scheduled: number; completed: number; dayDone: boolean }>()

  const weekdayToDate = (weekStart: string, weekday: string): string => {
    const [y, m, d] = weekStart.split('-').map(Number)
    const dt = new Date(y, m - 1, d + (DOW[weekday] ?? 0))
    return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`
  }

  for (const row of (planData ?? []) as { week_start: string; weekday: string; completed: boolean }[]) {
    const date = weekdayToDate(row.week_start, row.weekday)
    const existing = activityMap.get(date) ?? { scheduled: 0, completed: 0, dayDone: false }
    activityMap.set(date, {
      ...existing,
      scheduled: existing.scheduled + 1,
      completed: existing.completed + (row.completed ? 1 : 0),
    })
  }

  for (const row of (dayData ?? []) as { week_start: string; weekday: string; completed: boolean }[]) {
    const date = weekdayToDate(row.week_start, row.weekday)
    const existing = activityMap.get(date) ?? { scheduled: 0, completed: 0, dayDone: false }
    activityMap.set(date, { ...existing, dayDone: row.completed })
  }

  return Array.from(activityMap.entries()).map(([date, v]) => ({
    date,
    exerciseCount:  v.scheduled,
    completedCount: v.completed,
    dayFullyDone:   v.dayDone,
  }))
}
