import { isValidISODate } from './dates'
import { LS_KEYS, readStringArray, writeStringArray } from './localStore'

// ─── Date-keyed marathon progress (per plan) ─────────────────────────────────
// Progress is stored per plan id under `trakio_marathon_v2_{planId}` as an array
// of ISO calendar dates ("YYYY-MM-DD"). Dates are validated on write and again
// on load so stale, malformed or cross-plan data can never leak into a plan.

export function marathonStorageKey(planId: string): string {
  const safe = planId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'default'
  return `${LS_KEYS.marathonPrefix}${safe}`
}

export function loadMarathonProgress(planId: string, validDates?: ReadonlySet<string>): Set<string> {
  const raw = readStringArray(marathonStorageKey(planId))
  const out = new Set<string>()
  for (const value of raw) {
    if (!isValidISODate(value)) continue
    if (validDates && !validDates.has(value)) continue
    out.add(value)
  }
  return out
}

export function saveMarathonProgress(planId: string, dates: Iterable<string>): void {
  const clean = [...dates].filter(isValidISODate).sort()
  writeStringArray(marathonStorageKey(planId), clean)
}

/** Toggle one date in a progress set, returning a new Set (invalid dates ignored). */
export function toggleMarathonDate(
  current: ReadonlySet<string>,
  date: string,
  validDates?: ReadonlySet<string>,
): Set<string> {
  const next = new Set(current)
  if (next.has(date)) {
    next.delete(date)
    return next
  }
  if (!isValidISODate(date)) return next
  if (validDates && !validDates.has(date)) return next
  next.add(date)
  return next
}
