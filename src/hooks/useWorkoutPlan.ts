import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { addWeeks } from '../lib/dates'
import {
  loadWeekWorkout, loadDayCompletions,
  addWorkoutSlot, addWorkoutSlots, toggleSlotCompletion, setWorkoutSlotsCompleted,
  setDayCompletion, updateWorkoutSlot, removeWorkoutSlot,
  copyWorkoutSlots, clearWorkoutDay, restoreWorkoutSlots,
  recordLastPerformed, clearLastPerformedCache, clearActivityCache,
} from '../lib/workoutPlan'
import type { NewWorkoutSlotEntry } from '../lib/workoutPlan'
import { deriveDayCompletion } from '../lib/mappers'
import { toErrorMessage } from '../lib/errors'
import { WEEKDAYS, type WorkoutSlot, type DayCompletion, type Weekday } from '../types'

// ─── Week cache (instant back/forward navigation) ─────────────────────────────
// Recently viewed weeks are cached in memory so navigating back to a week (or
// opening a prefetched adjacent week) renders immediately without a loading
// screen or a network round trip. Mutations keep the active week's cache in
// sync and invalidate other weeks that may have changed.

interface CachedWeek {
  slots:          WorkoutSlot[]
  dayCompletions: DayCompletion[]
  loadedAt:       number
}

const WEEK_CACHE_LIMIT = 6
const WEEK_CACHE_FRESH_MS = 60_000
const weekCache = new Map<string, CachedWeek>()
const weekVersions = new Map<string, number>()
const weekRequests = new Map<string, Promise<{ slots: WorkoutSlot[]; dayCompletions: DayCompletion[] }>>()
let weekEpoch = 0
const EMPTY_SLOTS: WorkoutSlot[] = []
const EMPTY_DAYS: DayCompletion[] = []

export function clearWorkoutPlanCache(): void {
  weekEpoch += 1
  weekCache.clear()
  weekVersions.clear()
  weekRequests.clear()
}

/** Shared week request so cold-start prefetch and the hook never double-fetch. */
function requestWeek(ws: string): Promise<{ slots: WorkoutSlot[]; dayCompletions: DayCompletion[] }> {
  const existing = weekRequests.get(ws)
  if (existing) return existing
  const request = Promise.all([loadWeekWorkout(ws), loadDayCompletions(ws)])
    .then(([slots, dayCompletions]) => ({ slots, dayCompletions }))
  weekRequests.set(ws, request)
  const clear = () => { if (weekRequests.get(ws) === request) weekRequests.delete(ws) }
  void request.then(clear, clear)
  return request
}

/** Start (or join) the fetch for a week before the planner mounts. */
export function prefetchWorkoutPlan(ws: string): Promise<void> {
  const cached = weekCache.get(ws)
  if (cached && Date.now() - cached.loadedAt < WEEK_CACHE_FRESH_MS) return Promise.resolve()
  const version = weekVersions.get(ws) ?? 0
  const epoch = weekEpoch
  return requestWeek(ws)
    .then(({ slots, dayCompletions }) => {
      if (weekEpoch !== epoch || (weekVersions.get(ws) ?? 0) !== version) return
      const existing = weekCache.get(ws)
      if (existing && sameSlots(existing.slots, slots) && sameDays(existing.dayCompletions, dayCompletions)) {
        existing.loadedAt = Date.now()
        return
      }
      cacheWeek(ws, slots, dayCompletions)
    })
    .catch(() => {})
}

function bumpWeekVersion(ws: string): number {
  const next = (weekVersions.get(ws) ?? 0) + 1
  weekVersions.set(ws, next)
  return next
}

function invalidateWeek(ws: string): void {
  bumpWeekVersion(ws)
  weekCache.delete(ws)
  // Drop any in-flight read started before the mutation so the next fetch
  // cannot join and cache stale pre-mutation data under the bumped version.
  weekRequests.delete(ws)
}

function cacheWeek(ws: string, slots: WorkoutSlot[], dayCompletions: DayCompletion[]): void {
  if (weekCache.has(ws)) weekCache.delete(ws)
  weekCache.set(ws, { slots, dayCompletions, loadedAt: Date.now() })
  while (weekCache.size > WEEK_CACHE_LIMIT) {
    const oldest = weekCache.keys().next().value
    if (oldest === undefined) break
    weekCache.delete(oldest)
  }
}

function sameExercise(a: WorkoutSlot['exercise'], b: WorkoutSlot['exercise']): boolean {
  if (a === b) return true
  if (
    a.id !== b.id || a.name !== b.name || a.description !== b.description ||
    a.exercise_type !== b.exercise_type || a.default_sets !== b.default_sets ||
    a.default_reps !== b.default_reps ||
    a.sort_order !== b.sort_order || a.impact_areas.length !== b.impact_areas.length
  ) return false
  for (let i = 0; i < a.impact_areas.length; i++) {
    if (a.impact_areas[i] !== b.impact_areas[i]) return false
  }
  return true
}

function sameSlots(a: WorkoutSlot[], b: WorkoutSlot[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i]
    if (
      x.id !== y.id || x.week_start !== y.week_start || x.weekday !== y.weekday ||
      x.exercise_id !== y.exercise_id || x.custom_sets !== y.custom_sets ||
      x.custom_reps !== y.custom_reps || x.notes !== y.notes ||
      x.sort_order !== y.sort_order || x.completed !== y.completed ||
      !sameExercise(x.exercise, y.exercise)
    ) return false
  }
  return true
}

function sameDays(a: DayCompletion[], b: DayCompletion[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i]
    if (
      x.id !== y.id || x.user_id !== y.user_id || x.week_start !== y.week_start ||
      x.weekday !== y.weekday || x.completed !== y.completed ||
      x.completed_at !== y.completed_at
    ) return false
  }
  return true
}

export interface UseWorkoutPlanResult {
  slots:           WorkoutSlot[]
  dayCompletions:  DayCompletion[]
  loading:         boolean
  error:           string | null
  saving:          boolean
  clearError:      () => void
  addSlot:         (params: { weekStart: string; weekday: string; exerciseId: number; sets?: number | null; reps?: string | null; notes?: string }) => Promise<boolean>
  addSlots:        (days: Array<{ weekday: Weekday; exerciseIds: number[] }>) => Promise<WorkoutSlot[]>
  toggleCompleted: (id: number, completed: boolean, weekday: Weekday, weekStart: string) => Promise<void>
  markDayDone:     (weekStart: string, weekday: Weekday, completed: boolean) => Promise<void>
  updateSlot:      (id: number, fields: { custom_sets?: number | null; custom_reps?: string | null; notes?: string }) => Promise<void>
  /** Resolves false when another change was still saving and nothing was removed. */
  removeSlot:      (id: number) => Promise<boolean>
  copySlots:       (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
  clearDay:        (weekStart: string, weekday: Weekday) => Promise<boolean>
  /** Puts removed slots back (Undo). `dayWasDone` re-marks the day complete. */
  restoreSlots:    (removed: WorkoutSlot[], dayWasDone?: boolean) => Promise<void>
  refetch:         () => Promise<void>
}

export function useWorkoutPlan(weekStart: string): UseWorkoutPlanResult {
  // Hydrate from a prefetched/cached week synchronously so a cold render with
  // primed data never paints a loading placeholder first.
  const [initialWeek] = useState(() => weekCache.get(weekStart))
  const [slots,          setSlots]          = useState<WorkoutSlot[]>(initialWeek?.slots ?? EMPTY_SLOTS)
  const [dayCompletions, setDayCompletions] = useState<DayCompletion[]>(initialWeek?.dayCompletions ?? EMPTY_DAYS)
  const [loadedWeek,     setLoadedWeek]     = useState<string | null>(initialWeek ? weekStart : null)
  const [loading,        setLoading]        = useState(initialWeek === null)
  const [error,          setError]          = useState<string | null>(null)
  const [saving,         setSaving]         = useState(false)

  // Refs hold the latest state synchronously so async actions never read a
  // stale render snapshot (and can be cancelled when the week changes).
  const slotsRef       = useRef<WorkoutSlot[]>(initialWeek?.slots ?? EMPTY_SLOTS)
  const dayRef         = useRef<DayCompletion[]>(initialWeek?.dayCompletions ?? EMPTY_DAYS)
  const requestRef     = useRef(0)
  const savingRef      = useRef(false)
  const weekRef        = useRef(weekStart)
  weekRef.current = weekStart

  const applySlots = useCallback((updater: (prev: WorkoutSlot[]) => WorkoutSlot[], ws = weekRef.current) => {
    setSlots(prev => {
      if (ws !== weekRef.current) return prev
      const next = updater(prev)
      if (next === prev) return prev
      slotsRef.current = next
      // Always bump so an in-flight fetch started before this mutation cannot
      // overwrite it, even when the week isn't cached yet (initial load).
      bumpWeekVersion(ws)
      weekRequests.delete(ws)
      const cached = weekCache.get(ws)
      if (cached) cacheWeek(ws, next, cached.dayCompletions)
      return next
    })
  }, [])

  const applyDays = useCallback((updater: (prev: DayCompletion[]) => DayCompletion[], ws = weekRef.current) => {
    setDayCompletions(prev => {
      if (ws !== weekRef.current) return prev
      const next = updater(prev)
      if (next === prev) return prev
      dayRef.current = next
      bumpWeekVersion(ws)
      weekRequests.delete(ws)
      const cached = weekCache.get(ws)
      if (cached) cacheWeek(ws, cached.slots, next)
      return next
    })
  }, [])

  /**
   * Loads the active week. `silent` is used for post-failure resyncs: it must
   * not clear the error that was just shown to the user or flip the page back
   * into a loading state.
   */
  const fetchPlan = useCallback(async (silent: boolean) => {
    // Read the live week so failure resyncs/refetches from in-flight actions
    // always target the currently active week.
    const targetWeek = weekRef.current
    const requestId = ++requestRef.current
    const cached = weekCache.get(targetWeek)
    const version = weekVersions.get(targetWeek) ?? 0
    const epoch = weekEpoch

    if (!silent) {
      if (cached) {
        slotsRef.current = cached.slots
        dayRef.current = cached.dayCompletions
        setSlots(cached.slots)
        setDayCompletions(cached.dayCompletions)
        setLoadedWeek(targetWeek)
        setLoading(false)
        setError(null)
        // Fresh cache: skip the network entirely.
        if (Date.now() - cached.loadedAt < WEEK_CACHE_FRESH_MS) return
      } else {
        setLoadedWeek(targetWeek)
        setLoading(true)
        setError(null)
      }
    }
    try {
      const { slots: s, dayCompletions: d } = await requestWeek(targetWeek)
      // Ignore superseded requests, results for a week that is no longer
      // active, and results overtaken by a local mutation.
      if (requestRef.current !== requestId || weekRef.current !== targetWeek || weekEpoch !== epoch) return
      if ((weekVersions.get(targetWeek) ?? 0) !== version) return
      const existing = weekCache.get(targetWeek)
      if (existing && sameSlots(existing.slots, s) && sameDays(existing.dayCompletions, d)) {
        existing.loadedAt = Date.now()
        slotsRef.current = existing.slots
        dayRef.current = existing.dayCompletions
        setSlots(existing.slots)
        setDayCompletions(existing.dayCompletions)
        setLoadedWeek(targetWeek)
        return
      }
      cacheWeek(targetWeek, s, d)
      slotsRef.current = s
      dayRef.current = d
      setSlots(s)
      setDayCompletions(d)
      setLoadedWeek(targetWeek)
    } catch (e: unknown) {
      if (requestRef.current !== requestId || weekRef.current !== targetWeek) return
      if (!silent && !cached) setError(toErrorMessage(e, 'Failed to load workout plan'))
    } finally {
      if (requestRef.current === requestId && weekRef.current === targetWeek && weekEpoch === epoch) setLoading(false)
    }
  }, [])

  // Layout effect: start the initial network requests before the browser
  // paints the loading state, instead of waiting until after first paint.
  useLayoutEffect(() => {
    const cached = weekCache.get(weekStart)
    if (!cached) {
      // Clear the previous week immediately so stale slots never flash under
      // the new week header while the request is in flight.
      slotsRef.current = []
      dayRef.current = []
      setSlots(EMPTY_SLOTS)
      setDayCompletions(EMPTY_DAYS)
    }
    void fetchPlan(false)
    return () => { requestRef.current += 1 }
  }, [fetchPlan, weekStart])

  // Queued mutations replayed with server IDs: rebuild the active week from
  // the server so temp negative IDs are replaced and stale caches refresh.
  useEffect(() => {
    const onSynced = () => {
      clearWorkoutPlanCache()
      void fetchPlan(true)
    }
    window.addEventListener('trakio:offline-synced', onSynced)
    return () => window.removeEventListener('trakio:offline-synced', onSynced)
  }, [fetchPlan])

  // Warm adjacent weeks while idle so previous/next navigation is instant.
  useEffect(() => {
    if (loading || error) return
    const adjacent = [addWeeks(weekStart, -1), addWeeks(weekStart, 1)]
    const run = () => {
      for (const ws of adjacent) void prefetchWorkoutPlan(ws)
    }
    // Defer prefetching so it never competes with the initial render or the
    // first interaction; users navigating immediately still load on demand.
    let idleId: number | null = null
    const timeoutId = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(run, { timeout: 1000 })
      } else {
        run()
      }
    }, 1200)
    return () => {
      window.clearTimeout(timeoutId)
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId)
    }
  }, [weekStart, loading, error])

  /** Run a mutation with consistent loading/error handling and server resync on failure. */
  const run = useCallback(async <T,>(fn: () => Promise<T>, fallback: string): Promise<T> => {
    savingRef.current = true
    setSaving(true)
    setError(null)
    clearActivityCache()
    try {
      const result = await fn()
      // If the active week is still uncached (a mutation landed before the
      // initial load completed and its stale response was discarded), fetch
      // the full week so local optimistic changes don't hide the rest.
      if (!weekCache.has(weekRef.current)) void fetchPlan(true)
      return result
    } catch (e) {
      setError(toErrorMessage(e, fallback))
      // Re-sync with the server so optimistic updates cannot drift. Silent so
      // the user-facing error above is preserved.
      void fetchPlan(true)
      throw e
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [fetchPlan])

  const addSlot = useCallback(async ({ weekStart: ws, weekday, exerciseId, sets, reps, notes }: {
    weekStart: string; weekday: string; exerciseId: number; sets?: number | null; reps?: string | null; notes?: string
  }): Promise<boolean> => {
    if (savingRef.current) return false
    await run(async () => {
      const sameWeek = ws === weekRef.current
      const nextOrder = sameWeek
        ? slotsRef.current
            .filter(s => s.weekday === weekday)
            .reduce((max, s) => Math.max(max, s.sort_order), 0) + 1
        : undefined
      const created = await addWorkoutSlot({
        week_start: ws, weekday: weekday as Weekday,
        exercise_id: exerciseId,
        custom_sets: sets ?? null, custom_reps: reps ?? null, notes: notes ?? '',
      }, nextOrder)
      if (sameWeek) applySlots(prev => [...prev, created], ws)
      else invalidateWeek(ws)
    }, 'Could not add exercise')
    return true
  }, [run, applySlots])

  // Bulk-add generated exercises across one or more days in the active week.
  // Used by "Build my day" and "Build my week".
  const addSlots = useCallback(async (days: Array<{ weekday: Weekday; exerciseIds: number[] }>): Promise<WorkoutSlot[]> => {
    if (savingRef.current) return []
    const ws = weekRef.current
    const existing = slotsRef.current
    const entries: NewWorkoutSlotEntry[] = []
    for (const day of days) {
      const daySlots = existing.filter(s => s.weekday === day.weekday && s.week_start === ws)
      const seen = new Set(daySlots.map(s => s.exercise_id))
      let nextOrder = daySlots.reduce((max, s) => Math.max(max, s.sort_order), 0) + 1
      for (const exerciseId of day.exerciseIds) {
        if (seen.has(exerciseId)) continue
        seen.add(exerciseId)
        entries.push({ weekday: day.weekday, exerciseId, sortOrder: nextOrder++ })
      }
    }
    if (entries.length === 0) return []

    return run(async () => {
      const created = await addWorkoutSlots(ws, entries)
      if (ws === weekRef.current) applySlots(prev => [...prev, ...created], ws)
      else invalidateWeek(ws)
      return created
    }, 'Could not add exercises')
  }, [run, applySlots])

  // Toggle an exercise complete/incomplete, then auto-complete/uncomplete the day
  const toggleCompleted = useCallback(async (id: number, completed: boolean, weekday: Weekday, ws: string) => {
    if (savingRef.current) return
    const current = slotsRef.current
    const slot = current.find(s => s.id === id)
    if (!slot) return

    const now = new Date().toISOString()
    const updatedSlots = current.map(s => s.id === id ? { ...s, completed } : s)
    const allDone = deriveDayCompletion(
      updatedSlots.filter(s => s.weekday === weekday && s.week_start === ws)
    )
    const prevDayDone = dayRef.current.some(
      d => d.weekday === weekday && d.week_start === ws && d.completed
    )
    const dayChanged = prevDayDone !== allDone

    // Optimistic UI (only touch the day row when its completion state changed)
    applySlots(() => updatedSlots, ws)
    if (dayChanged) {
      applyDays(prev => {
        const without = prev.filter(d => !(d.weekday === weekday && d.week_start === ws))
        if (!allDone) return without
        return [...without, {
          id: -Date.now(), user_id: slot.user_id, week_start: ws, weekday,
          completed: true, completed_at: now,
        }]
      }, ws)
    }
    if (completed) recordLastPerformed(slot.exercise_id, now)

    try {
      await run(async () => {
        const [dayRow] = await Promise.all([
          toggleSlotCompletion(id, completed, now).then(() => null as DayCompletion | null),
          dayChanged ? setDayCompletion(ws, weekday, allDone) : Promise.resolve(null),
        ])
        // Reconcile the optimistic day row only when the server disagrees;
        // the common matching response needs no extra render.
        if (dayRow) {
          applyDays(prev => {
            const existing = prev.find(d => d.weekday === weekday && d.week_start === ws)
            if (existing && existing.completed === dayRow.completed) return prev
            return [...prev.filter(d => !(d.weekday === weekday && d.week_start === ws)), dayRow]
          }, ws)
        }
        if (!completed) clearLastPerformedCache()
      }, 'Could not update exercise')
    } catch (e) {
      // Recompute last-performed from the server on the next read.
      clearLastPerformedCache()
      throw e
    }
  }, [run, applySlots, applyDays])

  // Manually toggle the whole day. Completion and un-completion are symmetric:
  // both the day row and every slot on the day are updated together.
  const markDayDone = useCallback(async (ws: string, weekday: Weekday, completed: boolean) => {
    if (savingRef.current) return
    const now = new Date().toISOString()
    const daySlots = slotsRef.current.filter(s => s.weekday === weekday && s.week_start === ws)
    if (daySlots.length === 0) return
    const daySlotIds = daySlots.map(s => s.id)

    applySlots(prev => prev.map(s =>
      s.weekday === weekday && s.week_start === ws ? { ...s, completed } : s
    ), ws)
    applyDays(prev => {
      const without = prev.filter(d => !(d.weekday === weekday && d.week_start === ws))
      if (!completed) return without
      return [...without, {
        id: -Date.now(), user_id: daySlots[0].user_id, week_start: ws, weekday,
        completed: true, completed_at: now,
      }]
    }, ws)
    if (completed) {
      for (const s of daySlots) recordLastPerformed(s.exercise_id, now)
    }

    try {
      await run(async () => {
        const [dayRow] = await Promise.all([
          setDayCompletion(ws, weekday, completed),
          setWorkoutSlotsCompleted(daySlotIds, completed, now),
        ])
        if (dayRow) {
          applyDays(prev => {
            const existing = prev.find(d => d.weekday === weekday && d.week_start === ws)
            if (existing && existing.completed === dayRow.completed) return prev
            return [...prev.filter(d => !(d.weekday === weekday && d.week_start === ws)), dayRow]
          }, ws)
        }
        if (!completed) clearLastPerformedCache()
      }, 'Could not update day')
    } catch (e) {
      clearLastPerformedCache()
      throw e
    }
  }, [run, applySlots, applyDays])

  const updateSlot = useCallback(async (id: number, fields: { custom_sets?: number | null; custom_reps?: string | null; notes?: string }) => {
    if (savingRef.current) return
    const ws = weekRef.current
    await run(async () => {
      await updateWorkoutSlot(id, fields)
      applySlots(prev => prev.map(s => s.id === id ? { ...s, ...fields } : s), ws)
    }, 'Could not update exercise')
  }, [run, applySlots])

  const removeSlot = useCallback(async (id: number): Promise<boolean> => {
    if (savingRef.current) return false
    const ws = weekRef.current
    const removed = slotsRef.current.find(s => s.id === id)
    applySlots(prev => prev.filter(s => s.id !== id), ws)
    await run(async () => {
      await removeWorkoutSlot(id)
      if (removed?.completed) clearLastPerformedCache()
    }, 'Could not remove exercise')
    return true
  }, [run, applySlots])

  // Undo: re-insert removed slots with their original order and completion.
  const restoreSlots = useCallback(async (removed: WorkoutSlot[], dayWasDone = false): Promise<void> => {
    if (removed.length === 0) return
    if (savingRef.current) throw new Error('Another change is still saving. Please try again.')
    const ws = removed[0].week_start
    const weekday = removed[0].weekday
    await run(async () => {
      const created = await restoreWorkoutSlots(removed)
      const dayRow = dayWasDone ? await setDayCompletion(ws, weekday, true) : null
      if (ws === weekRef.current) {
        const dayOrder = (day: string) => WEEKDAYS.indexOf(day as Weekday)
        applySlots(prev => [...prev, ...created].sort(
          (a, b) => dayOrder(a.weekday) - dayOrder(b.weekday) || a.sort_order - b.sort_order,
        ), ws)
        if (dayRow) {
          applyDays(prev => [...prev.filter(d => !(d.weekday === weekday && d.week_start === ws)), dayRow], ws)
        }
      } else {
        invalidateWeek(ws)
      }
      if (created.some(s => s.completed)) clearLastPerformedCache()
    }, 'Could not restore exercises')
  }, [run, applySlots, applyDays])

  // Copy exercises to another day (possibly in another week, e.g. "today")
  const copySlots = useCallback(async (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => {
    if (savingRef.current) return 0
    const source = slotsRef.current
      .filter(s => slotIds.includes(s.id))
      .sort((a, b) => a.sort_order - b.sort_order)
    if (source.length === 0) return 0

    return run(async () => {
      const base = targetWeekStart === weekRef.current
        ? slotsRef.current
            .filter(s => s.weekday === targetWeekday && s.week_start === targetWeekStart)
            .reduce((max, s) => Math.max(max, s.sort_order), 0)
        : undefined
      // Wait for both operations so a partial failure still invalidates the
      // target week after every server write has settled.
      const [copyResult, dayResult] = await Promise.allSettled([
        copyWorkoutSlots(source, targetWeekStart, targetWeekday, base),
        setDayCompletion(targetWeekStart, targetWeekday, false),
      ])
      if (copyResult.status === 'rejected') {
        invalidateWeek(targetWeekStart)
        throw copyResult.reason
      }
      if (dayResult.status === 'rejected') {
        invalidateWeek(targetWeekStart)
        throw dayResult.reason
      }
      const created = copyResult.value
      const dayRow = dayResult.value
      if (targetWeekStart === weekRef.current) {
        applySlots(prev => [...prev, ...created], targetWeekStart)
        applyDays(prev => {
          const without = prev.filter(d => !(d.weekday === targetWeekday && d.week_start === targetWeekStart))
          return dayRow ? [...without, dayRow] : without
        }, targetWeekStart)
      } else {
        invalidateWeek(targetWeekStart)
      }
      return created.length
    }, 'Could not copy exercises')
  }, [run, applySlots, applyDays])

  // Delete all exercises for a day
  const clearDay = useCallback(async (ws: string, weekday: Weekday): Promise<boolean> => {
    if (savingRef.current) return false
    applySlots(prev => prev.filter(s => !(s.weekday === weekday && s.week_start === ws)), ws)
    applyDays(prev => prev.filter(d => !(d.weekday === weekday && d.week_start === ws)), ws)
    if (ws !== weekRef.current) invalidateWeek(ws)
    await run(async () => {
      await clearWorkoutDay(ws, weekday)
      clearLastPerformedCache()
    }, 'Could not clear day')
    return true
  }, [run, applySlots, applyDays])

  const clearError = useCallback(() => setError(null), [])
  const refetch = useCallback(() => fetchPlan(false), [fetchPlan])

  // On the render triggered by a week change, show cached data (or loading)
  // immediately rather than flashing the previous week's slots.
  const pendingCache = loadedWeek === weekStart ? null : weekCache.get(weekStart)
  if (pendingCache) {
    slotsRef.current = pendingCache.slots
    dayRef.current = pendingCache.dayCompletions
  }
  const viewSlots = loadedWeek === weekStart ? slots : pendingCache?.slots ?? EMPTY_SLOTS
  const viewDays = loadedWeek === weekStart ? dayCompletions : pendingCache?.dayCompletions ?? EMPTY_DAYS
  const viewLoading = loadedWeek === weekStart ? loading : !pendingCache
  const viewError = loadedWeek === weekStart ? error : null

  return {
    slots: viewSlots, dayCompletions: viewDays, loading: viewLoading, error: viewError,
    saving,
    clearError,
    addSlot, addSlots, toggleCompleted, markDayDone, updateSlot, removeSlot, copySlots, clearDay,
    restoreSlots, refetch,
  }
}
