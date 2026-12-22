import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { rowToDayCompletion, rowToSlot } from './mappers'
import { localISO } from './dates'
import type { WorkoutSlot, NewWorkoutSlot, DayCompletion, Weekday } from '../types'
import type { WorkoutPlanRowWithExercise } from '../types/database'

// ─── Shared select (joined exercise) ─────────────────────────────────────────

const SLOT_SELECT = `
  id, user_id, week_start, weekday, exercise_id, custom_sets, custom_reps,
  notes, sort_order, completed, completed_at, created_at,
  exercise_library ( id, name, description, exercise_type, impact_areas,
                     default_sets, default_reps, audio_url, sort_order, created_by, created_at )
`

// ─── Read ─────────────────────────────────────────────────────────────────────

export async function loadWeekWorkout(weekStart: string): Promise<WorkoutSlot[]> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('workout_plans')
    .select(SLOT_SELECT)
    .eq('user_id', userId)
    .eq('week_start', weekStart)
    .order('weekday').order('sort_order')

  if (error) throw error
  const rows = (data ?? []) as unknown as WorkoutPlanRowWithExercise[]
  return rows.map(rowToSlot)
}

export async function loadDayCompletions(weekStart: string): Promise<DayCompletion[]> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('workout_day_completions')
    .select('*')
    .eq('user_id', userId)
    .eq('week_start', weekStart)

  if (error) throw error
  return (data ?? []).map(rowToDayCompletion)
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
    .select(SLOT_SELECT)
    .single()

  if (error) throw error
  return rowToSlot(data as unknown as WorkoutPlanRowWithExercise)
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
    .select(SLOT_SELECT)

  if (error) throw error
  const inserted = (data ?? []) as unknown as WorkoutPlanRowWithExercise[]
  return inserted.map(rowToSlot)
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

export async function setWorkoutSlotsCompleted(
  ids: number[],
  completed: boolean,
  completedAt = new Date().toISOString()
): Promise<void> {
  if (ids.length === 0) return
  const userId = await getAuthUserId()
  const stamp = completed ? completedAt : null
  const { data, error } = await supabase
    .from('workout_plans')
    .update({ completed, completed_at: stamp })
    .in('id', ids)
    .eq('user_id', userId)          // defence in depth alongside RLS
    .select('id')

  if (error) throw error
  if ((data?.length ?? 0) === 0) throw new Error('Workout slot was not found or could not be updated.')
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
  completed_at: string | null
}

function buildLastPerformedMap(rows: HistoryRow[]): LastPerformedMap {
  const map: LastPerformedMap = new Map()
  for (const row of rows) {
    if (!row.completed_at) continue
    const prev = map.get(row.exercise_id)
    if (!prev || new Date(row.completed_at).getTime() > new Date(prev).getTime()) {
      map.set(row.exercise_id, row.completed_at)
    }
  }
  return map
}

async function fetchLastPerformedFallback(userId: string): Promise<HistoryRow[]> {
  // Bounded fallback used only when the aggregate RPC is unavailable: newest
  // completions first, capped so payload size cannot grow with history.
  const { data, error } = await supabase
    .from('workout_plans')
    .select('exercise_id, completed_at')
    .eq('user_id', userId)
    .eq('completed', true)
    .not('completed_at', 'is', null)
    .order('completed_at', { ascending: false })
    .limit(500)

  if (error) throw error
  const rows: HistoryRow[] = data ?? []
  return rows
}

/**
 * Loads the latest completed timestamp for every exercise in one shot, either
 * from the aggregate RPC or a bounded REST fallback.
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

/**
 * Upserts the day-completion row and returns the canonical server row.
 * Un-completing upserts `completed: false` (rather than deleting) so callers
 * always get a real row id and never fabricate local ids.
 */
export async function setDayCompletion(
  weekStart: string,
  weekday:   Weekday,
  completed: boolean
): Promise<DayCompletion> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('workout_day_completions')
    .upsert(
      {
        user_id: userId,
        week_start: weekStart,
        weekday,
        completed,
        completed_at: completed ? new Date().toISOString() : null,
      },
      { onConflict: 'user_id,week_start,weekday' }
    )
    .select('*')
    .single()

  if (error) throw error
  return rowToDayCompletion(data)
}

// ─── Update / Remove slot ─────────────────────────────────────────────────────

export async function updateWorkoutSlot(
  id: number,
  fields: Partial<Pick<WorkoutSlot, 'custom_sets' | 'custom_reps' | 'notes'>>
): Promise<void> {
  const userId = await getAuthUserId()
  // Column allowlist: never pass arbitrary client objects through to Postgres.
  const patch: Partial<Pick<WorkoutSlot, 'custom_sets' | 'custom_reps' | 'notes'>> = {}
  if ('custom_sets' in fields) patch.custom_sets = fields.custom_sets ?? null
  if ('custom_reps' in fields) patch.custom_reps = fields.custom_reps ?? null
  if ('notes' in fields) patch.notes = fields.notes ?? ''

  const { data, error } = await supabase
    .from('workout_plans')
    .update(patch)
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
  if (error) throw error
  if ((data?.length ?? 0) === 0) throw new Error('Workout slot was not found or could not be updated.')
}

export async function removeWorkoutSlot(id: number): Promise<void> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('workout_plans')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id')
  if (error) throw error
  if ((data?.length ?? 0) === 0) throw new Error('Workout slot was not found or could not be deleted.')
}

// ─── Activity range (heatmap) ────────────────────────────────────────────────

export interface DailyActivity {
  date:              string   // "YYYY-MM-DD"
  exerciseCount:     number   // total exercises scheduled that day
  completedCount:    number   // how many were completed
  dayFullyDone:      boolean  // was the day marked fully done
}

const DOW_OFFSET: Record<string, number> = {
  Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4, Saturday: 5, Sunday: 6,
}

function weekdayDate(weekStart: string, weekday: string): string {
  const [y, m, d] = weekStart.split('-').map(Number)
  return localISO(new Date(y, m - 1, d + (DOW_OFFSET[weekday] ?? 0)))
}

interface ActivityRow {
  week_start: string
  weekday: string
  completed: boolean
}

/**
 * Loads activity for an explicit visible date range (inclusive, ISO dates).
 * Both bounds are applied server-side so rows grow with the window, not with
 * all history.
 */
export async function loadActivityRange(startISO: string, endISO: string): Promise<DailyActivity[]> {
  const userId = await getAuthUserId()

  const [planResult, dayResult] = await Promise.all([
    supabase
      .from('workout_plans')
      .select('week_start, weekday, completed')
      .eq('user_id', userId)
      .gte('week_start', startISO)
      .lte('week_start', endISO),
    supabase
      .from('workout_day_completions')
      .select('week_start, weekday, completed')
      .eq('user_id', userId)
      .gte('week_start', startISO)
      .lte('week_start', endISO),
  ])

  if (planResult.error) throw planResult.error
  if (dayResult.error) throw dayResult.error

  const activityMap = new Map<string, { scheduled: number; completed: number; dayDone: boolean }>()

  const planRows: ActivityRow[] = planResult.data ?? []
  for (const row of planRows) {
    const date = weekdayDate(row.week_start, row.weekday)
    if (date < startISO || date > endISO) continue
    const existing = activityMap.get(date) ?? { scheduled: 0, completed: 0, dayDone: false }
    activityMap.set(date, {
      ...existing,
      scheduled: existing.scheduled + 1,
      completed: existing.completed + (row.completed ? 1 : 0),
    })
  }

  const dayRows: ActivityRow[] = dayResult.data ?? []
  for (const row of dayRows) {
    const date = weekdayDate(row.week_start, row.weekday)
    if (date < startISO || date > endISO) continue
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
