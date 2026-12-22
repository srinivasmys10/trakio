import { useCallback, useEffect, useRef, useState } from 'react'
import { loadActivityRange, type DailyActivity } from '../lib/workoutPlan'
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
  const [activity, setActivity] = useState<DailyActivity[]>([])
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState<string | null>(null)
  const requestRef              = useRef(0)

  const fetch = useCallback(async () => {
    const requestId = ++requestRef.current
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
    setActivity([])
    void fetch()
  }, [fetch])

  return { activity, loading, error, refetch: fetch }
}
