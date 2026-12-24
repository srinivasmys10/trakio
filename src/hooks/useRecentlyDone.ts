import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { getLastPerformedCache, loadAllLastPerformed, subscribeLastPerformed } from '../lib/workoutPlan'
import { recentExercises } from '../lib/workoutBuilder'

const getServerSnapshot = () => null

/**
 * Exercises done in the last week (id → local date), from the prefetched
 * last-performed map, so the builders can put fresh exercises first. Until the
 * map has loaded this is empty and building simply ignores recency.
 */
export function useRecentlyDone(today: string): ReadonlyMap<number, string> {
  const cache = useSyncExternalStore(subscribeLastPerformed, getLastPerformedCache, getServerSnapshot)

  useEffect(() => {
    if (!cache) void loadAllLastPerformed().catch(() => { /* recency is optional */ })
  }, [cache])

  return useMemo(() => (cache ? recentExercises(cache, today) : new Map<number, string>()), [cache, today])
}
