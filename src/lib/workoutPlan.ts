import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { rowToDayCompletion, rowToSlot } from './mappers'
import { runDb } from './db'
import { appError, isQueueableError } from './errors'
import { enqueueMutation, newMutationId } from './offline/queue'
import { isBrowserOffline, readThroughCache } from './offline/readCache'
import { nextLocalId } from './offline/tempIds'
import { MUTATION_TYPES, type DayClearPayload, type DayCompletePayload, type SlotAddEntry, type SlotCompletePayload } from './offline/mutationTypes'
import type { WorkoutSlot, NewWorkoutSlot, DayCompletion, Weekday } from '../types'
import type { WorkoutDayCompletionRow, WorkoutPlanRowWithExercise } from '../types/rows'
import { weekSlotsCacheKey, weekDaysCacheKey, patchWeekSlots, patchWeekDays, patchWeekSlotsIfCached, patchWeekDaysIfCached, cachedWeekSlots, patchCachedWeeksBySlot, queueSlotAdds } from './workoutPlanCache'

// ─── Shared select (joined exercise) ─────────────────────────────────────────

const SLOT_SELECT = `
  id, user_id, week_start, weekday, exercise_id, custom_sets, custom_reps,
  notes, sort_order, completed_at, created_at,
  exercise_library ( id, name, description, exercise_type, impact_areas,
                     default_sets, default_reps, sort_order, created_by,
                     archived_at, created_at )
`

// ─── Offline read-cache helpers ───────────────────────────────────────────────
// ─── Read ─────────────────────────────────────────────────────────────────────

export async function loadWeekWorkout(weekStart: string): Promise<WorkoutSlot[]> {
  const userId = await getAuthUserId()
  return readThroughCache<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart), async () => {
    const data = await runDb<WorkoutPlanRowWithExercise[]>(
      async () => {
        const { data, error } = await supabase
          .from('workout_plans')
          .select(SLOT_SELECT)
          .eq('user_id', userId)
          .eq('week_start', weekStart)
          .order('weekday').order('sort_order')
        return { data: (data as unknown as WorkoutPlanRowWithExercise[] | null) ?? [], error }
      },
      { fallback: 'Could not load your workout plan. Please try again.' },
    )
    return (data ?? []).map(rowToSlot)
  })
}

export async function loadDayCompletions(weekStart: string): Promise<DayCompletion[]> {
  const userId = await getAuthUserId()
  return readThroughCache<DayCompletion[]>(userId, weekDaysCacheKey(weekStart), async () => {
    const data = await runDb<WorkoutDayCompletionRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('workout_day_completions')
          .select('*')
          .eq('user_id', userId)
          .eq('week_start', weekStart)
        return { data: (data as WorkoutDayCompletionRow[] | null) ?? [], error }
      },
      { fallback: 'Could not load day completions. Please try again.' },
    )
    return (data ?? []).map(rowToDayCompletion)
  })
}

// ─── Add slot ─────────────────────────────────────────────────────────────────

async function countSlotsForDay(
  userId: string,
  weekStart: string,
  weekday: string,
): Promise<number> {
  return runDb<number>(
    async () => {
      const { count, error } = await supabase
        .from('workout_plans')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId).eq('week_start', weekStart).eq('weekday', weekday)
      return { data: count ?? 0, error }
    },
    { fallback: 'Could not prepare the new exercise. Please try again.' },
  )
}

export async function addWorkoutSlot(
  slot: Omit<NewWorkoutSlot, 'sort_order'>,
  sortOrder?: number,
): Promise<WorkoutSlot> {
  const userId = await getAuthUserId()
  let order = sortOrder
  if (order === undefined) {
    if (!isBrowserOffline()) {
      try {
        order = (await countSlotsForDay(userId, slot.week_start, slot.weekday)) + 1
      } catch (error) {
        if (!isQueueableError(error)) throw error
        const cached = await cachedWeekSlots(userId, slot.week_start)
        order = cached
          .filter(s => s.week_start === slot.week_start && s.weekday === slot.weekday)
          .reduce((max, s) => Math.max(max, s.sort_order), 0) + 1
      }
    } else {
      const cached = await cachedWeekSlots(userId, slot.week_start)
      order = cached
        .filter(s => s.week_start === slot.week_start && s.weekday === slot.weekday)
        .reduce((max, s) => Math.max(max, s.sort_order), 0) + 1
    }
  }

  const mutationId = newMutationId()
  const entryBase: Omit<SlotAddEntry, 'localId'> = {
    weekStart: slot.week_start,
    weekday: slot.weekday,
    exerciseId: slot.exercise_id,
    customSets: slot.custom_sets ?? null,
    customReps: slot.custom_reps ?? null,
    notes: slot.notes,
    sortOrder: order,
    completedAt: null,
  }
  if (isBrowserOffline()) {
    const [created] = await queueSlotAdds(userId, [entryBase], mutationId)
    return created
  }

  try {
    const data = await runDb<WorkoutPlanRowWithExercise>(
      async () => {
        const { data, error } = await supabase
          .from('workout_plans')
          .insert({
            user_id: userId, week_start: slot.week_start, weekday: slot.weekday,
            exercise_id: slot.exercise_id, custom_sets: slot.custom_sets ?? null,
            custom_reps: slot.custom_reps ?? null, notes: slot.notes,
            sort_order: order,
            client_mutation_id: mutationId,
          })
          .select(SLOT_SELECT)
          .single()
        return { data: data as unknown as WorkoutPlanRowWithExercise | null, error }
      },
      // INSERT: avoid retrying ambiguous network failures that could duplicate rows.
      { fallback: 'Could not add the exercise. Please try again.', idempotent: false },
    )
    if (!data) throw appError('data', 'Could not add the exercise. Please try again.')
    const created = rowToSlot(data)
    await patchWeekSlotsIfCached(userId, slot.week_start, current => [...current, created])
    return created
  } catch (error) {
    if (!isQueueableError(error)) throw error
    const [created] = await queueSlotAdds(userId, [entryBase], mutationId)
    return created
  }
}

// ─── Bulk add slots (workout builder) ────────────────────────────────────────

export interface NewWorkoutSlotEntry {
  weekday: Weekday
  exerciseId: number
  sortOrder: number
  customSets?: number | null
  customReps?: string | null
  notes?: string
}

/**
 * Inserts multiple generated exercises in one request. Used by "Build my
 * day/week"; callers supply explicit per-day sort orders so one round trip
 * creates the whole selection.
 */
export async function addWorkoutSlots(
  weekStart: string,
  entries: NewWorkoutSlotEntry[],
): Promise<WorkoutSlot[]> {
  if (entries.length === 0) return []
  const userId = await getAuthUserId()
  const mutationId = newMutationId()
  const mutationEntries: Array<Omit<SlotAddEntry, 'localId'>> = entries.map(entry => ({
    weekStart,
    weekday: entry.weekday,
    exerciseId: entry.exerciseId,
    customSets: entry.customSets ?? null,
    customReps: entry.customReps ?? null,
    notes: entry.notes ?? '',
    sortOrder: entry.sortOrder,
    completedAt: null,
  }))
  if (isBrowserOffline()) {
    return queueSlotAdds(userId, mutationEntries, mutationId)
  }
  const rows = entries.map((entry, index) => ({
    user_id: userId,
    week_start: weekStart,
    weekday: entry.weekday,
    exercise_id: entry.exerciseId,
    custom_sets: entry.customSets ?? null,
    custom_reps: entry.customReps ?? null,
    notes: entry.notes ?? '',
    sort_order: entry.sortOrder,
    client_mutation_id: `${mutationId}:${index}`,
  }))

  try {
    const inserted = await runDb<WorkoutPlanRowWithExercise[]>(
      async () => {
        const { data, error } = await supabase
          .from('workout_plans')
          .insert(rows)
          .select(SLOT_SELECT)
        return { data: (data as unknown as WorkoutPlanRowWithExercise[] | null) ?? [], error }
      },
      { fallback: 'Could not add the exercises. Please try again.', idempotent: false },
    )
    const created = (inserted ?? []).map(rowToSlot)
    if (created.length > 0) {
      await patchWeekSlotsIfCached(userId, weekStart, current => [...current, ...created])
    }
    return created
  } catch (error) {
    if (!isQueueableError(error)) throw error
    return queueSlotAdds(userId, mutationEntries, mutationId)
  }
}

// ─── Restore removed slots (Undo) ────────────────────────────────────────────

/**
 * Re-inserts removed slots with their day, order, sets, reps, notes and
 * completion so Undo puts them back as they were. Rows get new ids.
 */
export async function restoreWorkoutSlots(slots: WorkoutSlot[]): Promise<WorkoutSlot[]> {
  if (slots.length === 0) return []
  const userId = await getAuthUserId()
  const now = new Date().toISOString()
  const mutationId = newMutationId()
  const mutationEntries: Array<Omit<SlotAddEntry, 'localId'>> = slots.map(slot => ({
    weekStart: slot.week_start,
    weekday: slot.weekday,
    exerciseId: slot.exercise_id,
    customSets: slot.custom_sets,
    customReps: slot.custom_reps,
    notes: slot.notes,
    sortOrder: slot.sort_order,
    completedAt: slot.completed ? now : null,
  }))
  const queueAll = () => queueSlotAdds(userId, mutationEntries, mutationId)
  if (isBrowserOffline()) return queueAll()
  const rows = slots.map((slot, index) => ({
    user_id: userId,
    week_start: slot.week_start,
    weekday: slot.weekday,
    exercise_id: slot.exercise_id,
    custom_sets: slot.custom_sets,
    custom_reps: slot.custom_reps,
    notes: slot.notes,
    sort_order: slot.sort_order,
    completed_at: slot.completed ? now : null,
    client_mutation_id: `${mutationId}:${index}`,
  }))
  try {
    const inserted = await runDb<WorkoutPlanRowWithExercise[]>(
      async () => {
        const { data, error } = await supabase
          .from('workout_plans')
          .insert(rows)
          .select(SLOT_SELECT)
        return { data: (data as unknown as WorkoutPlanRowWithExercise[] | null) ?? [], error }
      },
      { fallback: 'Could not restore the exercises. Please try again.', idempotent: false },
    )
    const created = (inserted ?? []).map(rowToSlot)
    for (const week of new Set(created.map(slot => slot.week_start))) {
      const weekSlots = created.filter(slot => slot.week_start === week)
      await patchWeekSlotsIfCached(userId, week, current => [...current, ...weekSlots])
    }
    return created
  } catch (error) {
    if (!isQueueableError(error)) throw error
    return queueAll()
  }
}

// ─── Copy slots to another day / clear a day ─────────────────────────────────

/** Copies the given slots to a target week + weekday. Copies start uncompleted. */
export async function copyWorkoutSlots(
  source: WorkoutSlot[],
  targetWeekStart: string,
  targetWeekday: Weekday,
  baseSortOrder?: number,
): Promise<WorkoutSlot[]> {
  if (source.length === 0) return []
  const userId = await getAuthUserId()
  let base = baseSortOrder
  if (base === undefined) {
    if (!isBrowserOffline()) {
      try {
        base = await countSlotsForDay(userId, targetWeekStart, targetWeekday)
      } catch (error) {
        if (!isQueueableError(error)) throw error
        const cached = await cachedWeekSlots(userId, targetWeekStart)
        base = cached
          .filter(s => s.week_start === targetWeekStart && s.weekday === targetWeekday)
          .reduce((max, s) => Math.max(max, s.sort_order), 0)
      }
    } else {
      const cached = await cachedWeekSlots(userId, targetWeekStart)
      base = cached
        .filter(s => s.week_start === targetWeekStart && s.weekday === targetWeekday)
        .reduce((max, s) => Math.max(max, s.sort_order), 0)
    }
  }

  const mutationId = newMutationId()
  const mutationEntries: Array<Omit<SlotAddEntry, 'localId'>> = source.map((s, i) => ({
    weekStart: targetWeekStart,
    weekday: targetWeekday,
    exerciseId: s.exercise_id,
    customSets: s.custom_sets,
    customReps: s.custom_reps,
    notes: s.notes,
    sortOrder: base + i + 1,
    completedAt: null,
  }))
  if (isBrowserOffline()) {
    return queueSlotAdds(userId, mutationEntries, mutationId)
  }
  const rows = source.map((s, i) => ({
    user_id: userId, week_start: targetWeekStart, weekday: targetWeekday,
    exercise_id: s.exercise_id, custom_sets: s.custom_sets, custom_reps: s.custom_reps,
    notes: s.notes, sort_order: base + i + 1,
    client_mutation_id: `${mutationId}:${i}`,
  }))

  try {
    const inserted = await runDb<WorkoutPlanRowWithExercise[]>(
      async () => {
        const { data, error } = await supabase
          .from('workout_plans')
          .insert(rows)
          .select(SLOT_SELECT)
        return { data: (data as unknown as WorkoutPlanRowWithExercise[] | null) ?? [], error }
      },
      { fallback: 'Could not copy exercises. Please try again.', idempotent: false },
    )
    const created = (inserted ?? []).map(rowToSlot)
    if (created.length > 0) {
      await patchWeekSlotsIfCached(userId, targetWeekStart, current => [...current, ...created])
    }
    return created
  } catch (error) {
    if (!isQueueableError(error)) throw error
    return queueSlotAdds(userId, mutationEntries, mutationId)
  }
}

async function queueDayClear(userId: string, weekStart: string, weekday: Weekday): Promise<void> {
  await enqueueMutation<DayClearPayload>(userId, MUTATION_TYPES.dayClear, { weekStart, weekday })
  await patchWeekSlots(userId, weekStart, current => current.filter(
    s => !(s.week_start === weekStart && s.weekday === weekday),
  ))
  await patchWeekDays(userId, weekStart, current => current.filter(
    d => !(d.week_start === weekStart && d.weekday === weekday),
  ))
}

/** Deletes every exercise on a day and clears that day's completion mark. */
export async function clearWorkoutDay(weekStart: string, weekday: Weekday): Promise<void> {
  const userId = await getAuthUserId()
  if (isBrowserOffline()) {
    await queueDayClear(userId, weekStart, weekday)
    return
  }
  try {
    await Promise.all([
      runDb<null>(
        async () => {
          const { data, error } = await supabase
            .from('workout_plans')
            .delete()
            .eq('user_id', userId).eq('week_start', weekStart).eq('weekday', weekday)
          return { data: data as null, error }
        },
        { fallback: 'Could not clear the day. Please try again.' },
      ),
      setDayCompletion(weekStart, weekday, false),
    ])
    await patchWeekSlotsIfCached(userId, weekStart, current => current.filter(
      s => !(s.week_start === weekStart && s.weekday === weekday),
    ))
  } catch (error) {
    if (!isQueueableError(error)) throw error
    await queueDayClear(userId, weekStart, weekday)
  }
}

// ─── Toggle exercise completion ───────────────────────────────────────────────

export async function setWorkoutSlotsCompleted(
  ids: number[],
  completed: boolean,
  completedAt = new Date().toISOString(),
): Promise<void> {
  if (ids.length === 0) return
  const userId = await getAuthUserId()
  const stamp = completed ? completedAt : null
  const payload: SlotCompletePayload = { ids, completed, completedAt }
  const patchCache = () => patchCachedWeeksBySlot(
    userId,
    slot => ids.includes(slot.id),
    slot => ({ ...slot, completed }),
  )
  const queue = async () => {
    await enqueueMutation<SlotCompletePayload>(userId, MUTATION_TYPES.slotComplete, payload)
    await patchCache()
  }
  if (isBrowserOffline()) {
    await queue()
    return
  }
  try {
    const data = await runDb<Array<{ id: number }>>(
      async () => {
        const { data, error } = await supabase
          .from('workout_plans')
          .update({ completed_at: stamp })
          .in('id', ids)
          .eq('user_id', userId)          // defence in depth alongside RLS
          .select('id')
        return { data: (data as Array<{ id: number }> | null) ?? [], error }
      },
      { fallback: 'Could not update exercise completion. Please try again.' },
    )
    if ((data?.length ?? 0) === 0) {
      throw appError('not-found', 'Workout slot was not found or could not be updated.')
    }
    await patchCache()
  } catch (error) {
    if (!isQueueableError(error)) throw error
    await queue()
  }
}

export async function toggleSlotCompletion(
  id: number,
  completed: boolean,
  completedAt = new Date().toISOString(),
): Promise<void> {
  return setWorkoutSlotsCompleted([id], completed, completedAt)
}

// ─── Day-level completion ─────────────────────────────────────────────────────

/**
 * Marks a day complete (upserting the canonical row) or clears it (deleting
 * the row). Clearing deletes rather than writing a null `completed_at` so it
 * matches the optimistic state and works on legacy deployments where the
 * column was created NOT NULL.
 */
export async function setDayCompletion(
  weekStart: string,
  weekday:   Weekday,
  completed: boolean,
): Promise<DayCompletion | null> {
  const userId = await getAuthUserId()
  const queueDay = async (): Promise<DayCompletion | null> => {
    const payload: DayCompletePayload = { weekStart, weekday, completed }
    await enqueueMutation<DayCompletePayload>(userId, MUTATION_TYPES.dayComplete, payload)
    if (!completed) {
      await patchWeekDays(userId, weekStart, current => current.filter(
        d => !(d.week_start === weekStart && d.weekday === weekday),
      ))
      return null
    }
    const now = new Date().toISOString()
    const localId = await nextLocalId(userId)
    const row: DayCompletion = {
      id: localId, user_id: userId, week_start: weekStart, weekday,
      completed: true, completed_at: now,
    }
    await patchWeekDays(userId, weekStart, current => [
      ...current.filter(d => !(d.week_start === weekStart && d.weekday === weekday)),
      row,
    ])
    return row
  }

  if (isBrowserOffline()) return queueDay()

  if (!completed) {
    try {
      await runDb<null>(
        async () => {
          const { data, error } = await supabase
            .from('workout_day_completions')
            .delete()
            .eq('user_id', userId)
            .eq('week_start', weekStart)
            .eq('weekday', weekday)
          return { data: data as null, error }
        },
        { fallback: 'Could not update day completion. Please try again.' },
      )
      await patchWeekDaysIfCached(userId, weekStart, current => current.filter(
        d => !(d.week_start === weekStart && d.weekday === weekday),
      ))
      return null
    } catch (error) {
      if (!isQueueableError(error)) throw error
      return queueDay()
    }
  }

  try {
    const data = await runDb<WorkoutDayCompletionRow>(
      async () => {
        const { data, error } = await supabase
          .from('workout_day_completions')
          .upsert(
            {
              user_id: userId,
              week_start: weekStart,
              weekday,
              completed_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,week_start,weekday' },
          )
          .select('*')
          .single()
        return { data: data as WorkoutDayCompletionRow | null, error }
      },
      { fallback: 'Could not update day completion. Please try again.' },
    )
    if (!data) throw appError('data', 'Could not update day completion. Please try again.')
    const row = rowToDayCompletion(data)
    await patchWeekDaysIfCached(userId, weekStart, current => [
      ...current.filter(d => !(d.week_start === weekStart && d.weekday === weekday)),
      row,
    ])
    return row
  } catch (error) {
    if (!isQueueableError(error)) throw error
    return queueDay()
  }
}

// ─── Re-exports (kept stable for existing callers/tests) ─────────────────────

export {
  clearLastPerformedCache, getLastPerformedCache, loadAllLastPerformed,
  recordLastPerformed, subscribeLastPerformed,
} from './workoutLastPerformed'
export { updateWorkoutSlot, removeWorkoutSlot } from './workoutSlotMutations'
export {
  clearActivityCache, getCachedActivityRange, loadActivityRange, type DailyActivity,
} from './workoutActivity'
