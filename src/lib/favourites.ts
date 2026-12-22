import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { LS_KEYS, readNumberSet } from './localStore'

// ─── Server-side exercise favourites ──────────────────────────────────────────
// Favourites live in `exercise_favourites` (owner-only RLS). One-time legacy
// localStorage entries are imported best-effort on first load.

interface FavouriteRow {
  exercise_id: number
}

function removeLegacyFavourites(): void {
  try { localStorage.removeItem(LS_KEYS.favourites) } catch { /* ignore */ }
}

export async function loadFavourites(): Promise<Set<number>> {
  const userId = await getAuthUserId()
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
          if (error) return result
        } catch {
          // Leave the legacy key in place and retry on the next load.
          return result
        }
      }
      removeLegacyFavourites()
    } else {
      for (const id of legacy) result.add(id)
    }
  }

  return result
}

export async function setFavourite(exerciseId: number, favourite: boolean): Promise<void> {
  const userId = await getAuthUserId()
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
}
