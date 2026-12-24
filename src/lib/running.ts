import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { appError } from './errors'
import { isValidISODate, localISO } from './dates'
import { getRunningPlan, progressKeyFor, validateStart } from '../data/runningPlans'
import type { FreeRunRow, RunningEnrollmentRow } from '../types/rows'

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
  date: string
  distanceM: number | null
  durationS: number | null
  notes: string | null
}

export interface FreeRunInput {
  date: string
  distanceM: number | null
  durationS: number | null
  notes: string | null
  /** Pass the original ref when restoring a deleted run. */
  ref?: string
}

function rowToEnrollment(row: Pick<RunningEnrollmentRow, 'id' | 'plan_id' | 'start_date' | 'progress_key'>): Enrollment {
  return { id: row.id, planId: row.plan_id, startDate: row.start_date, progressKey: row.progress_key }
}

function rowToFreeRun(row: Pick<FreeRunRow, 'id' | 'ref' | 'run_date' | 'distance_m' | 'duration_s' | 'notes'>): FreeRun {
  return { id: row.id, ref: row.ref, date: row.run_date, distanceM: row.distance_m, durationS: row.duration_s, notes: row.notes }
}

const ENROLLMENT_COLUMNS = 'id, plan_id, start_date, progress_key'
const FREE_RUN_COLUMNS = 'id, ref, run_date, distance_m, duration_s, notes'

/** The active enrolment, or null. Enrolments for plans no longer in the catalogue are ignored. */
export async function loadActiveEnrollment(): Promise<Enrollment | null> {
  const userId = await getAuthUserId()
  const row = await runDb<RunningEnrollmentRow | null>(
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
  if (!row || !getRunningPlan(row.plan_id)) return null
  return rowToEnrollment(row)
}

/** Archives the active enrolment (if any) and starts `planId` on `startDate` (a Monday). */
export async function startEnrollment(planId: string, startDate: string): Promise<Enrollment> {
  const template = getRunningPlan(planId)
  if (!template) throw appError('validation', 'That plan is not available.')
  if (!isValidISODate(startDate)) throw appError('validation', 'Choose a valid start date.')
  const invalid = validateStart(template, startDate, localISO(new Date()))
  if (invalid) throw appError('validation', invalid)
  const userId = await getAuthUserId()
  await stopEnrollment()
  const progressKey = progressKeyFor(planId, startDate)
  const row = await runDb<RunningEnrollmentRow>(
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
  if (!row) throw appError('data', 'Could not start that plan. Please try again.')
  return rowToEnrollment(row)
}

/** Archives the active enrolment. Progress is kept under its key. */
export async function stopEnrollment(): Promise<void> {
  const userId = await getAuthUserId()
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
}

export async function loadFreeRuns(limit = 500): Promise<FreeRun[]> {
  const userId = await getAuthUserId()
  const rows = await runDb<FreeRunRow[]>(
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
  return (rows ?? []).map(rowToFreeRun)
}

function checkRun(input: FreeRunInput): void {
  if (!isValidISODate(input.date)) throw appError('validation', 'Choose a valid date.')
  if (input.distanceM === null && input.durationS === null) {
    throw appError('validation', 'Add a distance or a duration.')
  }
}

export async function addFreeRun(input: FreeRunInput): Promise<FreeRun> {
  checkRun(input)
  const userId = await getAuthUserId()
  const row = await runDb<FreeRunRow>(
    async () => {
      const { data, error } = await supabase
        .from('free_runs')
        .insert({
          user_id: userId,
          ...(input.ref ? { ref: input.ref } : {}),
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
  return rowToFreeRun(row)
}

export async function updateFreeRun(id: number, input: FreeRunInput): Promise<FreeRun> {
  checkRun(input)
  const userId = await getAuthUserId()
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
  return rowToFreeRun(row)
}

export async function deleteFreeRun(id: number): Promise<void> {
  const userId = await getAuthUserId()
  await runDb<null>(
    async () => {
      const { error } = await supabase.from('free_runs').delete().eq('id', id).eq('user_id', userId)
      return { data: null, error }
    },
    { fallback: 'Could not delete that run. Please try again.' },
  )
}
