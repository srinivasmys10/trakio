import { useState, useEffect, useCallback, useRef } from 'react'
import {
  loadWeekWorkout, loadDayCompletions,
  addWorkoutSlot, toggleSlotCompletion, setWorkoutSlotsCompleted,
  setDayCompletion, updateWorkoutSlot, removeWorkoutSlot,
  copyWorkoutSlots, clearWorkoutDay,
  recordLastPerformed, clearLastPerformedCache,
} from '../lib/workoutPlan'
import { deriveDayCompletion } from '../lib/mappers'
import { toErrorMessage } from '../lib/errors'
import type { WorkoutSlot, DayCompletion, Weekday } from '../types'

export interface UseWorkoutPlanResult {
  slots:           WorkoutSlot[]
  dayCompletions:  DayCompletion[]
  loading:         boolean
  error:           string | null
  saving:          boolean
  clearError:      () => void
  addSlot:         (params: { weekStart: string; weekday: string; exerciseId: number; sets?: number | null; reps?: string | null; notes?: string }) => Promise<void>
  toggleCompleted: (id: number, completed: boolean, weekday: Weekday, weekStart: string) => Promise<void>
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

  // Refs hold the latest state synchronously so async actions never read a
  // stale render snapshot (and can be cancelled when the week changes).
  const slotsRef       = useRef<WorkoutSlot[]>([])
  const dayRef         = useRef<DayCompletion[]>([])
  const requestRef     = useRef(0)

  const applySlots = useCallback((updater: (prev: WorkoutSlot[]) => WorkoutSlot[]) => {
    setSlots(prev => {
      const next = updater(prev)
      slotsRef.current = next
      return next
    })
  }, [])

  const applyDays = useCallback((updater: (prev: DayCompletion[]) => DayCompletion[]) => {
    setDayCompletions(prev => {
      const next = updater(prev)
      dayRef.current = next
      return next
    })
  }, [])

  const fetch = useCallback(async () => {
    const requestId = ++requestRef.current
    setLoading(true); setError(null)
    try {
      const [s, d] = await Promise.all([
        loadWeekWorkout(weekStart),
        loadDayCompletions(weekStart),
      ])
      if (requestRef.current !== requestId) return // a newer week request superseded this one
      slotsRef.current = s
      dayRef.current = d
      setSlots(s)
      setDayCompletions(d)
    } catch (e: unknown) {
      if (requestRef.current !== requestId) return
      setError(toErrorMessage(e, 'Failed to load workout plan'))
    } finally {
      if (requestRef.current === requestId) setLoading(false)
    }
  }, [weekStart])

  useEffect(() => {
    // Clear the previous week immediately so stale slots never flash under the
    // new week header while the request is in flight.
    slotsRef.current = []
    dayRef.current = []
    setSlots([])
    setDayCompletions([])
    void fetch()
  }, [fetch])

  /** Run a mutation with consistent loading/error handling and server resync on failure. */
  const run = useCallback(async <T,>(fn: () => Promise<T>, fallback: string): Promise<T> => {
    setSaving(true)
    setError(null)
    try {
      return await fn()
    } catch (e) {
      setError(toErrorMessage(e, fallback))
      void fetch()
      throw e
    } finally {
      setSaving(false)
    }
  }, [fetch])

  const addSlot = useCallback(async ({ weekStart: ws, weekday, exerciseId, sets, reps, notes }: {
    weekStart: string; weekday: string; exerciseId: number; sets?: number | null; reps?: string | null; notes?: string
  }) => {
    await run(async () => {
      const sameWeek = ws === weekStart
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
      if (sameWeek) applySlots(prev => [...prev, created])
    }, 'Could not add exercise')
  }, [run, weekStart, applySlots])

  // Toggle an exercise complete/incomplete, then auto-complete/uncomplete the day
  const toggleCompleted = useCallback(async (id: number, completed: boolean, weekday: Weekday, ws: string) => {
    const current = slotsRef.current
    const slot = current.find(s => s.id === id)
    if (!slot) return

    const now = new Date().toISOString()
    const updatedSlots = current.map(s => s.id === id ? { ...s, completed } : s)
    const allDone = deriveDayCompletion(
      updatedSlots.filter(s => s.weekday === weekday && s.week_start === ws)
    )

    // Optimistic UI
    applySlots(() => updatedSlots)
    if (allDone) {
      applyDays(prev => [
        ...prev.filter(d => !(d.weekday === weekday && d.week_start === ws)),
        { id: -Date.now(), user_id: slot.user_id, week_start: ws, weekday, completed: true, completed_at: now },
      ])
    }
    if (completed) recordLastPerformed(slot.exercise_id, now)

    await run(async () => {
      const [, dayRow] = await Promise.all([
        toggleSlotCompletion(id, completed, now),
        setDayCompletion(ws, weekday, allDone),
      ])
      // Replace the optimistic day row with the canonical server row.
      applyDays(prev => [
        ...prev.filter(d => !(d.weekday === weekday && d.week_start === ws)),
        dayRow,
      ])
      if (!completed) clearLastPerformedCache()
    }, 'Could not update exercise')
  }, [run, applySlots, applyDays])

  // Manually toggle the whole day. Completion and un-completion are symmetric:
  // both the day row and every slot on the day are updated together.
  const markDayDone = useCallback(async (ws: string, weekday: Weekday, completed: boolean) => {
    const now = new Date().toISOString()
    const daySlots = slotsRef.current.filter(s => s.weekday === weekday && s.week_start === ws)
    if (daySlots.length === 0) return
    const daySlotIds = daySlots.map(s => s.id)

    applySlots(prev => prev.map(s =>
      s.weekday === weekday && s.week_start === ws ? { ...s, completed } : s
    ))
    if (completed) {
      applyDays(prev => [
        ...prev.filter(d => !(d.weekday === weekday && d.week_start === ws)),
        { id: -Date.now(), user_id: daySlots[0].user_id, week_start: ws, weekday, completed: true, completed_at: now },
      ])
      for (const s of daySlots) recordLastPerformed(s.exercise_id, now)
    }

    await run(async () => {
      const [dayRow] = await Promise.all([
        setDayCompletion(ws, weekday, completed),
        setWorkoutSlotsCompleted(daySlotIds, completed, now),
      ])
      applyDays(prev => [
        ...prev.filter(d => !(d.weekday === weekday && d.week_start === ws)),
        dayRow,
      ])
      if (!completed) clearLastPerformedCache()
    }, 'Could not update day')
  }, [run, applySlots, applyDays])

  const updateSlot = useCallback(async (id: number, fields: { custom_sets?: number | null; custom_reps?: string | null; notes?: string }) => {
    await run(async () => {
      await updateWorkoutSlot(id, fields)
      applySlots(prev => prev.map(s => s.id === id ? { ...s, ...fields } : s))
    }, 'Could not update exercise')
  }, [run, applySlots])

  const removeSlot = useCallback(async (id: number) => {
    const removed = slotsRef.current.find(s => s.id === id)
    applySlots(prev => prev.filter(s => s.id !== id))
    await run(async () => {
      await removeWorkoutSlot(id)
      if (removed?.completed) clearLastPerformedCache()
    }, 'Could not remove exercise')
  }, [run, applySlots])

  // Copy exercises to another day (possibly in another week, e.g. "today")
  const copySlots = useCallback(async (slotIds: number[], targetWeekStart: string, targetWeekday: Weekday) => {
    const source = slotsRef.current
      .filter(s => slotIds.includes(s.id))
      .sort((a, b) => a.sort_order - b.sort_order)
    if (source.length === 0) return 0

    return run(async () => {
      const base = targetWeekStart === weekStart
        ? slotsRef.current
            .filter(s => s.weekday === targetWeekday && s.week_start === targetWeekStart)
            .reduce((max, s) => Math.max(max, s.sort_order), 0)
        : undefined
      const [created, dayRow] = await Promise.all([
        copyWorkoutSlots(source, targetWeekStart, targetWeekday, base),
        setDayCompletion(targetWeekStart, targetWeekday, false),
      ])
      if (targetWeekStart === weekStart) {
        applySlots(prev => [...prev, ...created])
        applyDays(prev => [
          ...prev.filter(d => !(d.weekday === targetWeekday && d.week_start === targetWeekStart)),
          dayRow,
        ])
      }
      return created.length
    }, 'Could not copy exercises')
  }, [run, weekStart, applySlots, applyDays])

  // Delete all exercises for a day
  const clearDay = useCallback(async (ws: string, weekday: Weekday) => {
    applySlots(prev => prev.filter(s => !(s.weekday === weekday && s.week_start === ws)))
    applyDays(prev => prev.filter(d => !(d.weekday === weekday && d.week_start === ws)))
    await run(async () => {
      await clearWorkoutDay(ws, weekday)
      clearLastPerformedCache()
    }, 'Could not clear day')
  }, [run, applySlots, applyDays])

  const clearError = useCallback(() => setError(null), [])

  return {
    slots, dayCompletions, loading, error, saving, clearError,
    addSlot, toggleCompleted, markDayDone, updateSlot, removeSlot, copySlots, clearDay,
    refetch: fetch,
  }
}
