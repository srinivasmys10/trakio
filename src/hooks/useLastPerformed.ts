import { useEffect, useState } from 'react'
import { loadLastPerformed } from '../lib/workoutPlan'

export interface UseLastPerformedResult {
  lastPerformed: string | null
  loading:       boolean
  error:         string | null
}

interface LastPerformedState {
  exerciseId:    number | null
  lastPerformed: string | null
  loading:       boolean
  error:         string | null
}

/** Loads the most recent completed date for an exercise (null when none). */
export function useLastPerformed(exerciseId: number | null): UseLastPerformedResult {
  const [state, setState] = useState<LastPerformedState>({
    exerciseId: null, lastPerformed: null, loading: false, error: null,
  })

  useEffect(() => {
    if (exerciseId === null) return
    let cancelled = false

    loadLastPerformed(exerciseId)
      .then(value => {
        if (cancelled) return
        setState({ exerciseId, lastPerformed: value, loading: false, error: null })
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setState({
          exerciseId,
          lastPerformed: null,
          loading: false,
          error: e instanceof Error ? e.message : 'Failed to load last performed',
        })
      })

    return () => { cancelled = true }
  }, [exerciseId])

  const isCurrent = state.exerciseId === exerciseId

  return {
    lastPerformed: isCurrent ? state.lastPerformed : null,
    loading:       exerciseId !== null && (!isCurrent || state.loading),
    error:         isCurrent ? state.error : null,
  }
}
