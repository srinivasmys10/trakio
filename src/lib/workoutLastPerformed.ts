import { supabase } from './supabase'
import { runDb } from './db'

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

