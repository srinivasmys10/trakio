import { useCallback, useEffect, useRef, useState } from 'react'
import {
  loadMarathonProgress, setMarathonDate, toggleMarathonDate,
} from '../lib/marathonProgress'
import { toErrorMessage } from '../lib/errors'

export interface UseMarathonProgressResult {
  completed: ReadonlySet<string>
  toggle:    (date: string) => void
  loading:   boolean
  error:     string | null
}

/**
 * Date-keyed server progress for one marathon plan, with optimistic toggles and
 * rollback on failure. Progress is scoped to the plan id and filtered against
 * `validDates` so switching plans or editing the plan definition never
 * resurrects invalid dates.
 *
 * Mount one instance per plan (e.g. keyed by plan id) so state initialises from
 * that plan's own progress.
 */
export function useMarathonProgress(
  planId: string,
  validDates: ReadonlySet<string>,
): UseMarathonProgressResult {
  const [completed, setCompleted] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const completedRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    let active = true
    void loadMarathonProgress(planId, validDates)
      .then(loaded => {
        if (!active) return
        completedRef.current = loaded
        setCompleted(loaded)
      })
      .catch((e: unknown) => {
        if (active) setError(toErrorMessage(e, 'Could not load your marathon progress.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [planId, validDates])

  const toggle = useCallback((date: string) => {
    const current = completedRef.current
    const next = toggleMarathonDate(current, date, validDates)
    // Invalid or out-of-plan date: the set content did not change.
    if (next.size === current.size && next.has(date) === current.has(date)) return
    const wasCompleted = current.has(date)

    completedRef.current = next
    setCompleted(next)
    setError(null)

    void setMarathonDate(planId, date, !wasCompleted).catch((e: unknown) => {
      // Roll back only if no newer toggle changed this date in the meantime.
      if (completedRef.current.has(date) !== !wasCompleted) return
      const rolledBack = toggleMarathonDate(completedRef.current, date, validDates)
      completedRef.current = rolledBack
      setCompleted(rolledBack)
      setError(toErrorMessage(e, 'Could not update your marathon progress.'))
    })
  }, [planId, validDates])

  return { completed, toggle, loading, error }
}
