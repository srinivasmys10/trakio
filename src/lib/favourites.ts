import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { LS_KEYS, readNumberSet } from './localStore'
import { isQueueableError } from './errors'
import { enqueueMutation } from './offline/queue'
import { getCachedValue, isBrowserOffline, readThroughCache, setCachedValue } from './offline/readCache'
import { MUTATION_TYPES, type FavouriteSetPayload } from './offline/mutationTypes'

// ─── Server-side exercise favourites ──────────────────────────────────────────
// Favourites live in `exercise_favourites` (owner-only RLS). One-time legacy
// localStorage entries are imported best-effort on first load. Offline toggles
// apply locally and queue for replay; the last cached list is served offline.

interface FavouriteRow {
  exercise_id: number
}

const FAVOURITES_KEY = 'favourites'

function removeLegacyFavourites(): void {
  try { localStorage.removeItem(LS_KEYS.favourites) } catch { /* ignore */ }
}

async function loadFavouritesFromServer(userId: string): Promise<number[]> {
  const rows = await runDb<FavouriteRow[]>(
    async () => {
      const { data, error } = await supabase
        .from('exercise_favourites')
        .select('exercise_id')
        .eq('user_id', userId)
      return { data: (data as FavouriteRow[] | null) ?? [], error }
    },
    { fallback: 'Could not load your favourites. Please try again.' },
  )
  const result = new Set((rows ?? []).map(r => Number(r.exercise_id)))

  const legacy = readNumberSet(LS_KEYS.favourites)
  if (legacy.size > 0) {
    // Drop legacy ids whose exercise no longer exists so the FK cannot fail
    // the whole import batch.
    let existingIds: number[] | null = null
    try {
      const { data, error } = await supabase
        .from('exercise_library')
        .select('id')
        .in('id', [...legacy])
      if (!error) existingIds = ((data as Array<{ id: number }> | null) ?? []).map(r => Number(r.id))
    } catch {
      existingIds = null
    }

    if (existingIds) {
      for (const id of existingIds) result.add(id)
      if (existingIds.length > 0) {
        try {
          const { error } = await supabase
            .from('exercise_favourites')
            .upsert(
              existingIds.map(exercise_id => ({ user_id: userId, exercise_id })),
              { onConflict: 'user_id,exercise_id', ignoreDuplicates: true },
            )
          if (error) return [...result]
        } catch {
          // Leave the legacy key in place and retry on the next load.
          return [...result]
        }
      }
      removeLegacyFavourites()
    } else {
      for (const id of legacy) result.add(id)
    }
  }

  return [...result]
}

async function patchFavouriteCache(userId: string, exerciseId: number, favourite: boolean): Promise<void> {
  const current = (await getCachedValue<number[]>(userId, FAVOURITES_KEY)) ?? []
  const next = new Set(current)
  if (favourite) next.add(exerciseId)
  else next.delete(exerciseId)
  await setCachedValue(userId, FAVOURITES_KEY, [...next])
}

export async function loadFavourites(): Promise<Set<number>> {
  const userId = await getAuthUserId()
  const ids = await readThroughCache<number[]>(
    userId,
    FAVOURITES_KEY,
    () => loadFavouritesFromServer(userId),
  )
  return new Set(ids)
}

export async function setFavourite(exerciseId: number, favourite: boolean): Promise<void> {
  const userId = await getAuthUserId()
  const queue = async () => {
    const payload: FavouriteSetPayload = { exerciseId, favourite }
    await enqueueMutation(userId, MUTATION_TYPES.favouriteSet, payload)
    await patchFavouriteCache(userId, exerciseId, favourite)
  }
  if (isBrowserOffline()) {
    await queue()
    return
  }
  try {
    if (favourite) {
      await runDb<null>(
        async () => {
          const { data, error } = await supabase
            .from('exercise_favourites')
            .upsert(
              { user_id: userId, exercise_id: exerciseId },
              { onConflict: 'user_id,exercise_id', ignoreDuplicates: true },
            )
          return { data: data as null, error }
        },
        { fallback: 'Could not update your favourites. Please try again.' },
      )
    } else {
      await runDb<null>(
        async () => {
          const { data, error } = await supabase
            .from('exercise_favourites')
            .delete()
            .eq('user_id', userId)
            .eq('exercise_id', exerciseId)
          return { data: data as null, error }
        },
        { fallback: 'Could not update your favourites. Please try again.' },
      )
    }
    await patchFavouriteCache(userId, exerciseId, favourite)
  } catch (error) {
    if (isQueueableError(error)) {
      await queue()
      return
    }
    throw error
  }
}
