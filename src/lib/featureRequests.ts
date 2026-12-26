import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { appError } from './errors'
import { isBrowserOffline, patchCachedValue, readThroughCache } from './offline/readCache'
import type { FeatureRequestRow } from '../types/rows'

// ─── Feature requests (/features) ────────────────────────────────────────────
// Every signed-in user can read all requests and add their own. Requests are
// online-only: there is no offline queue, so a send either reaches the server
// or fails with a retryable message while the typed text stays in the dialog.

export const FEATURE_REQUEST_MAX_LENGTH = 2000
export const FEATURE_REQUESTS_CACHE_KEY = 'feature-requests'

export interface FeatureRequest {
  id: string
  body: string
  createdAt: string
  mine: boolean
}

const addedListeners = new Set<(request: FeatureRequest) => void>()

/** Notifies an already-open Features page when a request is sent from the user menu. */
export function subscribeFeatureRequestAdded(listener: (request: FeatureRequest) => void): () => void {
  addedListeners.add(listener)
  return () => { addedListeners.delete(listener) }
}

export type FeatureRequestValidation =
  | { ok: true; value: string }
  | { ok: false; error: string }

/** Trims and validates the single free-text request box. */
export function validateFeatureRequest(raw: string): FeatureRequestValidation {
  const value = raw.trim()
  if (!value) return { ok: false, error: 'Write a feature request first.' }
  if (value.length > FEATURE_REQUEST_MAX_LENGTH) {
    return { ok: false, error: `Keep it to ${FEATURE_REQUEST_MAX_LENGTH} characters or fewer.` }
  }
  return { ok: true, value }
}

type RequestRowShape = Pick<FeatureRequestRow, 'id' | 'body' | 'created_by' | 'created_at'>

function rowToFeatureRequest(row: RequestRowShape, userId: string): FeatureRequest {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    mine: row.created_by === userId,
  }
}

const LOAD_FALLBACK = 'Could not load feature requests. Please try again.'
const SEND_FALLBACK = 'Could not send your feature request. Please try again.'

/** All signed-in users' feature requests, newest first (cached for offline viewing). */
export async function loadFeatureRequests(): Promise<FeatureRequest[]> {
  const userId = await getAuthUserId()
  const requests = await readThroughCache<FeatureRequest[]>(userId, FEATURE_REQUESTS_CACHE_KEY, async () => {
    const rows = await runDb<RequestRowShape[]>(
      async () => {
        const { data, error } = await supabase
          .from('feature_requests')
          .select('id, body, created_by, created_at')
          .order('created_at', { ascending: false })
        return { data: (data as RequestRowShape[] | null) ?? [], error }
      },
      { fallback: LOAD_FALLBACK },
    )
    return rows.map(row => rowToFeatureRequest(row, userId))
  })
  return requests ?? []
}

/** Submits a request. Requires a connection; failures leave the caller's draft intact. */
export async function submitFeatureRequest(raw: string): Promise<FeatureRequest> {
  const checked = validateFeatureRequest(raw)
  if (!checked.ok) throw appError('validation', checked.error)
  if (isBrowserOffline()) {
    throw appError('offline', 'You’re offline. Connect to the internet to send your request.')
  }

  const userId = await getAuthUserId()
  const row = await runDb<RequestRowShape | null>(
    async () => {
      const { data, error } = await supabase
        .from('feature_requests')
        .insert({ body: checked.value, created_by: userId })
        .select('id, body, created_by, created_at')
        .single()
      return { data: (data as RequestRowShape | null) ?? null, error }
    },
    { fallback: SEND_FALLBACK, idempotent: false },
  )
  if (!row) throw appError('data', SEND_FALLBACK)

  const saved = rowToFeatureRequest(row, userId)
  await patchCachedValue<FeatureRequest[]>(userId, FEATURE_REQUESTS_CACHE_KEY, current => [
    saved,
    ...(current ?? []).filter(item => item.id !== saved.id),
  ])
  for (const listener of [...addedListeners]) listener(saved)
  return saved
}
