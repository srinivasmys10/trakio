import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn(), rpc: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('./supabase', () => ({
  supabase: supabaseMock,
  supabaseUrl: 'https://project.supabase.co',
}))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))

import {
  FEATURE_REQUEST_MAX_LENGTH, FEATURE_REQUESTS_PAGE_SIZE, loadFeatureRequests, submitFeatureRequest,
  subscribeFeatureRequestAdded, validateFeatureRequest,
} from './featureRequests'
import { resetOfflineStorageForTests } from './offline/storage'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'order', 'insert', 'single', 'eq']) {
    q[method] = vi.fn(() => q)
  }
  q.then = (
    resolve: (value: QueryResult) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject)
  return q
}

const rowA = {
  id: 'req-1', body: 'Add a weekly mileage goal', created_at: '2026-12-27T10:00:00Z', mine: true,
}
const rowB = {
  id: 'req-2', body: 'Let me hide old runs', created_at: '2026-12-26T10:00:00Z', mine: false,
}

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  authIdMock.mockResolvedValue('user-1')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('validateFeatureRequest', () => {
  it('trims valid text', () => {
    expect(validateFeatureRequest('  Add splits to the share image  ')).toEqual({
      ok: true, value: 'Add splits to the share image',
    })
  })

  it('rejects blank text and text over the limit', () => {
    expect(validateFeatureRequest('   \n  ')).toEqual({
      ok: false, error: 'Write a feature request first.',
    })
    expect(validateFeatureRequest('x'.repeat(FEATURE_REQUEST_MAX_LENGTH + 1))).toEqual({
      ok: false, error: `Keep it to ${FEATURE_REQUEST_MAX_LENGTH} characters or fewer.`,
    })
  })
})

describe('loadFeatureRequests', () => {
  it('loads the first page newest first through the RPC and marks only mine', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [rowA, rowB], error: null })

    const page = await loadFeatureRequests()
    expect(supabaseMock.rpc).toHaveBeenCalledWith('list_feature_requests', {
      p_before_created_at: null,
      p_before_id: null,
      p_limit: FEATURE_REQUESTS_PAGE_SIZE,
    })
    expect(page).toEqual({
      nextCursor: null,
      items: [
        { id: 'req-1', body: rowA.body, createdAt: rowA.created_at, mine: true },
        { id: 'req-2', body: rowB.body, createdAt: rowB.created_at, mine: false },
      ],
    })
  })

  it('returns a cursor for a full page and sends it back for older pages', async () => {
    const rows = Array.from({ length: FEATURE_REQUESTS_PAGE_SIZE }, (_, i) => ({
      id: `req-${String(i).padStart(2, '0')}`,
      body: `Request ${i}`,
      created_at: new Date(Date.UTC(2026, 11, 27, 10, 0, i)).toISOString(),
      mine: false,
    }))
    supabaseMock.rpc.mockResolvedValueOnce({ data: rows, error: null })
    const first = await loadFeatureRequests()
    expect(first.nextCursor).toBe(`${rows[rows.length - 1].created_at}|${rows[rows.length - 1].id}`)

    supabaseMock.rpc.mockResolvedValueOnce({ data: [rowB], error: null })
    const second = await loadFeatureRequests(first.nextCursor)
    expect(supabaseMock.rpc).toHaveBeenLastCalledWith('list_feature_requests', {
      p_before_created_at: rows[rows.length - 1].created_at,
      p_before_id: rows[rows.length - 1].id,
      p_limit: FEATURE_REQUESTS_PAGE_SIZE,
    })
    expect(second.items).toHaveLength(1)
    expect(second.nextCursor).toBeNull()
  })

  it('serves the cached first page offline without hitting the network', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [rowA], error: null })
    await loadFeatureRequests()
    expect(supabaseMock.rpc).toHaveBeenCalledTimes(1)

    vi.stubGlobal('navigator', { onLine: false })
    const page = await loadFeatureRequests()
    expect(page.items).toHaveLength(1)
    expect(page.items[0]?.mine).toBe(true)
    expect(supabaseMock.rpc).toHaveBeenCalledTimes(1)
  })
})

describe('submitFeatureRequest', () => {
  it('rejects invalid text before touching the network', async () => {
    await expect(submitFeatureRequest('   ')).rejects.toThrow('Write a feature request first.')
    expect(authIdMock).not.toHaveBeenCalled()
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('refuses to queue offline and keeps a safe message', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    await expect(submitFeatureRequest('Add a dark map')).rejects.toThrow('Connect to the internet')
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('inserts the trimmed request for the signed-in user and caches it', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: [rowA], error: null })
    await loadFeatureRequests()
    const q = query({ data: { id: rowA.id, body: 'Add a dark map', created_at: rowA.created_at }, error: null })
    supabaseMock.from.mockReturnValue(q)

    const saved = await submitFeatureRequest('  Add a dark map  ')
    expect(q.insert).toHaveBeenCalledWith({ body: 'Add a dark map' })
    expect(q.select).toHaveBeenCalledWith('id, body, created_at')
    expect(saved).toEqual({
      id: 'req-1', body: 'Add a dark map', createdAt: rowA.created_at, mine: true,
    })

    vi.stubGlobal('navigator', { onLine: false })
    await expect(loadFeatureRequests()).resolves.toEqual({ items: [saved], nextCursor: null })
    expect(supabaseMock.rpc).toHaveBeenCalledTimes(1)
  })

  it('notifies an open Features page when a request is added', async () => {
    const added = vi.fn()
    const unsubscribe = subscribeFeatureRequestAdded(added)
    supabaseMock.from.mockReturnValue(query({ data: { id: rowA.id, body: 'Add a dark map', created_at: rowA.created_at }, error: null }))

    const saved = await submitFeatureRequest('Add a dark map')
    expect(added).toHaveBeenCalledWith(saved)
    unsubscribe()
    await submitFeatureRequest('Add another')
    expect(added).toHaveBeenCalledTimes(1)
  })

  it('maps server errors and rate limits to friendly messages', async () => {
    supabaseMock.from.mockReturnValue(query({
      data: null,
      error: { code: '23514', message: 'new row violates check constraint "feature_requests_body_length"' },
    }))
    await expect(submitFeatureRequest('Add a dark map'))
      .rejects.toThrow('Could not send your feature request. Please try again.')

    supabaseMock.from.mockReturnValue(query({
      data: null,
      error: { code: '42901', message: 'You can send up to 5 feature requests per hour.' },
    }))
    await expect(submitFeatureRequest('Add a dark map'))
      .rejects.toThrow('Too many requests. Please wait a moment and try again.')
  })
})
