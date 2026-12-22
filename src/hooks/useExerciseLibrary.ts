import { useState, useLayoutEffect, useCallback, useRef } from 'react'
import {
  loadExerciseLibrary, getCachedExerciseLibrary, addExercise, updateExercise,
  deleteExercise, clearExerciseCache, uploadAudio, deleteAudio,
} from '../lib/exerciseLibrary'
import { toErrorMessage } from '../lib/errors'
import type { ExerciseLibraryItem, NewExerciseLibraryItem } from '../types'

export interface UseExerciseLibraryResult {
  exercises: ExerciseLibraryItem[]
  loading:   boolean
  error:     string | null
  saving:    boolean
  clearError: () => void
  add:       (item: NewExerciseLibraryItem, blob?: Blob | null) => Promise<ExerciseLibraryItem>
  update:    (id: number, fields: Partial<NewExerciseLibraryItem>, blob?: Blob | null, previousAudioUrl?: string | null) => Promise<void>
  remove:    (id: number, audioUrl?: string | null) => Promise<void>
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

  const add = useCallback(async (item: NewExerciseLibraryItem, blob?: Blob | null) => {
    return run(async () => {
      let audioUrl = item.audio_url
      if (blob) audioUrl = await uploadAudio(blob) // upload failure surfaces to the form
      const created = await addExercise({ ...item, audio_url: audioUrl ?? null })
      setExercises(prev => [...prev, created])
      return created
    }, 'Could not save exercise')
  }, [run])

  const update = useCallback(async (
    id: number,
    fields: Partial<NewExerciseLibraryItem>,
    blob?: Blob | null,
    previousAudioUrl?: string | null,
  ) => {
    await run(async () => {
      let audioUrl = fields.audio_url
      if (blob) audioUrl = await uploadAudio(blob)
      const updated = await updateExercise(id, { ...fields, audio_url: audioUrl ?? null })
      setExercises(prev => prev.map(ex => ex.id === id ? updated : ex))
      // Best-effort cleanup of the replaced/cleared recording.
      if (previousAudioUrl && previousAudioUrl !== updated.audio_url) {
        try { await deleteAudio(previousAudioUrl) } catch { /* non-fatal */ }
      }
    }, 'Could not update exercise')
  }, [run])

  const remove = useCallback(async (id: number, audioUrl?: string | null) => {
    await run(async () => {
      await deleteExercise(id, audioUrl)
      setExercises(prev => prev.filter(ex => ex.id !== id))
    }, 'Could not delete exercise')
  }, [run])

  const refetch = useCallback(() => fetch(true), [fetch])
  const clearError = useCallback(() => setError(null), [])

  return { exercises, loading, error, saving, clearError, add, update, remove, refetch }
}
