import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { isValidISODate } from './dates'
import { appError, isQueueableError } from './errors'
import { enqueueMutation } from './offline/queue'
import { isBrowserOffline, patchCachedValue, readThroughCache } from './offline/readCache'
import { MUTATION_TYPES, type RunLogDeletePayload, type RunLogSavePayload } from './offline/mutationTypes'
import type { MarathonRunLogRow } from '../types/rows'

// ─── Marathon run logs (distance, duration, notes per session date) ──────────
// One row per (user, plan, date) in `marathon_run_logs`. Logging a run also ticks
// the date in `marathon_completions` so the standard marathon view stays in sync.

export interface RunLog {
  date: string
  distanceM: number | null
  durationS: number | null
  notes: string | null
}

export interface RunLogInput {
  distanceKm: string
  minutes: string
  notes: string
}

export type RunLogValidation =
  | { ok: true; value: Omit<RunLog, 'date'> }
  | { ok: false; error: string }

/** Validates the run-log form. Empty fields are allowed and stored as null. */
export function validateRunLogInput(input: RunLogInput): RunLogValidation {
  let distanceM: number | null = null
  const km = input.distanceKm.trim().replace(',', '.')
  if (km) {
    const value = Number(km)
    if (!Number.isFinite(value) || value < 0 || value > 200) {
      return { ok: false, error: 'Distance should be between 0 and 200 km.' }
    }
    distanceM = Math.round(value * 1000)
  }
  let durationS: number | null = null
  const mins = input.minutes.trim().replace(',', '.')
  if (mins) {
    const value = Number(mins)
    if (!Number.isFinite(value) || value < 0 || value > 1440) {
      return { ok: false, error: 'Duration should be between 0 and 1440 minutes.' }
    }
    durationS = Math.round(value * 60)
  }
  const notes = input.notes.trim().slice(0, 500)
  return { ok: true, value: { distanceM, durationS, notes: notes || null } }
}

/** Average pace in seconds per km, or null when distance or time is missing. */
export function paceSecondsPerKm(log: Pick<RunLog, 'distanceM' | 'durationS'>): number | null {
  if (!log.distanceM || !log.durationS || log.distanceM <= 0) return null
  return Math.round(log.durationS / (log.distanceM / 1000))
}

export function formatPace(secondsPerKm: number | null): string {
  if (secondsPerKm === null) return ''
  const minutes = Math.floor(secondsPerKm / 60)
  const seconds = secondsPerKm % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}/km`
}

function rowToRunLog(row: Pick<MarathonRunLogRow, 'date' | 'distance_m' | 'duration_s' | 'notes'>): RunLog {
  return { date: row.date, distanceM: row.distance_m, durationS: row.duration_s, notes: row.notes }
}

export function runLogsCacheKey(planId: string): string {
  return `runlogs:${planId}`
}

function toCache(logs: Iterable<RunLog>): RunLog[] {
  return [...logs]
}

async function patchRunLogsCache(
  userId: string,
  planId: string,
  update: (current: RunLog[]) => RunLog[],
): Promise<void> {
  await patchCachedValue<RunLog[]>(userId, runLogsCacheKey(planId), current => update(current ?? []))
}

export async function loadRunLogs(planId: string): Promise<Map<string, RunLog>> {
  const userId = await getAuthUserId()
  const cached = await readThroughCache<RunLog[]>(userId, runLogsCacheKey(planId), async () => {
    const rows = await runDb<MarathonRunLogRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('marathon_run_logs')
          .select('date, distance_m, duration_s, notes')
          .eq('user_id', userId)
          .eq('plan_id', planId)
        return { data: (data as MarathonRunLogRow[] | null) ?? [], error }
      },
      { fallback: 'Could not load your run logs. Please try again.' },
    )
    const out: RunLog[] = []
    for (const row of rows ?? []) {
      if (isValidISODate(row.date)) out.push(rowToRunLog(row))
    }
    return out
  })
  const map = new Map<string, RunLog>()
  for (const log of cached ?? []) {
    if (isValidISODate(log.date)) map.set(log.date, log)
  }
  return map
}

export async function saveRunLog(planId: string, log: RunLog): Promise<RunLog> {
  if (!isValidISODate(log.date)) throw appError('validation', 'That session date is not valid.')
  const userId = await getAuthUserId()
  const queue = async () => {
    const payload: RunLogSavePayload = { planId, log }
    await enqueueMutation(userId, MUTATION_TYPES.runLogSave, payload)
    await patchRunLogsCache(userId, planId, current => [
      ...current.filter(item => item.date !== log.date),
      log,
    ])
  }
  if (isBrowserOffline()) {
    await queue()
    return log
  }
  try {
    const data = await runDb<MarathonRunLogRow>(
      async () => {
        const { data, error } = await supabase
          .from('marathon_run_logs')
          .upsert(
            {
              user_id: userId,
              plan_id: planId,
              date: log.date,
              distance_m: log.distanceM,
              duration_s: log.durationS,
              notes: log.notes,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,plan_id,date' },
          )
          .select('date, distance_m, duration_s, notes')
          .single()
        return { data: data as MarathonRunLogRow | null, error }
      },
      { fallback: 'Could not save that run. Please try again.' },
    )
    if (!data) throw appError('data', 'Could not save that run. Please try again.')
    const saved = rowToRunLog(data)
    await patchRunLogsCache(userId, planId, current => [
      ...current.filter(item => item.date !== saved.date),
      saved,
    ])
    return saved
  } catch (error) {
    if (!isQueueableError(error)) throw error
    await queue()
    return log
  }
}

export async function deleteRunLog(planId: string, date: string): Promise<void> {
  const userId = await getAuthUserId()
  const queue = async () => {
    const payload: RunLogDeletePayload = { planId, date }
    await enqueueMutation(userId, MUTATION_TYPES.runLogDelete, payload)
    await patchRunLogsCache(userId, planId, current => current.filter(item => item.date !== date))
  }
  if (isBrowserOffline()) {
    await queue()
    return
  }
  try {
    await runDb<null>(
      async () => {
        const { data, error } = await supabase
          .from('marathon_run_logs')
          .delete()
          .eq('user_id', userId)
          .eq('plan_id', planId)
          .eq('date', date)
        return { data: data as null, error }
      },
      { fallback: 'Could not remove that run log. Please try again.' },
    )
    await patchRunLogsCache(userId, planId, current => current.filter(item => item.date !== date))
  } catch (error) {
    if (!isQueueableError(error)) throw error
    await queue()
  }
}

// Keep helper exported for tests if needed.
export { toCache }
