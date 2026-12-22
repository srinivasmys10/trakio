import { useCallback, useState } from 'react'
import { loadMarathonProgress, saveMarathonProgress, toggleMarathonDate } from '../lib/marathonProgress'

export interface UseMarathonProgressResult {
  completed: ReadonlySet<string>
  toggle:    (date: string) => void
}

/**
 * Date-keyed local progress for one marathon plan. Progress is scoped to the
 * plan id and filtered against `validDates` so switching plans or editing the
 * plan definition never resurrects invalid dates.
 *
 * Mount one instance per plan (e.g. keyed by plan id) so state initialises from
 * that plan's own storage key.
 */
export function useMarathonProgress(
  planId: string,
  validDates: ReadonlySet<string>,
): UseMarathonProgressResult {
  const [completed, setCompleted] = useState<Set<string>>(
    () => loadMarathonProgress(planId, validDates),
  )

  const toggle = useCallback((date: string) => {
    setCompleted(prev => {
      const next = toggleMarathonDate(prev, date, validDates)
      if (next === prev || (next.size === prev.size && next.has(date) === prev.has(date))) {
        return prev
      }
      saveMarathonProgress(planId, next)
      return next
    })
  }, [planId, validDates])

  return { completed, toggle }
}
