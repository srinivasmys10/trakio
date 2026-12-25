import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { isValidISODate } from './dates'
import { isQueueableError } from './errors'
import { LS_KEYS, readStringArray } from './localStore'
import { enqueueMutation } from './offline/queue'
import { isBrowserOffline, patchCachedValue, readThroughCache } from './offline/readCache'
import { MUTATION_TYPES, type MarathonSetPayload } from './offline/mutationTypes'

// ─── Date-keyed marathon progress (per plan, server-backed) ───────────────────
// Progress lives in `marathon_completions` keyed by (user_id, plan_id, date).
// Legacy localStorage progress (`trakio_marathon_v2_{planId}`) is imported
// best-effort on first load. Dates are validated on write and again on load so
// stale, malformed or cross-plan data can never leak into a plan.

export function marathonStorageKey(planId: string): string {
  const safe = planId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'default'
  return `${LS_KEYS.marathonPrefix}${safe}`
}

function marathonCacheKey(planId: string): string {
  return `marathon:${planId}`
}

function readLegacyDates(planId: string, validDates?: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const value of readStringArray(marathonStorageKey(planId))) {
    if (!isValidISODate(value)) continue
    if (validDates && !validDates.has(value)) continue
    out.push(value)
  }
  return [...new Set(out)]
}

function clearLegacyDates(planId: string): void {
  try { localStorage.removeItem(marathonStorageKey(planId)) } catch { /* ignore */ }
}

interface MarathonDateRow {
  date: string
}

async function patchMarathonCache(
  userId: string,
  planId: string,
  update: (current: string[]) => string[],
): Promise<void> {
  await patchCachedValue<string[]>(userId, marathonCacheKey(planId), current => update(current ?? []))
}

/** Loads completed dates for one plan (optionally filtered to valid plan dates). */
export async function loadMarathonProgress(
  planId: string,
  validDates?: ReadonlySet<string>,
): Promise<Set<string>> {
  const userId = await getAuthUserId()
  const dates = await readThroughCache<string[]>(userId, marathonCacheKey(planId), async () => {
    const rows = await runDb<MarathonDateRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('marathon_completions')
          .select('date')
          .eq('user_id', userId)
          .eq('plan_id', planId)
        return { data: (data as MarathonDateRow[] | null) ?? [], error }
      },
      { fallback: 'Could not load your marathon progress. Please try again.' },
    )

    const loaded = new Set<string>()
    for (const row of rows ?? []) {
      if (!isValidISODate(row.date)) continue
      if (validDates && !validDates.has(row.date)) continue
      loaded.add(row.date)
    }

    const legacy = readLegacyDates(planId, validDates)
    if (legacy.length > 0) {
      for (const date of legacy) loaded.add(date)
      if (!isBrowserOffline()) {
        try {
          const { error } = await supabase
            .from('marathon_completions')
            .upsert(
              legacy.map(date => ({ user_id: userId, plan_id: planId, date })),
              { onConflict: 'user_id,plan_id,date', ignoreDuplicates: true },
            )
          if (!error) clearLegacyDates(planId)
        } catch {
          // Keep the legacy key and retry on the next load.
        }
      }
    }

    return [...loaded]
  })

  const out = new Set<string>()
  for (const date of dates ?? []) {
    if (!isValidISODate(date)) continue
    if (validDates && !validDates.has(date)) continue
    out.add(date)
  }
  return out
}

/** Marks a single date complete/incomplete. Inputs are validated before writing. */
export async function setMarathonDate(
  planId: string,
  date: string,
  completed: boolean,
): Promise<void> {
  if (!isValidISODate(date)) return
  if (!planId.trim() || planId.length > 64) return
  const userId = await getAuthUserId()

  const queue = async () => {
    const payload: MarathonSetPayload = { planId, date, completed }
    await enqueueMutation(userId, MUTATION_TYPES.marathonSet, payload)
    await patchMarathonCache(userId, planId, current => {
      const next = new Set(current)
      if (completed) next.add(date)
      else next.delete(date)
      return [...next]
    })
  }

  if (isBrowserOffline()) {
    await queue()
    return
  }

  try {
    if (completed) {
      await runDb<null>(
        async () => {
          const { data, error } = await supabase
            .from('marathon_completions')
            .upsert(
              { user_id: userId, plan_id: planId, date },
              { onConflict: 'user_id,plan_id,date', ignoreDuplicates: true },
            )
          return { data: data as null, error }
        },
        { fallback: 'Could not update your marathon progress. Please try again.' },
      )
    } else {
      await runDb<null>(
        async () => {
          const { data, error } = await supabase
            .from('marathon_completions')
            .delete()
            .eq('user_id', userId)
            .eq('plan_id', planId)
            .eq('date', date)
          return { data: data as null, error }
        },
        { fallback: 'Could not update your marathon progress. Please try again.' },
      )
    }
    await patchMarathonCache(userId, planId, current => {
      const next = new Set(current)
      if (completed) next.add(date)
      else next.delete(date)
      return [...next]
    })
  } catch (error) {
    if (!isQueueableError(error)) throw error
    await queue()
  }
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
