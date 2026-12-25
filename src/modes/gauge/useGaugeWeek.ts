import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useWorkoutPlan } from '../../hooks/useWorkoutPlan'
import { useToast } from '../../components/toastContext'
import { deriveDayCompletion } from '../../lib/mappers'
import { toErrorMessage } from '../../lib/errors'
import { WEEKDAYS, type ExerciseLibraryItem, type Weekday, type WorkoutSlot } from '../../types'
import { useMode } from '../ModeContext'
import { toModeExercise, type DayNode, type ModeSlot, type WeekPlan } from '../data'
import { addDays, weekStartOf } from '../format'

// Gauge needs a few more week actions than the shared planner: changing a
// day's set count (to trim a session) and moving an exercise to a lighter day
// (to rebalance), both with Undo. The read model and toggles mirror useWeekPlan
// so the shared build dialogs work unchanged.

export function useGaugeWeek(anyDate: string) {
  const weekStart = weekStartOf(anyDate)
  const { favourites, userId, notifyChange } = useMode()
  const toast = useToast()
  const plan = useWorkoutPlan(weekStart)
  const { clearError } = plan
  const slotsRef = useRef(plan.slots)
  useEffect(() => { slotsRef.current = plan.slots }, [plan.slots])

  const days: DayNode[] = useMemo(() => WEEKDAYS.map((weekday, index) => {
    const date = addDays(weekStart, index)
    const raw = plan.slots
      .filter(slot => slot.weekday === weekday && slot.week_start === weekStart)
      .sort((a, b) => a.sort_order - b.sort_order)
    const slots: ModeSlot[] = raw.map(slot => ({
      id: slot.id,
      date,
      weekday,
      position: slot.sort_order,
      exercise: toModeExercise(slot.exercise as ExerciseLibraryItem, favourites, userId),
      sets: slot.custom_sets ?? slot.exercise.default_sets,
      reps: slot.custom_reps ?? slot.exercise.default_reps,
      notes: slot.notes,
      done: slot.completed,
      raw: slot,
    }))
    const marked = plan.dayCompletions.some(d => d.weekday === weekday && d.week_start === weekStart && d.completed)
    return {
      date,
      weekday,
      slots,
      complete: slots.length > 0 && (marked || deriveDayCompletion(raw)),
    }
  }), [plan.slots, plan.dayCompletions, weekStart, favourites, userId])

  const dayFor = useCallback((date: string): DayNode => (
    days.find(day => day.date === date) ?? { date, weekday: WEEKDAYS[0], slots: [], complete: false }
  ), [days])

  const fail = useCallback((title: string, e: unknown) => {
    clearError()
    toast({ title, description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
  }, [clearError, toast])

  const busy = () => {
    toast({ title: 'Still saving', description: 'Another change is saving. Try again in a moment.', tone: 'info' })
  }

  const toggle = (slot: ModeSlot) => {
    if (plan.saving) return busy()
    plan.toggleCompleted(slot.id, !slot.done, slot.weekday, weekStart)
      .then(notifyChange)
      .catch(e => fail('Could not update that exercise', e))
  }

  const restore = async (removed: WorkoutSlot[], dayWasDone: boolean) => {
    try {
      await plan.restoreSlots(removed, dayWasDone)
      notifyChange()
      toast({ title: removed.length === 1 ? 'Exercise restored' : `${removed.length} exercises restored`, tone: 'success' })
    } catch (e) {
      fail('Could not restore', e)
    }
  }

  const remove = async (slot: ModeSlot) => {
    const dayWasDone = dayFor(slot.date).complete
    try {
      const removed = await plan.removeSlot(slot.id)
      if (!removed) return busy()
      notifyChange()
      toast({
        title: 'Exercise removed',
        description: `${slot.exercise.name} is off ${slot.weekday}.`,
        tone: 'info',
        action: { label: 'Undo', onAction: () => void restore([slot.raw], dayWasDone) },
      })
    } catch (e) {
      fail('Could not remove that exercise', e)
    }
  }

  const wipe = async (date: string) => {
    const day = dayFor(date)
    if (day.slots.length === 0) return
    const removedSlots = day.slots.map(slot => slot.raw)
    try {
      const cleared = await plan.clearDay(weekStart, day.weekday)
      if (!cleared) return busy()
      notifyChange()
      toast({
        title: 'Day cleared',
        description: `${removedSlots.length} exercise${removedSlots.length === 1 ? '' : 's'} off ${day.weekday} with Undo available.`,
        tone: 'info',
        action: { label: 'Undo', onAction: () => void restore(removedSlots, day.complete) },
      })
    } catch (e) {
      fail('Could not clear that day', e)
    }
  }

  const setComplete = (date: string, completed: boolean) => {
    if (plan.saving) return busy()
    const day = dayFor(date)
    plan.markDayDone(weekStart, day.weekday, completed)
      .then(() => {
        notifyChange()
        toast({ title: completed ? 'Day complete' : 'Day reopened', description: `${day.weekday} ${completed ? 'is logged.' : 'is open again.'}`, tone: completed ? 'success' : 'info' })
      })
      .catch(e => fail('Could not update that day', e))
  }

  const addWeek = async (entries: Array<{ weekday: Weekday; exerciseIds: number[] }>): Promise<number> => {
    const created = await plan.addSlots(entries)
    clearError()
    notifyChange()
    if (created.length > 0) {
      toast({ title: `${created.length} exercise${created.length === 1 ? '' : 's'} added`, description: `Your week is built across ${entries.length} day${entries.length === 1 ? '' : 's'}.`, tone: 'success' })
    }
    return created.length
  }

  const addMany = async (date: string, exerciseIds: number[]): Promise<number> => {
    const day = dayFor(date)
    const created = await plan.addSlots([{ weekday: day.weekday, exerciseIds }])
    clearError()
    notifyChange()
    return created.length
  }

  /** Set a slot's custom set count (null clears the override back to the default). */
  const setSets = async (slot: ModeSlot, customSets: number | null) => {
    if (plan.saving) return busy()
    try {
      await plan.updateSlot(slot.id, { custom_sets: customSets })
      notifyChange()
      const next = customSets ?? slot.exercise.defaultSets
      toast({
        title: 'Set count updated',
        description: `${slot.exercise.name} now asks for ${next} ${next === 1 ? 'set' : 'sets'}.`,
        tone: 'info',
        action: {
          label: 'Undo',
          onAction: () => {
            plan.updateSlot(slot.id, { custom_sets: slot.raw.custom_sets })
              .then(() => { notifyChange(); toast({ title: 'Set count restored', tone: 'success' }) })
              .catch(e => fail('Could not restore the set count', e))
          },
        },
      })
    } catch (e) {
      fail('Could not update the set count', e)
    }
  }

  /**
   * Move an exercise to another open day, keeping its sets, reps and notes.
   * Undo removes the copy and re-inserts the original at its old position.
   */
  const moveSlot = async (slot: ModeSlot, target: DayNode): Promise<boolean> => {
    if (plan.saving) { busy(); return false }
    if (slot.date === target.date) return false
    if (slot.done) {
      toast({ title: 'Already logged', description: 'Completed exercises stay on their day.', tone: 'info' })
      return false
    }
    if (target.slots.some(item => item.exercise.id === slot.exercise.id)) {
      toast({ title: 'Already on that day', description: `${slot.exercise.name} is already planned for ${target.weekday}.`, tone: 'info' })
      return false
    }
    const beforeIds = target.slots.map(item => item.id)
    let removed = false
    let added = false
    try {
      removed = await plan.removeSlot(slot.id)
      if (!removed) { busy(); return false }
      added = await plan.addSlot({
        weekStart,
        weekday: target.weekday,
        exerciseId: slot.exercise.id,
        sets: slot.raw.custom_sets,
        reps: slot.raw.custom_reps,
        notes: slot.notes,
      })
      if (!added) {
        await plan.restoreSlots([slot.raw], false)
        removed = false
        notifyChange()
        busy()
        return false
      }
      notifyChange()
      toast({
        title: 'Exercise moved',
        description: `${slot.exercise.name} moved from ${slot.weekday} to ${target.weekday}.`,
        tone: 'success',
        action: {
          label: 'Undo',
          onAction: () => {
            void (async () => {
              try {
                const created = slotsRef.current.find(item =>
                  item.weekday === target.weekday &&
                  item.exercise_id === slot.exercise.id &&
                  !beforeIds.includes(item.id),
                )
                if (created) await plan.removeSlot(created.id)
                await plan.restoreSlots([slot.raw], false)
                notifyChange()
                toast({ title: 'Exercise moved back', tone: 'success' })
              } catch (e) {
                fail('Could not undo the move', e)
              }
            })()
          },
        },
      })
      return true
    } catch (e) {
      if (removed && !added) {
        try {
          await plan.restoreSlots([slot.raw], false)
          notifyChange()
        } catch {
          // The original error is the useful one; the plan resyncs on retry.
        }
      }
      fail('Could not move that exercise', e)
      return false
    }
  }

  const value: WeekPlan & {
    setSets: (slot: ModeSlot, customSets: number | null) => Promise<void>
    moveSlot: (slot: ModeSlot, target: DayNode) => Promise<boolean>
  } = {
    weekStart,
    week: {
      isPending: plan.loading,
      isError: Boolean(plan.error) && plan.slots.length === 0 && !plan.loading,
      error: plan.error,
      refetch: plan.refetch,
    },
    days,
    dayFor,
    toggle,
    remove,
    wipe,
    setComplete,
    addMany,
    addWeek,
    saving: plan.saving,
    isBusy: () => plan.saving,
    completing: plan.saving,
    clearing: plan.saving,
    setSets,
    moveSlot,
  }
  return value
}

export type GaugeWeekPlan = ReturnType<typeof useGaugeWeek>
