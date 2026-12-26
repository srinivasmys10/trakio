import { useSyncExternalStore } from 'react'
import { getUnits, UNITS_EVENT, type Units } from '../lib/units'

/** The distance-units preference, re-rendering when it changes (M13). */
export function useUnits(): Units {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined') return () => {}
      window.addEventListener(UNITS_EVENT, cb)
      return () => window.removeEventListener(UNITS_EVENT, cb)
    },
    getUnits,
    () => 'metric',
  )
}
