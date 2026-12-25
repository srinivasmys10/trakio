import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import {
  loadExerciseLibrary, getCachedExerciseLibrary, addExercise, updateExercise,
  deleteExercise, restoreExercise, clearExerciseCache, subscribeExerciseLibrary,
  publishLibraryDraft, discardLibraryDraft,
} from '../lib/exerciseLibrary'
import { toErrorMessage } from '../lib/errors'
import {
  getHiddenExercises, hideExercise, loadHiddenExercises, subscribeHiddenExercises, unhideExercise, withoutHidden,
} from '../lib/hiddenExercises'
import type { ExerciseLibraryItem, NewExerciseLibraryItem } from '../types'

export interface UseExerciseLibraryResult {
  /** The library without the exercises you have hidden. */
  exercises: ExerciseLibraryItem[]
  /** Exercises you have hidden from your library, for "Show hidden". */
  hiddenExercises: ExerciseLibraryItem[]
  loading:   boolean
  error:     string | null
  saving:    boolean
  clearError: () => void
  add:       (item: NewExerciseLibraryItem) => Promise<ExerciseLibraryItem>
  update:    (id: number, fields: Partial<NewExerciseLibraryItem>) => Promise<void>
  remove:    (id: number) => Promise<void>
  /** Undo for remove. */
  restore:   (id: number) => Promise<void>
  /** Hides an exercise from your library only (others still see it). */
  hide:      (id: number) => Promise<void>
  /** Shows a hidden exercise again; also Undo for hide. */
  unhide:    (id: number) => Promise<void>
  /** Publishes a local draft to the shared library after explicit confirmation. */
  publish:   (id: number) => Promise<ExerciseLibraryItem>
  /** Discards an unpublished local draft without changing the shared library. */
  discard:   (id: number) => Promise<void>
  refetch:   () => Promise<void>
}

export function useExerciseLibrary(): UseExerciseLibraryResult {
  const initial = getCachedExerciseLibrary()
  const [exercises, setExercises] = useState<ExerciseLibraryItem[]>(initial ?? [])
  const [loading,   setLoading]   = useState(initial === null)
  const [error,     setError]     = useState<string | null>(null)
  const [saving,    setSaving]    = useState(false)
  const loadIdRef                 = useRef(0)
  const savingRef                 = useRef(0)

  const fetch = useCallback(async (bust = false, silent = false) => {
    const loadId = ++loadIdRef.current
    if (!bust && !silent) {
      const cached = getCachedExerciseLibrary()
      if (cached) {
        setExercises(cached)
        setLoading(false)
        setError(null)
        return
      }
    }
    if (!silent) {
      setLoading(true)
      setError(null)
    }
    if (bust) clearExerciseCache()
    try {
      const items = await loadExerciseLibrary()
      if (loadIdRef.current === loadId) setExercises(items)
    } catch (e: unknown) {
      if (!silent && loadIdRef.current === loadId) {
        setError(toErrorMessage(e, 'Failed to load exercises'))
      }
    } finally {
      if (!silent && loadIdRef.current === loadId) setLoading(false)
    }
  }, [])

  // Layout effect: kick off the library request before first paint so it
  // overlaps with the initial shell layout instead of waiting for an idle frame.
  useLayoutEffect(() => {
    void fetch()
    return () => { loadIdRef.current += 1 }
  }, [fetch])

  // Another screen deleted or restored an exercise: reload quietly. Requests
  // from several screens share one in-flight load.
  useEffect(() => subscribeExerciseLibrary(() => { void fetch(false, true) }), [fetch])

  // Queued mutations replayed with server IDs: refresh so temp IDs resolve.
  useEffect(() => {
    const onSynced = () => { void fetch(true, true) }
    window.addEventListener('trakio:offline-synced', onSynced)
    return () => window.removeEventListener('trakio:offline-synced', onSynced)
  }, [fetch])

  /** Run a mutation with consistent error reporting (errors are surfaced, not swallowed). */
  const run = useCallback(async <T,>(fn: () => Promise<T>, fallback: string): Promise<T> => {
    if (savingRef.current > 0) {
      throw new Error('Another change is still saving. Please try again.')
    }
    savingRef.current += 1
    setSaving(true)
    setError(null)
    try {
      return await fn()
    } catch (e) {
      setError(toErrorMessage(e, fallback))
      // Re-sync from the server in case a failed response was actually applied.
      void fetch(true, true)
      throw e
    } finally {
      savingRef.current -= 1
      if (savingRef.current === 0) setSaving(false)
    }
  }, [fetch])

  const add = useCallback(async (item: NewExerciseLibraryItem) => {
    return run(async () => {
      const created = await addExercise(item)
      setExercises(prev => [...prev, created])
      return created
    }, 'Could not save exercise')
  }, [run])

  const update = useCallback(async (id: number, fields: Partial<NewExerciseLibraryItem>) => {
    await run(async () => {
      const updated = await updateExercise(id, fields)
      setExercises(prev => prev.map(ex => ex.id === id ? updated : ex))
    }, 'Could not update exercise')
  }, [run])

  const remove = useCallback(async (id: number) => {
    await run(async () => {
      await deleteExercise(id)
      setExercises(prev => prev.filter(ex => ex.id !== id))
    }, 'Could not delete exercise')
  }, [run])

  const restore = useCallback(async (id: number) => {
    await run(() => restoreExercise(id), 'Could not restore exercise')
  }, [run])

  // Hidden exercises are one shared set for every screen, loaded once per user.
  const hiddenIds = useSyncExternalStore(subscribeHiddenExercises, getHiddenExercises, getHiddenExercises)
  useEffect(() => {
    if (!hiddenIds) void loadHiddenExercises().catch(() => { /* show everything if it fails */ })
  }, [hiddenIds])
  const visible = useMemo(() => withoutHidden(exercises, hiddenIds), [exercises, hiddenIds])
  const hiddenExercises = useMemo(
    () => (hiddenIds && hiddenIds.size > 0 ? exercises.filter(ex => hiddenIds.has(ex.id)) : []),
    [exercises, hiddenIds],
  )
  const hide = useCallback((id: number) => hideExercise(id), [])
  const unhide = useCallback((id: number) => unhideExercise(id), [])

  const publish = useCallback(async (id: number) => {
    return run(async () => {
      const published = await publishLibraryDraft(id)
      setExercises(prev => [...prev.filter(ex => ex.id !== id && ex.id !== published.id), published])
      return published
    }, 'Could not publish exercise')
  }, [run])

  const discard = useCallback(async (id: number) => {
    await run(async () => {
      await discardLibraryDraft(id)
      setExercises(prev => prev.filter(ex => ex.id !== id))
    }, 'Could not discard draft')
  }, [run])

  const refetch = useCallback(() => fetch(true), [fetch])
  const clearError = useCallback(() => setError(null), [])

  return {
    exercises: visible, hiddenExercises, loading, error, saving, clearError,
    add, update, remove, restore, hide, unhide, publish, discard, refetch,
  }
}
