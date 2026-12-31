import { useCallback, useEffect, useRef, useState } from 'react'
import {
  clearActivityCache, getCachedActivityRange, loadActivityRange, type DailyActivity,
} from '../lib/workoutPlan'
import { toErrorMessage } from '../lib/errors'

export interface UseActivityResult {
  activity: DailyActivity[]
  loading:  boolean
  error:    string | null
  refetch:  () => Promise<void>
}

/**
 * Loads daily activity for a bounded inclusive date range. Late responses from
 * a superseded period are ignored so navigating the heatmap can never show
 * data from the wrong window.
 */
export function useActivity(startISO: string, endISO: string): UseActivityResult {
  const initial = getCachedActivityRange(startISO, endISO)
  const [activity, setActivity] = useState<DailyActivity[]>(initial ?? [])
  const [loading,  setLoading]  = useState(initial === null)
  const [error,    setError]    = useState<string | null>(null)
  const requestRef              = useRef(0)

  const fetch = useCallback(async (force = false) => {
    const requestId = ++requestRef.current
    if (force) clearActivityCache()
    const cached = force ? null : getCachedActivityRange(startISO, endISO)
    if (cached) {
      setActivity(cached)
      setLoading(false)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const data = await loadActivityRange(startISO, endISO)
      if (requestRef.current !== requestId) return
      setActivity(data)
    } catch (e: unknown) {
      if (requestRef.current !== requestId) return
      setError(toErrorMessage(e, 'Failed to load activity'))
    } finally {
      if (requestRef.current === requestId) setLoading(false)
    }
  }, [startISO, endISO])

  useEffect(() => {
    if (!getCachedActivityRange(startISO, endISO)) setActivity([])
    void fetch()
  }, [fetch, startISO, endISO])

  useEffect(() => {
    const onSynced = () => { void fetch(true) }
    const onStrengthChanged = () => { void fetch(true) }
    window.addEventListener('trakio:offline-synced', onSynced)
    window.addEventListener('trakio:strength-changed', onStrengthChanged)
    return () => {
      window.removeEventListener('trakio:offline-synced', onSynced)
      window.removeEventListener('trakio:strength-changed', onStrengthChanged)
    }
  }, [fetch])

  const refetch = useCallback(() => fetch(true), [fetch])

  return { activity, loading, error, refetch }
}
