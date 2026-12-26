import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { appError, isQueueableError } from './errors'
import { isValidISODate, localISO } from './dates'
import { getRunningPlan, progressKeyFor, validateStart } from '../data/runningPlans'
import { enqueueMutation } from './offline/queue'
import {
  getCachedValue, isBrowserOffline, patchCachedValue, readThroughCache, setCachedValue,
} from './offline/readCache'
import { nextLocalId } from './offline/tempIds'
import {
  MUTATION_TYPES,
  type EnrollmentStartPayload, type FreeRunAddPayload, type FreeRunDeletePayload,
  type FreeRunUpdatePayload,
} from './offline/mutationTypes'
import type { FreeRunRow, RunningEnrollmentRow } from '../types/rows'
import type { ActivityType } from './running/activityRecord'

// ─── Running: plan enrolments and free runs ──────────────────────────────────

export interface Enrollment {
  id: number
  planId: string
  startDate: string
  progressKey: string
}

export interface FreeRun {
  id: number
  /** Stable across delete + Undo, so rewards are never paid twice. */
  ref: string
  activityType: ActivityType
  date: string
  distanceM: number | null
  durationS: number | null
  notes: string | null
}

export interface FreeRunInput {
  activityType?: ActivityType
  date: string
  distanceM: number | null
  durationS: number | null
  notes: string | null
  /** Pass the original ref when restoring a deleted run. */
  ref?: string
}

function freeRunType(value: unknown): ActivityType {
  return value === 'walk' ? 'walk' : 'run'
}

function rowToEnrollment(row: Pick<RunningEnrollmentRow, 'id' | 'plan_id' | 'start_date' | 'progress_key'>): Enrollment {
  return { id: row.id, planId: row.plan_id, startDate: row.start_date, progressKey: row.progress_key }
}

function rowToFreeRun(row: Pick<FreeRunRow, 'id' | 'ref' | 'run_date' | 'distance_m' | 'duration_s' | 'notes'> & { activity_type?: string }): FreeRun {
  return {
    id: row.id, ref: row.ref, activityType: freeRunType(row.activity_type), date: row.run_date,
    distanceM: row.distance_m, durationS: row.duration_s, notes: row.notes,
  }
}

const ENROLLMENT_COLUMNS = 'id, plan_id, start_date, progress_key'
const FREE_RUN_COLUMNS = 'id, ref, activity_type, run_date, distance_m, duration_s, notes'

const ENROLLMENT_KEY = 'running:enrollment'
const FREE_RUNS_KEY = 'running:freeRuns'

function newRunRef(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    /* fall through */
  }
  // RFC 4122 v4 shape so it satisfies the server's uuid column.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const random = Math.floor(Math.random() * 16)
    const value = char === 'x' ? random : (random & 0x3) | 0x8
    return value.toString(16)
  })
}

async function patchFreeRunsCache(
  userId: string,
  update: (current: FreeRun[]) => FreeRun[],
): Promise<void> {
  await patchCachedValue<FreeRun[]>(userId, FREE_RUNS_KEY, current => update(current ?? []))
}

async function patchFreeRunsIfCached(
  userId: string,
  update: (current: FreeRun[]) => FreeRun[],
): Promise<void> {
  const current = await getCachedValue<FreeRun[]>(userId, FREE_RUNS_KEY)
  if (current === null) return
  await patchCachedValue<FreeRun[]>(userId, FREE_RUNS_KEY, value => update(value ?? current))
}

// ─── Cache helpers for rich runs (src/lib/runActivities.ts) ──────────────────
// A recorded or imported run is mirrored into free_runs server-side by the
// save_run_activity RPC; these keep the cached run list in step meanwhile.

/** Adds (or replaces, matched by ref) the cached summary of a rich run. */
export async function cacheLinkedFreeRun(userId: string, run: FreeRun): Promise<void> {
  await patchFreeRunsCache(userId, current => [run, ...current.filter(item => item.ref !== run.ref)])
}

/** Removes the cached summary of a rich run. */
export async function removeCachedFreeRunByRef(userId: string, ref: string): Promise<void> {
  await patchFreeRunsIfCached(userId, current => current.filter(item => item.ref !== ref))
}

/** Updates the cached notes of a rich run's summary. */
export async function patchCachedFreeRunNotes(userId: string, ref: string, notes: string | null): Promise<void> {
  await patchFreeRunsIfCached(userId, current => current.map(item => item.ref === ref ? { ...item, notes } : item))
}

/** The active enrolment, or null. Enrolments for plans no longer in the catalogue are ignored. */
export async function loadActiveEnrollment(): Promise<Enrollment | null> {
  const userId = await getAuthUserId()
  const row = await readThroughCache<Enrollment | null>(userId, ENROLLMENT_KEY, async () => {
    const data = await runDb<RunningEnrollmentRow | null>(
      async () => {
        const { data, error } = await supabase
          .from('running_enrollments')
          .select(ENROLLMENT_COLUMNS)
          .eq('user_id', userId)
          .eq('status', 'active')
          .maybeSingle()
        return { data: (data as RunningEnrollmentRow | null) ?? null, error }
      },
      { fallback: 'Could not load your running plan. Please try again.' },
    )
    if (!data || !getRunningPlan(data.plan_id)) return null
    return rowToEnrollment(data)
  })
  if (!row || !getRunningPlan(row.planId)) return null
  return row
}

/** Archives the active enrolment (if any) and starts `planId` on `startDate` (a Monday). */
export async function startEnrollment(planId: string, startDate: string): Promise<Enrollment> {
  const template = getRunningPlan(planId)
  if (!template) throw appError('validation', 'That plan is not available.')
  if (!isValidISODate(startDate)) throw appError('validation', 'Choose a valid start date.')
  const invalid = validateStart(template, startDate, localISO(new Date()))
  if (invalid) throw appError('validation', invalid)
  const userId = await getAuthUserId()
  const progressKey = progressKeyFor(planId, startDate)

  const queue = async (): Promise<Enrollment> => {
    const payload: EnrollmentStartPayload = { planId, startDate, progressKey }
    await enqueueMutation(userId, MUTATION_TYPES.enrollmentStart, payload)
    const localEnrollment: Enrollment = {
      id: await nextLocalId(userId), planId, startDate, progressKey,
    }
    await patchCachedValue<Enrollment | null>(userId, ENROLLMENT_KEY, () => localEnrollment)
    return localEnrollment
  }

  if (isBrowserOffline()) return queue()

  try {
    await stopEnrollment()
    const data = await runDb<RunningEnrollmentRow>(
      async () => {
        // Restarting the same plan from the same Monday reuses that enrolment.
        const { data, error } = await supabase
          .from('running_enrollments')
          .upsert(
            { user_id: userId, plan_id: planId, start_date: startDate, progress_key: progressKey, status: 'active', archived_at: null },
            { onConflict: 'user_id,progress_key' },
          )
          .select(ENROLLMENT_COLUMNS)
          .single()
        return { data: data as RunningEnrollmentRow | null, error }
      },
      { fallback: 'Could not start that plan. Please try again.' },
    )
    if (!data) throw appError('data', 'Could not start that plan. Please try again.')
    const enrollment = rowToEnrollment(data)
    await patchCachedValue<Enrollment | null>(userId, ENROLLMENT_KEY, () => enrollment)
    return enrollment
  } catch (error) {
    if (!isQueueableError(error)) throw error
    return queue()
  }
}

/** Archives the active enrolment. Progress is kept under its key. */
export async function stopEnrollment(): Promise<void> {
  const userId = await getAuthUserId()
  const queue = async () => {
    await enqueueMutation(userId, MUTATION_TYPES.enrollmentStop, {})
    await setCachedValue<Enrollment | null>(userId, ENROLLMENT_KEY, null)
  }
  if (isBrowserOffline()) {
    await queue()
    return
  }
  try {
    await runDb<null>(
      async () => {
        const { error } = await supabase
          .from('running_enrollments')
          .update({ status: 'archived', archived_at: new Date().toISOString() })
          .eq('user_id', userId)
          .eq('status', 'active')
        return { data: null, error }
      },
      { fallback: 'Could not stop your current plan. Please try again.' },
    )
    await setCachedValue<Enrollment | null>(userId, ENROLLMENT_KEY, null)
  } catch (error) {
    if (!isQueueableError(error)) throw error
    await queue()
  }
}

export async function loadFreeRuns(limit = 500): Promise<FreeRun[]> {
  const userId = await getAuthUserId()
  const rows = await readThroughCache<FreeRun[]>(userId, FREE_RUNS_KEY, async () => {
    const data = await runDb<FreeRunRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('free_runs')
          .select(FREE_RUN_COLUMNS)
          .eq('user_id', userId)
          .order('run_date', { ascending: false })
          .order('id', { ascending: false })
          .limit(limit)
        return { data: (data as FreeRunRow[] | null) ?? [], error }
      },
      { fallback: 'Could not load your runs. Please try again.' },
    )
    return (data ?? []).map(rowToFreeRun)
  })
  return (rows ?? []).map(run => ({ ...run, activityType: run.activityType === 'walk' ? 'walk' : 'run' }))
}

function checkRun(input: FreeRunInput): void {
  if (!isValidISODate(input.date)) throw appError('validation', 'Choose a valid date.')
  if (input.distanceM === null && input.durationS === null) {
    throw appError('validation', 'Add a distance or a duration.')
  }
  if (input.activityType !== undefined && input.activityType !== 'run' && input.activityType !== 'walk') {
    throw appError('validation', 'Choose run or walk.')
  }
}

export async function addFreeRun(input: FreeRunInput): Promise<FreeRun> {
  checkRun(input)
  const userId = await getAuthUserId()
  const ref = input.ref ?? newRunRef()
  const activityType = input.activityType ?? 'run'

  const queue = async (): Promise<FreeRun> => {
    const localId = await nextLocalId(userId)
    const run: FreeRun = {
      id: localId, ref, activityType, date: input.date, distanceM: input.distanceM,
      durationS: input.durationS, notes: input.notes,
    }
    const payload: FreeRunAddPayload = {
      localId, ref, activityType, date: input.date, distanceM: input.distanceM,
      durationS: input.durationS, notes: input.notes,
    }
    await enqueueMutation(userId, MUTATION_TYPES.freeRunAdd, payload)
    await patchFreeRunsCache(userId, current => [run, ...current.filter(item => item.id !== localId && item.ref !== ref)])
    return run
  }

  if (isBrowserOffline()) return queue()

  try {
    const row = await runDb<FreeRunRow>(
      async () => {
        const { data, error } = await supabase
          .from('free_runs')
          .insert({
            user_id: userId,
            ref,
            activity_type: activityType,
            run_date: input.date,
            distance_m: input.distanceM,
            duration_s: input.durationS,
            notes: input.notes,
          })
          .select(FREE_RUN_COLUMNS)
          .single()
        return { data: data as FreeRunRow | null, error }
      },
      { fallback: 'Could not save that run. Please try again.', idempotent: false },
    )
    if (!row) throw appError('data', 'Could not save that run. Please try again.')
    const run = rowToFreeRun(row)
    await patchFreeRunsIfCached(userId, current => [run, ...current.filter(item => item.id !== run.id && item.ref !== run.ref)])
    return run
  } catch (error) {
    if (!isQueueableError(error)) throw error
    return queue()
  }
}

export async function updateFreeRun(id: number, input: FreeRunInput): Promise<FreeRun> {
  checkRun(input)
  const userId = await getAuthUserId()

  const queue = async (): Promise<FreeRun> => {
    const current = await getCachedValue<FreeRun[]>(userId, FREE_RUNS_KEY)
    const existing = current?.find(item => item.id === id)
    // Saved activities keep their type; edits never flip run <-> walk.
    const activityType = existing?.activityType ?? input.activityType ?? 'run'
    const queuedInput: FreeRunInput = { ...input, activityType }
    const payload: FreeRunUpdatePayload = { id, input: queuedInput }
    await enqueueMutation(userId, MUTATION_TYPES.freeRunUpdate, payload)
    const run: FreeRun = {
      id,
      ref: existing?.ref ?? input.ref ?? newRunRef(),
      activityType,
      date: input.date,
      distanceM: input.distanceM,
      durationS: input.durationS,
      notes: input.notes,
    }
    await patchFreeRunsCache(userId, runs => runs.map(item => item.id === id ? run : item))
    return run
  }

  if (id < 0 || isBrowserOffline()) return queue()

  try {
    const row = await runDb<FreeRunRow>(
      async () => {
        const { data, error } = await supabase
          .from('free_runs')
          .update({
            run_date: input.date,
            distance_m: input.distanceM,
            duration_s: input.durationS,
            notes: input.notes,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id)
          .eq('user_id', userId)
          .select(FREE_RUN_COLUMNS)
          .single()
        return { data: data as FreeRunRow | null, error }
      },
      { fallback: 'Could not update that run. Please try again.' },
    )
    if (!row) throw appError('not-found', 'That run was not found.')
    const run = rowToFreeRun(row)
    await patchFreeRunsIfCached(userId, current => current.map(item => item.id === id ? run : item))
    return run
  } catch (error) {
    if (isQueueableError(error)) return queue()
    throw error
  }
}

export async function deleteFreeRun(id: number): Promise<void> {
  const userId = await getAuthUserId()
  const queue = async () => {
    const payload: FreeRunDeletePayload = { id }
    await enqueueMutation(userId, MUTATION_TYPES.freeRunDelete, payload)
    await patchFreeRunsCache(userId, current => current.filter(item => item.id !== id))
  }
  if (id < 0 || isBrowserOffline()) {
    await queue()
    return
  }
  try {
    await runDb<null>(
      async () => {
        const { error } = await supabase.from('free_runs').delete().eq('id', id).eq('user_id', userId)
        return { data: null, error }
      },
      { fallback: 'Could not delete that run. Please try again.' },
    )
    await patchFreeRunsIfCached(userId, current => current.filter(item => item.id !== id))
  } catch (error) {
    if (isQueueableError(error)) {
      await queue()
      return
    }
    throw error
  }
}
