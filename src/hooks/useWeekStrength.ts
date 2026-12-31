import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toErrorMessage } from '../lib/errors'
import { deleteStrengthDraft, readStrengthDraft, type StrengthDraft } from '../lib/offline/strengthDraftStore'
import { emitStrengthChanged } from '../lib/strengthCache'
import { groupStrengthForWeek } from '../lib/plannerStrength'
import { loadStrengthSessions } from '../lib/strengthSessions'
import type { StrengthSession, Weekday } from '../types'

export interface UseWeekStrengthResult {
  sessionsByDay: Record<Weekday, StrengthSession[]>
  draftDay: Weekday | null
  draft: StrengthDraft | null
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  discardDraft: () => Promise<void>
}

/**
 * Loads saved strength sessions (from the offline-aware data layer) and the
 * active local draft for the planner week. Refresh follows the same strength
 * change/offline sync events as the rest of the app so edits and deletes land
 * on the day sheet and week rail without a reload.
 */
export function useWeekStrength(weekStart: string, userId: string | null): UseWeekStrengthResult {
  const [sessions, setSessions] = useState<StrengthSession[]>([])
  const [draft, setDraft] = useState<StrengthDraft | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requestRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestRef.current
    const [sessionsResult, draftResult] = await Promise.allSettled([
      loadStrengthSessions(),
      userId ? readStrengthDraft(userId) : Promise.resolve(null),
    ])
    if (requestRef.current !== requestId) return
    if (draftResult.status === 'fulfilled') setDraft(draftResult.value)
    else setDraft(null)
    if (sessionsResult.status === 'fulfilled') {
      setSessions(sessionsResult.value)
      setError(null)
    } else {
      setError(toErrorMessage(sessionsResult.reason, 'Could not load your strength workouts.'))
    }
    setLoading(false)
  }, [userId])

  useEffect(() => {
    let active = true
    // Defer the initial async load out of the effect body so React does not
    // see a synchronous state update cascading from mount.
    queueMicrotask(() => { if (active) void load() })
    const onChanged = () => { void load() }
    window.addEventListener('trakio:strength-changed', onChanged)
    window.addEventListener('trakio:offline-synced', onChanged)
    return () => {
      active = false
      window.removeEventListener('trakio:strength-changed', onChanged)
      window.removeEventListener('trakio:offline-synced', onChanged)
    }
  }, [load])

  const refresh = useCallback(() => {
    setLoading(true)
    return load()
  }, [load])

  const discardDraft = useCallback(async () => {
    if (!userId) return
    await deleteStrengthDraft(userId)
    setDraft(null)
    // Keep any other mounted strength surface (hub tab, session history) in
    // step with the removed draft.
    emitStrengthChanged(userId)
  }, [userId])

  const buckets = useMemo(
    () => groupStrengthForWeek(weekStart, sessions, draft),
    [weekStart, sessions, draft],
  )

  return {
    sessionsByDay: buckets.sessionsByDay,
    draftDay: buckets.draftDay,
    draft,
    loading,
    error,
    refresh,
    discardDraft,
  }
}
