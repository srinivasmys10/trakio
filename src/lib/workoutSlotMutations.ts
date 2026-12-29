import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { appError, isQueueableError } from './errors'
import { enqueueMutation } from './offline/queue'
import { isBrowserOffline, patchCachedByPrefix } from './offline/readCache'
import { MUTATION_TYPES, type SlotRemovePayload, type SlotUpdatePayload } from './offline/mutationTypes'
import { patchCachedWeeksBySlot } from './workoutPlanCache'
import type { WorkoutSlot } from '../types'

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


