import { useEffect, useState, useSyncExternalStore } from 'react'
import { getLastPerformedCache, loadAllLastPerformed, subscribeLastPerformed } from '../../lib/workoutPlan'
import { localISO } from '../../lib/dates'
import { daysBetween } from '../marathon'

// ─── Long Game data helpers ──────────────────────────────────────────────────
// The Long Game keeps no local notebook: everything is derived from real
// plans, activity and run logs. These helpers only read and normalise them.

const getNullCache = () => null

export interface LastPerformedHistory {
  /** null while loading or if history is unavailable; empty map means loaded, nothing done yet. */
  map: ReadonlyMap<number, string> | null
  loading: boolean
  unavailable: boolean
}

/** One-shot subscription to the prefetched last-performed map (all exercises). */
export function useLastPerformedHistory(): LastPerformedHistory {
  const map = useSyncExternalStore(subscribeLastPerformed, getLastPerformedCache, getNullCache)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (map) return
    let active = true
    loadAllLastPerformed()
      .then(() => { if (active) setFailed(false) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [map])

  if (map) return { map, loading: false, unavailable: false }
  return { map: null, loading: !failed, unavailable: failed }
}

/** Normalises a last-performed value (timestamp or ISO date) to a local ISO date. */
export function lastPerformedISO(value: string | null | undefined): string | null {
  if (!value) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return localISO(date)
}

/** Whole days since a local ISO date, clamped at zero for future-dated values. */
export function daysSince(date: string, today: string): number {
  return Math.max(0, daysBetween(date, today))
}

/** Friendly recency label used in Due Again. */
export function recencyLabel(lastDate: string | null, today: string, history: LastPerformedHistory): string {
  if (history.loading) return 'Checking history…'
  if (history.unavailable) return 'History unavailable'
  if (!lastDate) return 'Never done'
  const days = daysSince(lastDate, today)
  if (days === 0) return 'Last done today'
  if (days === 1) return 'Last done yesterday'
  return `Last done ${days} days ago`
}

/** A short, plain-text summary of a timestamp for titles. */
export function shortStamp(value: string): string {
  const iso = lastPerformedISO(value)
  return iso ?? value
}
