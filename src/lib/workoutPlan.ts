import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { rowToDayCompletion, rowToSlot } from './mappers'
import { localISO } from './dates'
import { runDb } from './db'
import { appError, isQueueableError } from './errors'
import { getCachedExerciseLibrary } from './exerciseLibrary'
import { enqueueMutation, newMutationId } from './offline/queue'
import {
  getCachedValue, isBrowserOffline, patchCachedByPrefix, patchCachedValue, readThroughCache,
} from './offline/readCache'
import { nextLocalId } from './offline/tempIds'
import {
  MUTATION_TYPES,
  type DayClearPayload, type DayCompletePayload, type SlotAddEntry, type SlotAddManyPayload,
  type SlotCompletePayload, type SlotRemovePayload, type SlotUpdatePayload,
} from './offline/mutationTypes'
import type { ExerciseLibraryItem, WorkoutSlot, NewWorkoutSlot, DayCompletion, Weekday } from '../types'
import type { WorkoutDayCompletionRow, WorkoutPlanRowWithExercise } from '../types/rows'

// ─── Shared select (joined exercise) ─────────────────────────────────────────

const SLOT_SELECT = `
  id, user_id, week_start, weekday, exercise_id, custom_sets, custom_reps,
  notes, sort_order, completed_at, created_at,
  exercise_library ( id, name, description, exercise_type, impact_areas,
                     default_sets, default_reps, sort_order, created_by,
                     archived_at, created_at )
`

// ─── Offline read-cache helpers ───────────────────────────────────────────────

export function weekSlotsCacheKey(weekStart: string): string {
  return `week:${weekStart}:slots`
}

export function weekDaysCacheKey(weekStart: string): string {
  return `week:${weekStart}:days`
}

async function patchWeekSlots(
  userId: string,
  weekStart: string,
  update: (current: WorkoutSlot[]) => WorkoutSlot[],
): Promise<void> {
  await patchCachedValue<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart), current => update(current ?? []))
}

async function patchWeekDays(
  userId: string,
  weekStart: string,
  update: (current: DayCompletion[]) => DayCompletion[],
): Promise<void> {
  await patchCachedValue<DayCompletion[]>(userId, weekDaysCacheKey(weekStart), current => update(current ?? []))
}

async function patchWeekSlotsIfCached(
  userId: string,
  weekStart: string,
  update: (current: WorkoutSlot[]) => WorkoutSlot[],
): Promise<void> {
  const current = await getCachedValue<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart))
  if (current === null) return
  await patchCachedValue<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart), value => update(value ?? current))
}

async function patchWeekDaysIfCached(
  userId: string,
  weekStart: string,
  update: (current: DayCompletion[]) => DayCompletion[],
): Promise<void> {
  const current = await getCachedValue<DayCompletion[]>(userId, weekDaysCacheKey(weekStart))
  if (current === null) return
  await patchCachedValue<DayCompletion[]>(userId, weekDaysCacheKey(weekStart), value => update(value ?? current))
}

async function exerciseForLocalSlot(userId: string, exerciseId: number): Promise<ExerciseLibraryItem> {
  const inMemory = getCachedExerciseLibrary()
  const found = inMemory?.find(ex => ex.id === exerciseId)
  if (found) return found
  const cachedLibrary = await getCachedValue<ExerciseLibraryItem[]>(userId, 'library')
  const cached = cachedLibrary?.find(ex => ex.id === exerciseId)
  if (cached) return cached
  const now = new Date().toISOString()
  return {
    id: exerciseId,
    name: 'Unknown exercise',
    description: '',
    exercise_type: 'other',
    impact_areas: [],
    default_sets: 3,
    default_reps: '10',
    sort_order: 0,
    created_by: null,
    created_at: now,
  }
}

async function cachedWeekSlots(userId: string, weekStart: string): Promise<WorkoutSlot[]> {
  return (await getCachedValue<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart))) ?? []
}


async function patchCachedWeeksBySlot(
  userId: string,
  predicate: (slot: WorkoutSlot) => boolean,
  update: (slot: WorkoutSlot) => WorkoutSlot,
): Promise<void> {
  await patchCachedByPrefix<WorkoutSlot[]>(userId, 'week:', (slots, key) => {
    if (!key.endsWith(':slots')) return slots
    let changed = false
    const next = slots.map(slot => {
      if (!predicate(slot)) return slot
      changed = true
      return update(slot)
    })
    return changed ? next : slots
  })
}

function buildLocalSlot(
  userId: string,
  localId: number,
  entry: SlotAddEntry,
  exercise: ExerciseLibraryItem,
): WorkoutSlot {
  return {
    id: localId,
    user_id: userId,
    week_start: entry.weekStart,
    weekday: entry.weekday,
    exercise_id: entry.exerciseId,
    custom_sets: entry.customSets,
    custom_reps: entry.customReps,
    notes: entry.notes,
    sort_order: entry.sortOrder,
    completed: Boolean(entry.completedAt),
    created_at: new Date().toISOString(),
    exercise,
  }
}

async function queueSlotAdds(
  userId: string,
  entries: Array<Omit<SlotAddEntry, 'localId'>>,
  mutationId: string,
): Promise<WorkoutSlot[]> {
  const localEntries: SlotAddEntry[] = []
  const slots: WorkoutSlot[] = []
  for (const entry of entries) {
    const localId = await nextLocalId(userId)
    const full: SlotAddEntry = { ...entry, localId }
    localEntries.push(full)
    const exercise = await exerciseForLocalSlot(userId, entry.exerciseId)
    slots.push(buildLocalSlot(userId, localId, full, exercise))
  }
  if (localEntries.length === 0) return []
  await enqueueMutation<SlotAddManyPayload>(userId, MUTATION_TYPES.slotAdd, { entries: localEntries }, mutationId)
  for (const week of new Set(slots.map(slot => slot.week_start))) {
    const weekSlots = slots.filter(slot => slot.week_start === week)
    await patchWeekSlots(userId, week, current => [...current, ...weekSlots])
  }
  return slots
}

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
    customSets: null,
    customReps: null,
    notes: '',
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
    custom_sets: null,
    custom_reps: null,
    notes: '',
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

// ─── Last performed (prefetched for every exercise) ───────────────────────────

type LastPerformedMap = Map<number, string>

let lastPerformedCache: LastPerformedMap | null = null
let lastPerformedInflight: Promise<LastPerformedMap> | null = null
let lastPerformedGeneration = 0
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
  // Invalidate any in-flight load so a late response from a signed-out user
  // cannot repopulate the cache for the next user on a shared device.
  lastPerformedGeneration += 1
  const hadCache = lastPerformedCache !== null
  lastPerformedCache = null
  lastPerformedInflight = null
  if (hadCache) notifyLastPerformed()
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

/**
 * Loads the latest completed timestamp for every exercise in one shot from the
 * aggregate RPC. Requires the committed migrations; failures surface safely.
 */
export async function loadAllLastPerformed(): Promise<LastPerformedMap> {
  if (lastPerformedCache) return lastPerformedCache
  if (lastPerformedInflight) return lastPerformedInflight

  const generation = lastPerformedGeneration
  const request = (async () => {
    const rpcRows = await runDb<{ exercise_id: number; last_performed: string }[]>(
      async () => {
        const { data, error } = await supabase.rpc('get_exercise_last_performed')
        return { data: data ?? [], error }
      },
      { fallback: 'Could not load last performed dates. Please try again.' },
    )
    const map: LastPerformedMap = new Map()
    for (const row of rpcRows ?? []) {
      if (row.last_performed) map.set(row.exercise_id, row.last_performed)
    }
    // Only publish if the cache was not cleared while the request was in flight.
    if (generation === lastPerformedGeneration) {
      lastPerformedCache = map
      notifyLastPerformed()
    }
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

// ─── Update / Remove slot ─────────────────────────────────────────────────────

export async function updateWorkoutSlot(
  id: number,
  fields: Partial<Pick<WorkoutSlot, 'custom_sets' | 'custom_reps' | 'notes'>>,
): Promise<void> {
  const userId = await getAuthUserId()
  // Column allowlist: never pass arbitrary client objects through to Postgres.
  const patch: Partial<Pick<WorkoutSlot, 'custom_sets' | 'custom_reps' | 'notes'>> = {}
  if ('custom_sets' in fields) patch.custom_sets = fields.custom_sets ?? null
  if ('custom_reps' in fields) patch.custom_reps = fields.custom_reps ?? null
  if ('notes' in fields) patch.notes = fields.notes ?? ''

  const applyCache = () => patchCachedWeeksBySlot(
    userId,
    slot => slot.id === id,
    slot => ({ ...slot, ...patch }),
  )
  const queue = async () => {
    const payload: SlotUpdatePayload = { id, fields: patch }
    await enqueueMutation<SlotUpdatePayload>(userId, MUTATION_TYPES.slotUpdate, payload)
    await applyCache()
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
          .update(patch)
          .eq('id', id)
          .eq('user_id', userId)
          .select('id')
        return { data: (data as Array<{ id: number }> | null) ?? [], error }
      },
      { fallback: 'Could not update the exercise. Please try again.' },
    )
    if ((data?.length ?? 0) === 0) {
      throw appError('not-found', 'Workout slot was not found or could not be updated.')
    }
    await applyCache()
  } catch (error) {
    if (!isQueueableError(error)) throw error
    await queue()
  }
}

export async function removeWorkoutSlot(id: number): Promise<void> {
  const userId = await getAuthUserId()
  const queue = async () => {
    const payload: SlotRemovePayload = { id }
    await enqueueMutation<SlotRemovePayload>(userId, MUTATION_TYPES.slotRemove, payload)
    await patchCachedByPrefix<WorkoutSlot[]>(userId, 'week:', (slots, key) => {
      if (!key.endsWith(':slots')) return slots
      const next = slots.filter(slot => slot.id !== id)
      return next.length === slots.length ? slots : next
    })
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
          .delete()
          .eq('id', id)
          .eq('user_id', userId)
          .select('id')
        return { data: (data as Array<{ id: number }> | null) ?? [], error }
      },
      { fallback: 'Could not remove the exercise. Please try again.' },
    )
    if ((data?.length ?? 0) === 0) {
      throw appError('not-found', 'Workout slot was not found or could not be deleted.')
    }
    await patchCachedByPrefix<WorkoutSlot[]>(userId, 'week:', (slots, key) => {
      if (!key.endsWith(':slots')) return slots
      const next = slots.filter(slot => slot.id !== id)
      return next.length === slots.length ? slots : next
    })
  } catch (error) {
    if (!isQueueableError(error)) throw error
    await queue()
  }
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
