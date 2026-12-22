import { useState, useEffect, useCallback } from 'react'
import {
  loadWeekWorkout, loadDayCompletions,
  addWorkoutSlot, toggleSlotCompletion, setWorkoutSlotsCompleted,
  setDayCompletion, updateWorkoutSlot, removeWorkoutSlot,
  copyWorkoutSlots, clearWorkoutDay,
  recordLastPerformed, clearLastPerformedCache,
} from '../lib/workoutPlan'
import type { WorkoutSlot, DayCompletion, Weekday } from '../types'

export interface UseWorkoutPlanResult {
  slots:           WorkoutSlot[]
  dayCompletions:  DayCompletion[]
  loading:         boolean
  error:           string | null
  saving:          boolean
  addSlot:         (params: { weekStart: string; weekday: string; exerciseId: number; sets?: number | null; reps?: string | null; notes?: string }) => Promise<void>
  toggleCompleted: (id: number, completed: boolean, weekday: Weekday, weekStart: string, allSlots: WorkoutSlot[]) => Promise<void>
  markDayDone:     (weekStart: string, weekday: Weekday, completed: boolean) => Promise<void>
  updateSlot:      (id: number, fields: { custom_sets?: number | null; custom_reps?: string | null; notes?: string }) => Promise<void>
  removeSlot:      (id: number) => Promise<void>
  copySlots:       (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => Promise<number>
  clearDay:        (weekStart: string, weekday: Weekday) => Promise<void>
  refetch:         () => Promise<void>
}

export function useWorkoutPlan(weekStart: string): UseWorkoutPlanResult {
  const [slots,          setSlots]          = useState<WorkoutSlot[]>([])
  const [dayCompletions, setDayCompletions] = useState<DayCompletion[]>([])
  const [loading,        setLoading]        = useState(true)
  const [error,          setError]          = useState<string | null>(null)
  const [saving,         setSaving]         = useState(false)

  const fetch = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [s, d] = await Promise.all([
        loadWeekWorkout(weekStart),
        loadDayCompletions(weekStart),
      ])
      setSlots(s)
      setDayCompletions(d)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load workout plan')
    } finally { setLoading(false) }
  }, [weekStart])

  useEffect(() => { void fetch() }, [fetch])

  const addSlot = useCallback(async ({ weekStart: ws, weekday, exerciseId, sets, reps, notes }: {
    weekStart: string; weekday: string; exerciseId: number; sets?: number | null; reps?: string | null; notes?: string
  }) => {
    setSaving(true)
    try {
      // When adding to the currently loaded week we already know the day's
      // next sort order, so skip the extra count round-trip.
      const sameWeek = ws === weekStart
      const nextOrder = sameWeek
        ? slots
            .filter(s => s.weekday === weekday)
            .reduce((max, s) => Math.max(max, s.sort_order), 0) + 1
        : undefined
      const created = await addWorkoutSlot({
        week_start: ws, weekday: weekday as Weekday,
        exercise_id: exerciseId,
        custom_sets: sets ?? null, custom_reps: reps ?? null, notes: notes ?? '',
      }, nextOrder)
      setSlots(prev => [...prev, created])
    } finally { setSaving(false) }
  }, [slots, weekStart])

  // Toggle an exercise complete/incomplete, then auto-complete/uncomplete the day
  const toggleCompleted = useCallback(async (
    id: number, completed: boolean, weekday: Weekday, ws: string, allSlots: WorkoutSlot[]
  ) => {
    const now  = new Date().toISOString()
    const slot = allSlots.find(s => s.id === id)

    // Compute and apply the optimistic state before touching the network.
    const updatedSlots = allSlots.map(s => s.id === id ? { ...s, completed } : s)
    const daySlots     = updatedSlots.filter(s => s.weekday === weekday && s.week_start === ws)
    const allDone      = daySlots.length > 0 && daySlots.every(s => s.completed)

    setSlots(prev => prev.map(s => s.id === id ? { ...s, completed } : s))
    setDayCompletions(prev => {
      const filtered = prev.filter(d => !(d.weekday === weekday && d.week_start === ws))
      if (allDone) {
        return [...filtered, {
          id: Date.now(), user_id: '', week_start: ws, weekday,
          completed: true, completed_at: now,
        }]
      }
      return filtered
    })
    if (slot && completed) recordLastPerformed(slot.exercise_id, now)

    setSaving(true)
    try {
      // Both writes are independent → one round-trip in parallel.
      await Promise.all([
        toggleSlotCompletion(id, completed, now),
        setDayCompletion(ws, weekday, allDone),
      ])
      if (slot && !completed) clearLastPerformedCache()
    } catch (e) {
      setSlots(allSlots)
      clearLastPerformedCache()
      void fetch()
      throw e
    } finally { setSaving(false) }
  }, [fetch])

  // Manually toggle the whole day (regardless of individual exercises)
  const markDayDone = useCallback(async (ws: string, weekday: Weekday, completed: boolean) => {
    const now = new Date().toISOString()
    const daySlots = slots.filter(s => s.weekday === weekday && s.week_start === ws)
    const openSlots = completed ? daySlots.filter(s => !s.completed) : []

    // Optimistic UI update.
    setDayCompletions(prev => {
      const filtered = prev.filter(d => !(d.weekday === weekday && d.week_start === ws))
      if (completed) {
        return [...filtered, {
          id: Date.now(), user_id: '', week_start: ws, weekday,
          completed: true, completed_at: now,
        }]
      }
      return filtered
    })
    if (openSlots.length > 0) {
      setSlots(prev => prev.map(s => s.weekday === weekday && s.week_start === ws
        ? { ...s, completed: true }
        : s))
      for (const s of openSlots) recordLastPerformed(s.exercise_id, now)
    }

    setSaving(true)
    try {
      // Day completion + one bulk update for every open slot in parallel.
      await Promise.all([
        setDayCompletion(ws, weekday, completed),
        setWorkoutSlotsCompleted(openSlots.map(s => s.id), true, now),
      ])
    } catch (e) {
      clearLastPerformedCache()
      void fetch()
      throw e
    } finally { setSaving(false) }
  }, [slots, fetch])

  const updateSlot = useCallback(async (id: number, fields: { custom_sets?: number | null; custom_reps?: string | null; notes?: string }) => {
    setSaving(true)
    try {
      await updateWorkoutSlot(id, fields)
      setSlots(prev => prev.map(s => s.id === id ? { ...s, ...fields } : s))
    } finally { setSaving(false) }
  }, [])

  const removeSlot = useCallback(async (id: number) => {
    const removed = slots.find(s => s.id === id)
    setSlots(prev => prev.filter(s => s.id !== id))
    setSaving(true)
    try {
      await removeWorkoutSlot(id)
      if (removed?.completed) clearLastPerformedCache()
    } catch (e) {
      void fetch()
      clearLastPerformedCache()
      throw e
    } finally { setSaving(false) }
  }, [slots, fetch])

  // Copy exercises to another day (possibly in another week, e.g. "today")
  const copySlots = useCallback(async (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => {
    const source = slots.filter(s => slotIds.includes(s.id)).sort((a, b) => a.sort_order - b.sort_order)
    if (source.length === 0) return 0
    const base = targetWeekStart === weekStart
      ? slots
          .filter(s => s.weekday === targetWeekday && s.week_start === targetWeekStart)
          .reduce((max, s) => Math.max(max, s.sort_order), 0)
      : undefined
    setSaving(true)
    try {
      const [created] = await Promise.all([
        copyWorkoutSlots(source, targetWeekStart, targetWeekday, base),
        setDayCompletion(targetWeekStart, targetWeekday, false),
      ])
      if (targetWeekStart === weekStart) {
        setSlots(prev => [...prev, ...created])
        setDayCompletions(prev => prev.filter(d => !(d.weekday === targetWeekday && d.week_start === targetWeekStart)))
      }
      return created.length
    } finally { setSaving(false) }
  }, [slots, weekStart])

  // Delete all exercises for a day
  const clearDay = useCallback(async (ws: string, weekday: Weekday) => {
    setSlots(prev => prev.filter(s => !(s.weekday === weekday && s.week_start === ws)))
    setDayCompletions(prev => prev.filter(d => !(d.weekday === weekday && d.week_start === ws)))
    setSaving(true)
    try {
      await clearWorkoutDay(ws, weekday)
      clearLastPerformedCache()
    } catch (e) {
      void fetch()
      clearLastPerformedCache()
      throw e
    } finally { setSaving(false) }
  }, [fetch])

  return {
    slots, dayCompletions, loading, error, saving,
    addSlot, toggleCompleted, markDayDone, updateSlot, removeSlot, copySlots, clearDay,
    refetch: fetch,
  }
}
