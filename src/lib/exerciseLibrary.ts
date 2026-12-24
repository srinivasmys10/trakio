import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { rowToExercise } from './mappers'
import { appError } from './errors'
import { runDb } from './db'
import type { ExerciseLibraryItem, NewExerciseLibraryItem } from '../types'
import type { ExerciseLibraryRow } from '../types/rows'

// ─── Cache ────────────────────────────────────────────────────────────────────

let _cache: ExerciseLibraryItem[] | null = null
let _inflight: Promise<ExerciseLibraryItem[]> | null = null
let _generation = 0

export function clearExerciseCache(): void {
  // Bump so an older in-flight load cannot repopulate the cleared cache or
  // clobber the request started after this clear.
  _generation += 1
  _cache = null
  _inflight = null
}

// ─── Change notifications ─────────────────────────────────────────────────────
// Several screens (the planner, each mode's library and exercise sheet) keep
// their own copy of the list; deleting or restoring tells all of them to reload.

const listeners = new Set<() => void>()

export function subscribeExerciseLibrary(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function notifyExerciseLibrary(): void {
  for (const listener of listeners) listener()
}

/** Synchronous read of the already-loaded library (null when not loaded). */
export function getCachedExerciseLibrary(): ExerciseLibraryItem[] | null { return _cache }

// ─── Read (paginated) ─────────────────────────────────────────────────────────

export const LIBRARY_PAGE_SIZE = 200

async function loadExercisePage(limit: number, offset: number): Promise<ExerciseLibraryItem[]> {
  const rows = await runDb<ExerciseLibraryRow[]>(
    async () => {
      const { data, error } = await supabase
        .from('exercise_library')
        .select('*')
        .is('archived_at', null)
        .order('exercise_type')
        .order('sort_order')
        .range(offset, offset + limit - 1)
      return { data: (data as ExerciseLibraryRow[] | null) ?? [], error }
    },
    { fallback: 'Could not load the exercise library. Please try again.' },
  )
  return (rows ?? []).map(rowToExercise)
}

/**
 * Loads the library. Called without a limit it loads every active page and
 * caches the complete list. Passing a limit (or a non-zero offset) reads just
 * that single page for callers that paginate themselves.
 */
export async function loadExerciseLibrary(limit?: number, offset = 0): Promise<ExerciseLibraryItem[]> {
  if (limit !== undefined || offset !== 0) {
    return loadExercisePage(limit ?? LIBRARY_PAGE_SIZE, offset)
  }
  if (_cache) return _cache
  if (_inflight) return _inflight

  const generation = _generation
  const loadAll = async (): Promise<ExerciseLibraryItem[]> => {
    const items: ExerciseLibraryItem[] = []
    for (let pageOffset = 0; ; pageOffset += LIBRARY_PAGE_SIZE) {
      const page = await loadExercisePage(LIBRARY_PAGE_SIZE, pageOffset)
      items.push(...page)
      if (page.length < LIBRARY_PAGE_SIZE || _generation !== generation) return items
    }
  }
  const request: Promise<ExerciseLibraryItem[]> = loadAll().then((items) => {
    if (_generation === generation) _cache = items
    if (_inflight === request) _inflight = null
    return items
  }).catch((e) => {
    if (_inflight === request) _inflight = null
    throw e
  })
  _inflight = request

  return request
}

// ─── Column allowlist ────────────────────────────────────────────────────────

function toWritableFields(item: Partial<NewExerciseLibraryItem>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (item.name !== undefined) out.name = String(item.name).trim().slice(0, 120)
  if (item.description !== undefined) out.description = String(item.description).slice(0, 2000)
  if (item.exercise_type !== undefined) out.exercise_type = item.exercise_type
  if (item.impact_areas !== undefined) {
    out.impact_areas = item.impact_areas.map(a => String(a).trim()).filter(Boolean).slice(0, 20)
  }
  if (item.default_sets !== undefined) out.default_sets = Math.min(20, Math.max(1, Number(item.default_sets) || 3))
  if (item.default_reps !== undefined) out.default_reps = String(item.default_reps).trim().slice(0, 50) || '10'
  if (item.sort_order !== undefined) out.sort_order = item.sort_order
  return out
}

// ─── Create ───────────────────────────────────────────────────────────────────

export async function addExercise(item: NewExerciseLibraryItem): Promise<ExerciseLibraryItem> {
  const userId = await getAuthUserId()
  const data = await runDb<ExerciseLibraryRow>(
    async () => {
      const { data, error } = await supabase
        .from('exercise_library')
        .insert({ ...toWritableFields(item), created_by: userId })
        .select('*')
        .single()
      return { data: data as ExerciseLibraryRow | null, error }
    },
    { fallback: 'Could not save the exercise. Please try again.', idempotent: false },
  )
  if (!data) throw appError('data', 'Could not save the exercise. Please try again.')
  clearExerciseCache()
  return rowToExercise(data)
}

// ─── Update ───────────────────────────────────────────────────────────────────

export async function updateExercise(
  id: number,
  fields: Partial<NewExerciseLibraryItem>,
): Promise<ExerciseLibraryItem> {
  const userId = await getAuthUserId()
  const data = await runDb<ExerciseLibraryRow>(
    async () => {
      const { data, error } = await supabase
        .from('exercise_library')
        .update(toWritableFields(fields))
        .eq('id', id)
        .eq('created_by', userId)
        .select('*')
        .single()
      return { data: data as ExerciseLibraryRow | null, error }
    },
    { fallback: 'Could not update the exercise. You can only edit exercises you created.' },
  )
  if (!data) throw appError('data', 'Could not update the exercise. You can only edit exercises you created.')
  clearExerciseCache()
  return rowToExercise(data)
}

// ─── Delete (archive) ─────────────────────────────────────────────────────────
// Deleting hides the exercise from the library without removing it from plans
// that already reference it.

export async function deleteExercise(id: number): Promise<void> {
  const userId = await getAuthUserId()
  const data = await runDb<Array<{ id: number }>>(
    async () => {
      const { data, error } = await supabase
        .from('exercise_library')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', id)
        .eq('created_by', userId)
        .is('archived_at', null)
        .select('id')
      return { data: (data as Array<{ id: number }> | null) ?? [], error }
    },
    { fallback: 'Could not delete the exercise. You can only delete exercises you created.' },
  )
  if ((data?.length ?? 0) === 0) {
    throw appError('forbidden', 'You can only delete exercises you created.')
  }
  clearExerciseCache()
  notifyExerciseLibrary()
}

/** Undo for deleteExercise: puts an exercise you created back in the library. */
export async function restoreExercise(id: number): Promise<void> {
  const userId = await getAuthUserId()
  const data = await runDb<Array<{ id: number }>>(
    async () => {
      const { data, error } = await supabase
        .from('exercise_library')
        .update({ archived_at: null })
        .eq('id', id)
        .eq('created_by', userId)
        .not('archived_at', 'is', null)
        .select('id')
      return { data: (data as Array<{ id: number }> | null) ?? [], error }
    },
    { fallback: 'Could not restore the exercise. Please try again.' },
  )
  if ((data?.length ?? 0) === 0) {
    throw appError('not-found', 'That exercise could not be restored.')
  }
  clearExerciseCache()
  notifyExerciseLibrary()
}
