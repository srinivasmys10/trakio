import { useCallback, useMemo, useState } from 'react'
import { useWorkoutPlan } from '../hooks/useWorkoutPlan'
import { useExerciseLibrary } from '../hooks/useExerciseLibrary'
import { useActivity } from '../hooks/useActivity'
import { useToast } from '../components/toastContext'
import { addDays } from '../lib/dates'
import { deriveDayCompletion } from '../lib/mappers'
import { parseSteps } from '../lib/exerciseSteps'
import { toErrorMessage } from '../lib/errors'
import { computeStreaks } from '../lib/arcade'
import { formatPace, paceSecondsPerKm, type RunLog } from '../lib/runLogs'
import {
  EXERCISE_TYPE_LABELS, WEEKDAYS,
  type ExerciseLibraryItem, type ExerciseType, type Weekday, type WorkoutSlot,
} from '../types'
import { useMode } from './ModeContext'
import { canonicalMuscles, muscleLoad, type CanonicalMuscle } from './muscles'
import {
  countable, currentPlanWeek, daysBetween, nextSession, phaseSummary, planSessions, type ModeRunSession,
} from './marathon'
import {
  loadRunning, logSession, removeFreeRun, removeSessionLog, restoreFreeRun, saveFreeRun, startPlan, stopPlan,
  toggleSession, useRunningState,
} from '../features/running/runningStore'
import { RUNNING_PLANS, getRunningPlan, type RunningPlanTemplate } from '../data/runningPlans'
import type { FreeRun, FreeRunInput } from '../lib/running'
import { logSummary, runHistory, type RunEntry } from '../features/running/history'
import { weekStartOf } from './format'

// ─── View models ─────────────────────────────────────────────────────────────

export interface ModeExercise {
  id: number
  name: string
  description: string
  exerciseType: ExerciseType
  typeLabel: string
  /** Free-text impact areas as entered (first = primary mover). */
  muscleAreas: string[]
  muscles: CanonicalMuscle[]
  defaultSets: number
  defaultReps: string
  steps: string[]
  isFavourite: boolean
  isOwner: boolean
  /** True for an on-device draft that has not been published to the shared library. */
  isDraft: boolean
}

export interface ModeSlot {
  id: number
  date: string
  weekday: Weekday
  position: number
  exercise: ModeExercise
  sets: number
  reps: string
  notes: string
  done: boolean
  raw: WorkoutSlot
}

export interface DayNode {
  date: string
  weekday: Weekday
  slots: ModeSlot[]
  complete: boolean
}

export function toModeExercise(ex: ExerciseLibraryItem, favourites: ReadonlySet<number>, userId: string | null): ModeExercise {
  return {
    id: ex.id,
    name: ex.name,
    description: ex.description,
    exerciseType: ex.exercise_type,
    typeLabel: EXERCISE_TYPE_LABELS[ex.exercise_type]?.label ?? 'Other',
    muscleAreas: ex.impact_areas,
    muscles: canonicalMuscles(ex.impact_areas),
    defaultSets: ex.default_sets,
    defaultReps: ex.default_reps,
    steps: parseSteps(ex),
    isFavourite: favourites.has(ex.id),
    isOwner: userId !== null && ex.created_by === userId,
    isDraft: ex.is_draft === true,
  }
}

/** Muscle load of a list of slots, primary movers weighted double. */
export function slotLoad(slots: readonly ModeSlot[]) {
  return muscleLoad(slots.map(slot => slot.exercise.muscleAreas))
}

// ─── Week plan ───────────────────────────────────────────────────────────────

/** One planner week with every action the modes need: tick, remove/clear with Undo, complete, add. */
export function useWeekPlan(anyDateInWeek: string) {
  const weekStart = weekStartOf(anyDateInWeek)
  const { favourites, userId, notifyChange } = useMode()
  const toast = useToast()
  const plan = useWorkoutPlan(weekStart)
  const { clearError } = plan

  const days: DayNode[] = useMemo(() => WEEKDAYS.map((weekday, index) => {
    const date = addDays(weekStart, index)
    const raw = plan.slots
      .filter(slot => slot.weekday === weekday && slot.week_start === weekStart)
      .sort((a, b) => a.sort_order - b.sort_order)
    const slots = raw.map(slot => ({
      id: slot.id,
      date,
      weekday,
      position: slot.sort_order,
      exercise: toModeExercise(slot.exercise, favourites, userId),
      sets: slot.custom_sets ?? slot.exercise.default_sets,
      reps: slot.custom_reps ?? slot.exercise.default_reps,
      notes: slot.notes,
      done: slot.completed,
      raw: slot,
    }))
    const marked = plan.dayCompletions.some(d => d.weekday === weekday && d.week_start === weekStart && d.completed)
    return { date, weekday, slots, complete: slots.length > 0 && (marked || deriveDayCompletion(raw)) }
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
        description: `${removedSlots.length} exercise${removedSlots.length === 1 ? '' : 's'} removed from ${day.weekday}.`,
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

  /** Adds exercises to several days at once (Build week); returns how many were added. */
  const addWeek = async (entries: Array<{ weekday: Weekday; exerciseIds: number[] }>): Promise<number> => {
    const created = await plan.addSlots(entries)
    clearError()
    notifyChange()
    if (created.length > 0) {
      toast({ title: `${created.length} exercise${created.length === 1 ? '' : 's'} added`, description: `Your week is built across ${entries.length} day${entries.length === 1 ? '' : 's'}.`, tone: 'success' })
    }
    return created.length
  }

  /** Adds exercises to a day; returns how many were added. */
  const addMany = async (date: string, exerciseIds: number[]): Promise<number> => {
    const day = dayFor(date)
    const created = await plan.addSlots([{ weekday: day.weekday, exerciseIds }])
    clearError()
    notifyChange()
    return created.length
  }

  // Saving is tracked for the whole week, so every slot reads the same flag. The
  // slot id stays in the type so pages need no change if this becomes per slot.
  const isBusy: (slotId: number) => boolean = () => plan.saving

  return {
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
    isBusy,
    completing: plan.saving,
    clearing: plan.saving,
  }
}

export type WeekPlan = ReturnType<typeof useWeekPlan>

// ─── Library ─────────────────────────────────────────────────────────────────

export function useLibraryBrowser(pageSize: number) {
  const { favourites, toggleFavourite, userId } = useMode()
  const library = useExerciseLibrary()
  const [query, setQueryRaw] = useState('')
  const [type, setTypeRaw] = useState<ExerciseType | ''>('')
  const [muscle, setMuscleRaw] = useState<CanonicalMuscle | ''>('')
  const [favouritesOnly, setFavouritesRaw] = useState(false)
  const [page, setPage] = useState(1)
  // Any filter change goes back to the first page.
  const setQuery = (value: string) => { setQueryRaw(value); setPage(1) }
  const setType = (value: ExerciseType | '') => { setTypeRaw(value); setPage(1) }
  const setMuscle = (value: CanonicalMuscle | '') => { setMuscleRaw(value); setPage(1) }
  const setFavouritesOnly = (value: boolean) => { setFavouritesRaw(value); setPage(1) }

  const all = useMemo(
    () => library.exercises.map(ex => toModeExercise(ex, favourites, userId)).sort((a, b) => a.name.localeCompare(b.name)),
    [library.exercises, favourites, userId],
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return all.filter(ex =>
      (!q || ex.name.toLowerCase().includes(q) || ex.muscleAreas.some(area => area.toLowerCase().includes(q))) &&
      (!type || ex.exerciseType === type) &&
      (!muscle || ex.muscles.includes(muscle)) &&
      (!favouritesOnly || ex.isFavourite),
    )
  }, [all, query, type, muscle, favouritesOnly])

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)
  const items = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  return {
    query, setQuery, type, setType, muscle, setMuscle, favouritesOnly, setFavouritesOnly,
    page: safePage, setPage,
    list: {
      isPending: library.loading && library.exercises.length === 0,
      isError: Boolean(library.error) && library.exercises.length === 0,
      error: library.error,
      refetch: library.refetch,
    },
    all,
    items,
    total,
    totalPages,
    rangeStart: total === 0 ? 0 : (safePage - 1) * pageSize + 1,
    rangeEnd: Math.min(total, safePage * pageSize),
    filtered: Boolean(query.trim() || type || muscle || favouritesOnly),
    favourite: (exercise: ModeExercise) => toggleFavourite(exercise.id),
    clear: () => { setQuery(''); setType(''); setMuscle(''); setFavouritesOnly(false); setPage(1) },
  }
}

export type LibraryBrowser = ReturnType<typeof useLibraryBrowser>

// ─── Activity (six months, strength + marathon) ──────────────────────────────

export interface ActivityDay {
  date: string
  count: number
}

export function useModeActivity(today: string) {
  const { userId } = useMode()
  const start = addDays(today, -181)
  const strength = useActivity(start, today)
  const running = useRunningState(userId)
  return useMemo(() => {
    const byDate = new Map<string, number>()
    for (const day of strength.activity) {
      if (day.completedCount > 0) byDate.set(day.date, day.completedCount)
    }
    for (const date of running.done) {
      if (date >= start && date <= today) byDate.set(date, (byDate.get(date) ?? 0) + 1)
    }
    for (const run of running.freeRuns) {
      if (run.date >= start && run.date <= today) byDate.set(run.date, (byDate.get(run.date) ?? 0) + 1)
    }
    const days: ActivityDay[] = []
    for (let i = 0; i < 182; i++) {
      const date = addDays(start, i)
      days.push({ date, count: byDate.get(date) ?? 0 })
    }
    const active = days.filter(day => day.count > 0).map(day => day.date)
    const streak = computeStreaks(active, today)
    const weekStart = weekStartOf(today)
    return {
      loading: strength.loading,
      days,
      /** Active days in the last six months. */
      total: active.length,
      streak: streak.current,
      longest: streak.longest,
      /** Active days so far this week. */
      thisWeek: active.filter(date => date >= weekStart).length,
    }
  }, [strength.activity, strength.loading, running.done, running.freeRuns, start, today])
}

// ─── Running (optional plan + free runs) ─────────────────────────────────────

export type { RunEntry } from '../features/running/history'

export function useRunPlan(today: string) {
  const { userId, notifyChange } = useMode()
  const toast = useToast()
  const state = useRunningState(userId)
  const plan = state.plan
  const template: RunningPlanTemplate | null = state.enrollment ? getRunningPlan(state.enrollment.planId) : null

  const sessions = useMemo(() => (plan ? planSessions(plan) : []), [plan])
  const currentWeek = plan ? currentPlanWeek(plan, today) : 1

  const derived = useMemo(() => {
    const counted = countable(sessions)
    const done = counted.filter(session => state.done.has(session.date)).length
    return {
      done,
      total: counted.length,
      pct: counted.length > 0 ? Math.round((done / counted.length) * 100) : 0,
      phases: phaseSummary(sessions, state.done),
      upcoming: nextSession(sessions, state.done, addDays(today, 1)),
      todays: sessions.find(session => session.date === today && !session.isRest) ?? null,
    }
  }, [sessions, state.done, today])

  const history = useMemo(
    () => runHistory(state.freeRuns, plan, state.done, state.logs, state.activities),
    [state.freeRuns, plan, state.done, state.logs, state.activities],
  )

  const sessionsForWeek = useCallback((weekNum: number) => sessions.filter(s => s.weekNum === weekNum), [sessions])
  const weekInfo = (weekNum: number) => plan?.weeks.find(week => week.weekNum === weekNum) ?? null
  const raceDate = template?.hasRace && plan ? plan.raceDate : null

  const fail = (title: string, e: unknown) => {
    toast({ title, description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
  }

  const logRun = async (session: ModeRunSession, value: Omit<RunLog, 'date'>) => {
    try {
      await logSession(session.date, value)
      notifyChange()
      toast({ title: 'Run logged', description: `${session.title} is in your running history.`, tone: 'success' })
    } catch (e) {
      fail('Could not save that run', e)
      throw e
    }
  }

  const removeLog = async (session: ModeRunSession) => {
    try {
      await removeSessionLog(session.date)
      notifyChange()
      toast({ title: 'Run log removed', description: `${session.title} is open again. XP already earned stays.`, tone: 'info' })
    } catch (e) {
      fail('Could not remove that log', e)
      throw e
    }
  }

  const toggle = (session: ModeRunSession) => {
    toggleSession(session.date).then(notifyChange).catch(e => fail('Could not update that session', e))
  }

  const logFreeRun = async (input: FreeRunInput, id?: number) => {
    const noun = input.activityType === 'walk' ? 'Walk' : 'Run'
    try {
      await saveFreeRun(input, id)
      notifyChange()
      toast({ title: id === undefined ? `${noun} logged` : `${noun} updated`, tone: 'success' })
    } catch (e) {
      fail(`Could not save that ${noun.toLowerCase()}`, e)
      throw e
    }
  }

  const deleteFreeRun = async (run: FreeRun) => {
    try {
      await removeFreeRun(run)
      notifyChange()
      toast({
        title: 'Run deleted',
        description: run.date,
        tone: 'info',
        action: {
          label: 'Undo',
          onAction: () => {
            restoreFreeRun(run)
              .then(() => { notifyChange(); toast({ title: 'Run restored', tone: 'success' }) })
              .catch(e => fail('Could not restore that run', e))
          },
        },
      })
    } catch (e) {
      fail('Could not delete that run', e)
    }
  }

  const start = async (planId: string, startDate: string) => {
    const next = getRunningPlan(planId)
    try {
      await startPlan(planId, startDate)
      notifyChange()
      toast({ title: `${next?.name ?? 'Plan'} started`, description: `Week 1 starts ${startDate}.`, tone: 'success' })
    } catch (e) {
      fail('Could not start that plan', e)
    }
  }

  const stop = async () => {
    try {
      await stopPlan()
      notifyChange()
      toast({ title: 'Plan stopped', description: 'Your progress is kept if you start it again from the same week.', tone: 'info' })
    } catch (e) {
      fail('Could not stop the plan', e)
    }
  }

  return {
    plan,
    template,
    active: plan !== null,
    planName: plan?.name ?? 'No plan',
    totalWeeks: plan?.weeks.length ?? 0,
    sessions,
    catalogue: RUNNING_PLANS,
    loading: state.status === 'loading' || state.status === 'idle',
    error: state.status === 'error' ? state.error : null,
    refetch: () => (userId ? loadRunning(userId, true) : Promise.resolve()),
    currentWeek,
    weekSessions: sessionsForWeek(currentWeek),
    sessionsForWeek,
    weekInfo,
    isDone: (date: string) => state.done.has(date),
    logFor: (date: string) => state.logs.get(date) ?? null,
    raceDate,
    /** Days to the plan's race day, or null when the plan has none. */
    daysToRace: raceDate ? daysBetween(today, raceDate) : null,
    freeRuns: state.freeRuns,
    history,
    ...derived,
    logRun,
    removeLog,
    toggle,
    logFreeRun,
    deleteFreeRun,
    start,
    stop,
  }
}

export type RunPlan = ReturnType<typeof useRunPlan>

/** One-line summary of a logged (or just ticked) session. */
export function logLine(runs: RunPlan, date: string): string {
  const log = runs.logFor(date)
  if (!log) return runs.isDone(date) ? 'Done' : ''
  return [
    log.distanceM ? `${Math.round(log.distanceM / 100) / 10} km` : null,
    log.durationS ? `${Math.round(log.durationS / 60)} min` : null,
    formatPace(paceSecondsPerKm(log)) || null,
    log.notes,
  ].filter(Boolean).join(' · ') || 'Done'
}

/** One-line summary of a history entry. */
export function entryLine(entry: Pick<RunEntry, 'distanceM' | 'durationS' | 'notes'>): string {
  return [logSummary(entry), entry.notes].filter(Boolean).join(' · ') || 'Done'
}
