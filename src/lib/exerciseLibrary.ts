import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { rowToExercise } from './mappers'
import { appError, isQueueableError, toErrorMessage } from './errors'
import { runDb } from './db'
import { newMutationId } from './offline/queue'
import { isBrowserOffline, readThroughCache } from './offline/readCache'
import {
  createLibraryDraft, deleteLibraryDraft, listLibraryDrafts, markLibraryDraftFailed,
  readLibraryDraft, sanitizeLibraryFields, updateLibraryDraft,
} from './offline/drafts'
import { setTempId } from './offline/tempIds'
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

/** Update the already-loaded list in place (drafts and local edits). */
function patchLibraryCache(update: (items: ExerciseLibraryItem[]) => ExerciseLibraryItem[]): void {
  if (!_cache) return
  const next = update(_cache)
  if (next === _cache) return
  _cache = next
  notifyExerciseLibrary()
}

/** Synchronous read of the already-loaded library (null when not loaded). */
export function getCachedExerciseLibrary(): ExerciseLibraryItem[] | null { return _cache }

// ─── Read (paginated) ─────────────────────────────────────────────────────────

export const LIBRARY_PAGE_SIZE = 200
/** Hard cap so a misbehaving server that ignores range() cannot loop forever. */
export const MAX_LIBRARY_PAGES = 50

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

async function loadAllExercisePages(): Promise<ExerciseLibraryItem[]> {
  const items: ExerciseLibraryItem[] = []
  for (let page = 0; page < MAX_LIBRARY_PAGES; page += 1) {
    const pageOffset = page * LIBRARY_PAGE_SIZE
    const rows = await loadExercisePage(LIBRARY_PAGE_SIZE, pageOffset)
    items.push(...rows)
    if (rows.length < LIBRARY_PAGE_SIZE) return items
  }
  return items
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
  const request: Promise<ExerciseLibraryItem[]> = (async () => {
    const userId = await getAuthUserId()
    const server = await readThroughCache<ExerciseLibraryItem[]>(userId, 'library', loadAllExercisePages)
    const drafts = await listLibraryDrafts(userId)
    const merged = [
      ...(server ?? []).filter(item => !item.is_draft && item.id >= 0),
      ...drafts,
    ]
    if (_generation === generation) _cache = merged
    return merged
  })()
  _inflight = request
  void request.then(
    () => { if (_inflight === request) _inflight = null },
    () => { if (_inflight === request) _inflight = null },
  )

  return request
}

// ─── Column allowlist ────────────────────────────────────────────────────────

function toWritableFields(item: Partial<NewExerciseLibraryItem>): Record<string, unknown> {
  return sanitizeLibraryFields(item)
}

// ─── Create ───────────────────────────────────────────────────────────────────

async function createDraftForOffline(userId: string, item: NewExerciseLibraryItem): Promise<ExerciseLibraryItem> {
  const draft = await createLibraryDraft(userId, item)
  patchLibraryCache(items => [...items.filter(existing => existing.id !== draft.id), draft])
  return draft
}

export async function addExercise(item: NewExerciseLibraryItem): Promise<ExerciseLibraryItem> {
  const userId = await getAuthUserId()
  if (isBrowserOffline()) return createDraftForOffline(userId, item)

  try {
    const mutationId = newMutationId()
    const data = await runDb<ExerciseLibraryRow>(
      async () => {
        const { data, error } = await supabase
          .from('exercise_library')
          .insert({ ...toWritableFields(item), created_by: userId, client_mutation_id: mutationId })
          .select('*')
          .single()
        return { data: data as ExerciseLibraryRow | null, error }
      },
      { fallback: 'Could not save the exercise. Please try again.', idempotent: false },
    )
    if (!data) throw appError('data', 'Could not save the exercise. Please try again.')
    clearExerciseCache()
    return rowToExercise(data)
  } catch (error) {
    // New shared exercises are never published silently later: a connectivity
    // failure keeps the exercise as an explicit on-device draft.
    if (!isQueueableError(error)) throw error
    return createDraftForOffline(userId, item)
  }
}

// ─── Update ───────────────────────────────────────────────────────────────────

export async function updateExercise(
  id: number,
  fields: Partial<NewExerciseLibraryItem>,
): Promise<ExerciseLibraryItem> {
  const userId = await getAuthUserId()
  if (id < 0) {
    const updated = await updateLibraryDraft(userId, id, fields)
    patchLibraryCache(items => items.map(ex => ex.id === id ? updated : ex))
    return updated
  }
  if (isBrowserOffline()) {
    throw appError('offline', 'Editing shared library exercises needs a connection.')
  }
  try {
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
  } catch (error) {
    if (isQueueableError(error)) {
      throw appError('offline', 'Editing shared library exercises needs a connection.')
    }
    throw error
  }
}

// ─── Delete (archive) ─────────────────────────────────────────────────────────
// Deleting hides the exercise from the library without removing it from plans
// that already reference it.

export async function deleteExercise(id: number): Promise<void> {
  const userId = await getAuthUserId()
  if (id < 0) {
    await deleteLibraryDraft(userId, id)
    patchLibraryCache(items => items.filter(ex => ex.id !== id))
    return
  }
  if (isBrowserOffline()) {
    throw appError('offline', 'Deleting shared library exercises needs a connection.')
  }
  try {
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
  } catch (error) {
    if (isQueueableError(error)) {
      throw appError('offline', 'Deleting shared library exercises needs a connection.')
    }
    throw error
  }
}

/** Undo for deleteExercise: puts an exercise you created back in the library. */
export async function restoreExercise(id: number): Promise<void> {
  const userId = await getAuthUserId()
  if (id < 0) {
    throw appError('not-found', 'That exercise could not be restored.')
  }
  if (isBrowserOffline()) {
    throw appError('offline', 'Restoring shared library exercises needs a connection.')
  }
  try {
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
  } catch (error) {
    if (isQueueableError(error)) {
      throw appError('offline', 'Restoring shared library exercises needs a connection.')
    }
    throw error
  }
}

// ─── Explicit draft publishing ────────────────────────────────────────────────
// Local drafts stay on this device until the user confirms publishing while
// online. Publishing carries a deterministic client_mutation_id derived from
// the draft so a retry after an ambiguous response cannot duplicate the row.

export async function publishLibraryDraft(localId: number): Promise<ExerciseLibraryItem> {
  const userId = await getAuthUserId()
  const draft = await readLibraryDraft(userId, localId)
  if (!draft) throw appError('not-found', 'That draft could not be found.')
  if (isBrowserOffline()) {
    const message = 'Connect to the internet to publish this exercise.'
    await markLibraryDraftFailed(userId, localId, message)
    throw appError('offline', message)
  }
  const clientMutationId = `draft:${draft.localId}:${draft.createdAt}`
  try {
    const data = await runDb<ExerciseLibraryRow>(
      async () => {
        const { data, error } = await supabase
          .from('exercise_library')
          .upsert(
            {
              ...sanitizeLibraryFields(draft.item),
              created_by: userId,
              client_mutation_id: clientMutationId,
            },
            { onConflict: 'created_by,client_mutation_id' },
          )
          .select('*')
          .single()
        return { data: data as ExerciseLibraryRow | null, error }
      },
      { fallback: 'Could not publish the exercise. Please try again.', idempotent: false },
    )
    if (!data) throw appError('data', 'Could not publish the exercise. Please try again.')
    const published = rowToExercise(data)
    await setTempId(userId, 'exercise', localId, published.id)
    await deleteLibraryDraft(userId, localId)
    patchLibraryCache(items => {
      const withoutDraft = items.filter(ex => ex.id !== localId && ex.id !== published.id)
      return [...withoutDraft, published]
    })
    return published
  } catch (error) {
    const message = toErrorMessage(error, 'Could not publish the exercise. Please try again.')
    await markLibraryDraftFailed(userId, localId, message)
    if (isQueueableError(error)) {
      throw appError('offline', 'Could not reach the server to publish this exercise. It is still saved as a draft on this device.')
    }
    throw error
  }
}

/** Discards an unpublished local draft (no shared-library change is made). */
export async function discardLibraryDraft(localId: number): Promise<void> {
  const userId = await getAuthUserId()
  if (localId >= 0) throw appError('validation', 'Only local drafts can be discarded.')
  await deleteLibraryDraft(userId, localId)
  patchLibraryCache(items => items.filter(ex => ex.id !== localId))
}
