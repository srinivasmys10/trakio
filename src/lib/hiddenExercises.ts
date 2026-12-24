import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { appError } from './errors'
import type { ExerciseLibraryItem } from '../types'
import type { HiddenExerciseRow } from '../types/rows'

// ─── Exercises hidden from your own library ───────────────────────────────────
// `hidden_exercises` holds one row per exercise a user has hidden. The exercise
// itself is untouched: other people still see it, and plans that use it keep
// it. Every library screen and builder filters the hidden ones out.

let hidden: ReadonlySet<number> | null = null
let owner: string | null = null
let inflight: Promise<ReadonlySet<number>> | null = null
let generation = 0
const listeners = new Set<() => void>()

function publish(next: ReadonlySet<number>): void {
  hidden = next
  for (const listener of listeners) listener()
}

export function subscribeHiddenExercises(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Hidden exercise ids for the signed-in user, or null before the first load. */
export function getHiddenExercises(): ReadonlySet<number> | null {
  return hidden
}

/** Clears the cache (on sign-out), so the next account starts fresh. */
export function clearHiddenExercises(): void {
  generation += 1
  owner = null
  inflight = null
  hidden = null
  for (const listener of listeners) listener()
}

/** The library without the hidden exercises. Returns the same array when nothing is hidden. */
export function withoutHidden(exercises: ExerciseLibraryItem[], ids: ReadonlySet<number> | null): ExerciseLibraryItem[] {
  if (!ids || ids.size === 0) return exercises
  return exercises.filter(ex => !ids.has(ex.id))
}

/** Loads the hidden ids once per signed-in user; concurrent calls share one request. */
export async function loadHiddenExercises(): Promise<ReadonlySet<number>> {
  const userId = await getAuthUserId()
  if (hidden && owner === userId) return hidden
  if (inflight && owner === userId) return inflight
  owner = userId
  const started = generation
  const request = (async () => {
    const rows = await runDb<Pick<HiddenExerciseRow, 'exercise_id'>[]>(
      async () => {
        const { data, error } = await supabase
          .from('hidden_exercises')
          .select('exercise_id')
          .eq('user_id', userId)
        return { data: (data as Pick<HiddenExerciseRow, 'exercise_id'>[] | null) ?? [], error }
      },
      { fallback: 'Could not load your hidden exercises.' },
    )
    const ids = new Set((rows ?? []).map(row => Number(row.exercise_id)))
    if (generation === started && owner === userId) publish(ids)
    return ids
  })()
  inflight = request
  try {
    return await request
  } finally {
    if (inflight === request) inflight = null
  }
}

function change(id: number, hide: boolean): Set<number> {
  const next = new Set(hidden ?? [])
  if (hide) next.add(id)
  else next.delete(id)
  publish(next)
  return next
}

/** Hides an exercise for you. Applies at once; rolled back if the request fails. */
export async function hideExercise(id: number): Promise<void> {
  const started = generation
  const userId = await getAuthUserId()
  if (generation !== started) throw appError('not-authenticated', 'Your account changed. Please try hiding that exercise again.')
  const wasHidden = hidden?.has(id) ?? false
  change(id, true)
  try {
    await runDb<null>(
      async () => {
        const { error } = await supabase
          .from('hidden_exercises')
          .upsert({ user_id: userId, exercise_id: id }, { onConflict: 'user_id,exercise_id', ignoreDuplicates: true })
        return { data: null, error }
      },
      { fallback: 'Could not hide that exercise. Please try again.' },
    )
  } catch (e) {
    // Only roll back the same account's optimistic change; after sign-out the
    // shared set belongs to the next account (or has been cleared).
    if (!wasHidden && generation === started) change(id, false)
    throw e
  }
}

/** Shows a hidden exercise again (also Undo for hideExercise). */
export async function unhideExercise(id: number): Promise<void> {
  const started = generation
  const userId = await getAuthUserId()
  if (generation !== started) throw appError('not-authenticated', 'Your account changed. Please try showing that exercise again.')
  const wasHidden = hidden?.has(id) ?? false
  change(id, false)
  try {
    await runDb<null>(
      async () => {
        const { error } = await supabase
          .from('hidden_exercises')
          .delete()
          .eq('user_id', userId)
          .eq('exercise_id', id)
        return { data: null, error }
      },
      { fallback: 'Could not show that exercise again. Please try again.' },
    )
  } catch (e) {
    if (wasHidden && generation === started) change(id, true)
    throw e
  }
}
