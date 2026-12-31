import { useCallback, useEffect, useRef, useState } from 'react'
import type { GymPlace } from '../types'
import { toErrorMessage } from '../lib/errors'
import { LS_KEYS, readString, writeString } from '../lib/localStore'

// ─── Shared gym place selection (Phase 3C) ───────────────────────────────────
// Loads the user's saved places and remembers which one is active on this
// device for the plate calculator and exercise filters.

export interface UseGymPlacesResult {
  places: GymPlace[]
  loading: boolean
  error: string | null
  selectedId: string
  selectedPlace: GymPlace | null
  setSelectedId: (id: string) => void
  reload: () => Promise<void>
}

export function useGymPlaces(): UseGymPlacesResult {
  const [places, setPlaces] = useState<GymPlace[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedIdState] = useState(() => readString(LS_KEYS.gymPlaceSelected) ?? '')
  const mounted = useRef(true)

  const reload = useCallback(async () => {
    try {
      const { loadGymPlaces } = await import('../lib/gymPlaceRead')
      const list = await loadGymPlaces()
      if (!mounted.current) return
      setPlaces(list)
      setError(null)
    } catch (e: unknown) {
      if (!mounted.current) return
      setError(toErrorMessage(e, 'Could not load your gym places.'))
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void reload()
    if (typeof window === 'undefined') return () => { mounted.current = false }
    const onChange = () => { void reload() }
    const onSelect = (event: Event) => {
      const id = (event as CustomEvent<{ id?: unknown }>).detail?.id
      if (typeof id === 'string') setSelectedIdState(id)
    }
    window.addEventListener('trakio:gym-places-changed', onChange)
    window.addEventListener('trakio:gym-place-selected', onSelect)
    return () => {
      mounted.current = false
      window.removeEventListener('trakio:gym-places-changed', onChange)
      window.removeEventListener('trakio:gym-place-selected', onSelect)
    }
  }, [reload])

  const setSelectedId = useCallback((id: string) => {
    setSelectedIdState(id)
    writeString(LS_KEYS.gymPlaceSelected, id)
    try {
      window.dispatchEvent(new CustomEvent('trakio:gym-place-selected', { detail: { id } }))
    } catch { /* ignore */ }
  }, [])

  const selectedPlace = places.find(place => place.id === selectedId) ?? null

  return { places, loading, error, selectedId, selectedPlace, setSelectedId, reload }
}

