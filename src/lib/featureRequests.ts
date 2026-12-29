import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { appError } from './errors'
import { isBrowserOffline, patchCachedValue, readThroughCache } from './offline/readCache'

// ─── Feature requests (/features) ────────────────────────────────────────────
// Every signed-in user can read all requests and add their own. Requests are
// online-only: there is no offline queue, so a send either reaches the server
// or fails with a retryable message while the typed text stays in the dialog.
// Server RPCs return a page and a `mine` flag without exposing creator UUIDs.

export const FEATURE_REQUEST_MAX_LENGTH = 2000
export const FEATURE_REQUESTS_PAGE_SIZE = 20
export const FEATURE_REQUESTS_CACHE_KEY = 'feature-requests'

export interface FeatureRequest {
  id: string
  body: string
  createdAt: string
  mine: boolean
}

export interface FeatureRequestPage {
  items: FeatureRequest[]
  nextCursor: string | null
}

interface Cursor {
  createdAt: string
  id: string
}

function encodeCursor(cursor: Cursor): string {
  return `${cursor.createdAt}|${cursor.id}`
}

function decodeCursor(raw: string): Cursor | null {
  const split = raw.lastIndexOf('|')
  if (split <= 0) return null
  const createdAt = raw.slice(0, split)
  const id = raw.slice(split + 1)
  if (!createdAt || !id) return null
  return { createdAt, id }
}

const addedListeners = new Set<(request: FeatureRequest) => void>()

/** Notifies an already-open Features page when a request is sent from Settings. */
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

interface RequestRowShape {
  id: string
  body: string
  created_at: string
  mine: boolean
}

function rowToFeatureRequest(row: RequestRowShape): FeatureRequest {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    mine: row.mine === true,
  }
}

const LOAD_FALLBACK = 'Could not load feature requests. Please try again.'
const SEND_FALLBACK = 'Could not send your feature request. Please try again.'

async function fetchFeatureRequestPage(cursor: string | null): Promise<FeatureRequestPage> {
  const parsed = cursor ? decodeCursor(cursor) : null
  if (cursor && !parsed) throw appError('validation', LOAD_FALLBACK)
  const rows = await runDb<RequestRowShape[]>(
    async () => {
      const { data, error } = await supabase.rpc('list_feature_requests', {
        p_before_created_at: parsed?.createdAt ?? null,
        p_before_id: parsed?.id ?? null,
        p_limit: FEATURE_REQUESTS_PAGE_SIZE,
      })
      return { data: (data as RequestRowShape[] | null) ?? [], error }
    },
    { fallback: LOAD_FALLBACK },
  )
  const page = (rows ?? []).filter(row =>
    row && typeof row.id === 'string' && typeof row.body === 'string' && typeof row.created_at === 'string')
  const items = page.map(rowToFeatureRequest)
  const last = page[page.length - 1]
  const nextCursor = page.length === FEATURE_REQUESTS_PAGE_SIZE && last
    ? encodeCursor({ createdAt: last.created_at, id: last.id })
    : null
  return { items, nextCursor }
}

/**
 * One page of signed-in users' feature requests, newest first. The first page
 * is cached for offline viewing; older pages are fetched on demand with the
 * returned cursor.
 */
export async function loadFeatureRequests(cursor: string | null = null): Promise<FeatureRequestPage> {
  const userId = await getAuthUserId()
  if (cursor) return fetchFeatureRequestPage(cursor)
  const page = await readThroughCache<FeatureRequestPage>(userId, FEATURE_REQUESTS_CACHE_KEY, () =>
    fetchFeatureRequestPage(null))
  return page ?? { items: [], nextCursor: null }
}

/** Submits a request. Requires a connection; failures leave the caller's draft intact. */
export async function submitFeatureRequest(raw: string): Promise<FeatureRequest> {
  const checked = validateFeatureRequest(raw)
  if (!checked.ok) throw appError('validation', checked.error)
  if (isBrowserOffline()) {
    throw appError('offline', 'You’re offline. Connect to the internet to send your request.')
  }

  const userId = await getAuthUserId()
  const row = await runDb<Pick<RequestRowShape, 'id' | 'body' | 'created_at'> | null>(
    async () => {
      const { data, error } = await supabase
        .from('feature_requests')
        .insert({ body: checked.value })
        .select('id, body, created_at')
        .single()
      return { data: (data as Pick<RequestRowShape, 'id' | 'body' | 'created_at'> | null) ?? null, error }
    },
    { fallback: SEND_FALLBACK, idempotent: false },
  )
  if (!row) throw appError('data', SEND_FALLBACK)

  const saved: FeatureRequest = {
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    mine: true,
  }
  await patchCachedValue<FeatureRequestPage>(userId, FEATURE_REQUESTS_CACHE_KEY, current => ({
    items: [saved, ...(current?.items ?? []).filter(item => item.id !== saved.id)],
    nextCursor: current?.nextCursor ?? null,
  }))
  for (const listener of [...addedListeners]) listener(saved)
  return saved
}
