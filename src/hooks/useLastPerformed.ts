import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import {
  getLastPerformedCache,
  loadAllLastPerformed,
  subscribeLastPerformed,
} from '../lib/workoutPlan'
import { toErrorMessage } from '../lib/errors'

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
const unsubscribeNoop = () => () => {}
const getNullCache = () => null

export function useLastPerformed(exerciseId: number | null): UseLastPerformedResult {
  // Only subscribe to cache updates when a detail view is open. Otherwise
  // recording last-performed on every checkbox toggle would re-render the
  // entire workout planner page.
  const subscribe = useCallback(
    (onChange: () => void) => (exerciseId === null ? unsubscribeNoop() : subscribeLastPerformed(onChange)),
    [exerciseId],
  )
  const getSnapshot = useCallback(
    () => (exerciseId === null ? null : getLastPerformedCache()),
    [exerciseId],
  )
  const cache = useSyncExternalStore(subscribe, getSnapshot, getNullCache)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (cache) return
    let active = true
    loadAllLastPerformed()
      .then(() => { if (active) setError(null) })
      .catch((e: unknown) => {
        if (active) setError(toErrorMessage(e, 'Failed to load last performed'))
      })
    return () => { active = false }
  }, [cache, exerciseId])

  const lastPerformed = exerciseId !== null && cache
    ? cache.get(exerciseId) ?? null
    : null
  const loading = exerciseId !== null && cache === null && !error

  return { lastPerformed, loading, error }
}
