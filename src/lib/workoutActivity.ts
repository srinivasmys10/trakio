import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { localISO } from './dates'
import { runDb } from './db'
import { loadStrengthSessions } from './strengthSessions'

// ─── Activity range (heatmap) ────────────────────────────────────────────────

export interface DailyActivity {
  date:              string   // "YYYY-MM-DD"
  exerciseCount:     number   // unique exercises scheduled or logged that day
  completedCount:    number   // unique exercises completed or logged in a strength session
  dayFullyDone:      boolean  // day marked done or has a saved strength session
  strengthCount:     number   // saved strength sessions logged on that day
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
  completed_at: string | null
  exercise_id?: number | null
}

// Activity is derived from workout slots + day completions, so a short-lived
// cache keyed by the visible range lets tab switches render the overview
// instantly without refetching. Any plan mutation clears it.
const ACTIVITY_CACHE_FRESH_MS = 60_000
const activityCache = new Map<string, { data: DailyActivity[]; loadedAt: number }>()
let activityGeneration = 0

function activityKey(startISO: string, endISO: string): string {
  return `${startISO}|${endISO}`
}

export function clearActivityCache(): void {
  activityGeneration += 1
  activityCache.clear()
}

export function getCachedActivityRange(startISO: string, endISO: string): DailyActivity[] | null {
  const key = activityKey(startISO, endISO)
  const hit = activityCache.get(key)
  if (!hit) return null
  if (Date.now() - hit.loadedAt >= ACTIVITY_CACHE_FRESH_MS) {
    activityCache.delete(key)
    return null
  }
  return hit.data
}

/**
 * Loads activity for an explicit visible date range (inclusive, ISO dates).
 * Both bounds are applied server-side so rows grow with the window, not with
 * all history.
 */
export async function loadActivityRange(startISO: string, endISO: string): Promise<DailyActivity[]> {
  const key = activityKey(startISO, endISO)
  const cached = getCachedActivityRange(startISO, endISO)
  if (cached) return cached
  const generation = activityGeneration
  const userId = await getAuthUserId()

  const [planRows, dayRows, strengthSessions] = await Promise.all([
    runDb<ActivityRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('workout_plans')
          .select('week_start, weekday, completed_at, exercise_id')
          .eq('user_id', userId)
          .gte('week_start', startISO)
          .lte('week_start', endISO)
        return { data: (data as ActivityRow[] | null) ?? [], error }
      },
      { fallback: 'Could not load activity. Please try again.' },
    ),
    runDb<ActivityRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('workout_day_completions')
          .select('week_start, weekday, completed_at')
          .eq('user_id', userId)
          .gte('week_start', startISO)
          .lte('week_start', endISO)
        return { data: (data as ActivityRow[] | null) ?? [], error }
      },
      { fallback: 'Could not load activity. Please try again.' },
    ),
    // Strength sessions are offline-aware (cache first when offline, pending
    // local sessions merged in). A strength read failure must not blank out the
    // planned-exercise heatmap, so it falls back to no strength entries.
    loadStrengthSessions().catch(() => []),
  ])

  const activityMap = new Map<string, {
    planned: Map<number, boolean>
    strengthExerciseIds: Set<number>
    strengthCount: number
    dayDone: boolean
  }>()

  const ensureDay = (date: string) => {
    let existing = activityMap.get(date)
    if (!existing) {
      existing = { planned: new Map(), strengthExerciseIds: new Set(), strengthCount: 0, dayDone: false }
      activityMap.set(date, existing)
    }
    return existing
  }

  for (const row of planRows) {
    const date = weekdayDate(row.week_start, row.weekday)
    if (date < startISO || date > endISO) continue
    const day = ensureDay(date)
    const exerciseId = Number(row.exercise_id)
    if (Number.isFinite(exerciseId)) {
      day.planned.set(exerciseId, (day.planned.get(exerciseId) ?? false) || row.completed_at !== null)
    }
  }

  for (const row of dayRows) {
    const date = weekdayDate(row.week_start, row.weekday)
    if (date < startISO || date > endISO) continue
    const day = ensureDay(date)
    if (row.completed_at !== null) day.dayDone = true
  }

  for (const session of strengthSessions) {
    if (session.localDate < startISO || session.localDate > endISO) continue
    const day = ensureDay(session.localDate)
    day.strengthCount += 1
    // A logged strength session completes its day in the planner/heatmap.
    day.dayDone = true
    for (const exercise of session.exercises) {
      const id = Number(exercise.exerciseId)
      if (Number.isFinite(id) && id > 0) day.strengthExerciseIds.add(id)
    }
  }

  const result = Array.from(activityMap.entries()).map(([date, v]) => {
    const exerciseIds = new Set<number>([
      ...v.planned.keys(),
      ...v.strengthExerciseIds,
    ])
    let completedCount = 0
    for (const id of exerciseIds) {
      if (v.planned.get(id) === true || v.strengthExerciseIds.has(id)) completedCount += 1
    }
    return {
      date,
      exerciseCount:  exerciseIds.size,
      completedCount,
      dayFullyDone:   v.dayDone,
      strengthCount:  v.strengthCount,
    }
  }).sort((a, b) => a.date.localeCompare(b.date))
  if (activityGeneration === generation) {
    activityCache.set(key, { data: result, loadedAt: Date.now() })
  }
  return result
}

/**
 * Clears the range cache when strength data changes (save/edit/delete or an
 * offline replay), even if the overview is not currently mounted. Returns a
 * detach function for tests/HMR.
 */
export function registerStrengthCacheInvalidation(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null
    = typeof window !== 'undefined' ? window : null,
): () => void {
  if (!target) return () => undefined
  const invalidate = () => clearActivityCache()
  target.addEventListener('trakio:strength-changed', invalidate)
  target.addEventListener('trakio:offline-synced', invalidate)
  return () => {
    target.removeEventListener('trakio:strength-changed', invalidate)
    target.removeEventListener('trakio:offline-synced', invalidate)
  }
}

registerStrengthCacheInvalidation()
