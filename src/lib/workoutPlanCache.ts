import { getCachedExerciseLibrary } from './exerciseLibrary'
import { getCachedValue, patchCachedByPrefix, patchCachedValue } from './offline/readCache'
import { enqueueMutation } from './offline/queue'
import { nextLocalId } from './offline/tempIds'
import { MUTATION_TYPES, type SlotAddEntry, type SlotAddManyPayload } from './offline/mutationTypes'
import type { DayCompletion, ExerciseLibraryItem, WorkoutSlot } from '../types'


export function weekSlotsCacheKey(weekStart: string): string {
  return `week:${weekStart}:slots`
}

export function weekDaysCacheKey(weekStart: string): string {
  return `week:${weekStart}:days`
}

export async function patchWeekSlots(
  userId: string,
  weekStart: string,
  update: (current: WorkoutSlot[]) => WorkoutSlot[],
): Promise<void> {
  await patchCachedValue<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart), current => update(current ?? []))
}

export async function patchWeekDays(
  userId: string,
  weekStart: string,
  update: (current: DayCompletion[]) => DayCompletion[],
): Promise<void> {
  await patchCachedValue<DayCompletion[]>(userId, weekDaysCacheKey(weekStart), current => update(current ?? []))
}

export async function patchWeekSlotsIfCached(
  userId: string,
  weekStart: string,
  update: (current: WorkoutSlot[]) => WorkoutSlot[],
): Promise<void> {
  const current = await getCachedValue<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart))
  if (current === null) return
  await patchCachedValue<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart), value => update(value ?? current))
}

export async function patchWeekDaysIfCached(
  userId: string,
  weekStart: string,
  update: (current: DayCompletion[]) => DayCompletion[],
): Promise<void> {
  const current = await getCachedValue<DayCompletion[]>(userId, weekDaysCacheKey(weekStart))
  if (current === null) return
  await patchCachedValue<DayCompletion[]>(userId, weekDaysCacheKey(weekStart), value => update(value ?? current))
}

export async function exerciseForLocalSlot(userId: string, exerciseId: number): Promise<ExerciseLibraryItem> {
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

export async function cachedWeekSlots(userId: string, weekStart: string): Promise<WorkoutSlot[]> {
  return (await getCachedValue<WorkoutSlot[]>(userId, weekSlotsCacheKey(weekStart))) ?? []
}


export async function patchCachedWeeksBySlot(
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

export function buildLocalSlot(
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

export async function queueSlotAdds(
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

