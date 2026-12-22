import { useCallback, useEffect, useRef, useState } from 'react'
import { loadFavourites, setFavourite } from '../lib/favourites'

export interface UseFavouritesResult {
  favourites: Set<number>
  toggleFavourite: (exerciseId: number) => void
}

/**
 * Server-backed exercise favourites with optimistic toggles and rollback.
 * Mount once per signed-in user (the app shell is keyed by user id).
 */
export function useFavourites(): UseFavouritesResult {
  const [favourites, setFavourites] = useState<Set<number>>(new Set())
  const favouritesRef = useRef<Set<number>>(new Set())

  useEffect(() => {
    let active = true
    void loadFavourites()
      .then(loaded => {
        if (!active) return
        favouritesRef.current = loaded
        setFavourites(loaded)
      })
      .catch(() => { /* favourites are non-critical; keep empty state */ })
    return () => { active = false }
  }, [])

  const toggleFavourite = useCallback((exerciseId: number) => {
    const wasFavourite = favouritesRef.current.has(exerciseId)
    const next = new Set(favouritesRef.current)
    if (wasFavourite) next.delete(exerciseId)
    else next.add(exerciseId)
    favouritesRef.current = next
    setFavourites(next)

    void setFavourite(exerciseId, !wasFavourite).catch(() => {
      // Roll back only if no newer toggle for this exercise superseded this one.
      if (favouritesRef.current.has(exerciseId) !== !wasFavourite) return
      const rolledBack = new Set(favouritesRef.current)
      if (wasFavourite) rolledBack.add(exerciseId)
      else rolledBack.delete(exerciseId)
      favouritesRef.current = rolledBack
      setFavourites(rolledBack)
    })
  }, [])

  return { favourites, toggleFavourite }
}
