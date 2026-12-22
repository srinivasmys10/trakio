import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  getLastPerformedCache,
  loadAllLastPerformed,
  subscribeLastPerformed,
} from '../lib/workoutPlan'

export interface UseLastPerformedResult {
  lastPerformed: string | null
  loading:       boolean
  error:         string | null
}

/**
 * Reads the latest completed date from the prefetched last-performed map.
 * The map is loaded once in parallel with the initial week data, so opening
 * an exercise detail view requires no network request.
 */
export function useLastPerformed(exerciseId: number | null): UseLastPerformedResult {
  const cache = useSyncExternalStore(
    subscribeLastPerformed,
    getLastPerformedCache,
    () => null,
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (cache) return
    let active = true
    loadAllLastPerformed()
      .then(() => { if (active) setError(null) })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Failed to load last performed')
      })
    return () => { active = false }
  }, [cache, exerciseId])

  const lastPerformed = exerciseId !== null && cache
    ? cache.get(exerciseId) ?? null
    : null
  const loading = exerciseId !== null && cache === null && !error

  return { lastPerformed, loading, error }
}
