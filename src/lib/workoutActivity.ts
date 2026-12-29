import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { localISO } from './dates'
import { runDb } from './db'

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
  completed_at: string | null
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

  const [planRows, dayRows] = await Promise.all([
    runDb<ActivityRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('workout_plans')
          .select('week_start, weekday, completed_at')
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
  ])

  const activityMap = new Map<string, { scheduled: number; completed: number; dayDone: boolean }>()

  for (const row of planRows) {
    const date = weekdayDate(row.week_start, row.weekday)
    if (date < startISO || date > endISO) continue
    const existing = activityMap.get(date) ?? { scheduled: 0, completed: 0, dayDone: false }
    activityMap.set(date, {
      ...existing,
      scheduled: existing.scheduled + 1,
      completed: existing.completed + (row.completed_at ? 1 : 0),
    })
  }

  for (const row of dayRows) {
    const date = weekdayDate(row.week_start, row.weekday)
    if (date < startISO || date > endISO) continue
    const existing = activityMap.get(date) ?? { scheduled: 0, completed: 0, dayDone: false }
    activityMap.set(date, { ...existing, dayDone: row.completed_at !== null })
  }

  const result = Array.from(activityMap.entries()).map(([date, v]) => ({
    date,
    exerciseCount:  v.scheduled,
    completedCount: v.completed,
    dayFullyDone:   v.dayDone,
  }))
  if (activityGeneration === generation) {
    activityCache.set(key, { data: result, loadedAt: Date.now() })
  }
  return result
}
