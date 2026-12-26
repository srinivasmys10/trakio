import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('./supabase', () => ({
  supabase: supabaseMock,
  supabaseUrl: 'https://project.supabase.co',
}))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))

import {
  FEATURE_REQUEST_MAX_LENGTH, loadFeatureRequests, submitFeatureRequest,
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
  id: 'req-1', body: 'Add a weekly mileage goal', created_by: 'user-1', created_at: '2026-12-27T10:00:00Z',
}
const rowB = {
  id: 'req-2', body: 'Let me hide old runs', created_by: 'user-2', created_at: '2026-12-26T10:00:00Z',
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
  it('loads all requests newest first and marks only mine', async () => {
    const q = query({ data: [rowA, rowB], error: null })
    supabaseMock.from.mockReturnValue(q)

    const requests = await loadFeatureRequests()
    expect(supabaseMock.from).toHaveBeenCalledWith('feature_requests')
    expect(q.order).toHaveBeenCalledWith('created_at', { ascending: false })
    expect(requests).toEqual([
      { id: 'req-1', body: rowA.body, createdAt: rowA.created_at, mine: true },
      { id: 'req-2', body: rowB.body, createdAt: rowB.created_at, mine: false },
    ])
  })

  it('serves the cached list offline without hitting the network', async () => {
    supabaseMock.from.mockReturnValue(query({ data: [rowA], error: null }))
    await loadFeatureRequests()
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)

    vi.stubGlobal('navigator', { onLine: false })
    const cached = await loadFeatureRequests()
    expect(cached).toHaveLength(1)
    expect(cached[0]?.mine).toBe(true)
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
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
    const q = query({ data: { ...rowA, body: 'Add a dark map' }, error: null })
    supabaseMock.from.mockReturnValue(q)

    const saved = await submitFeatureRequest('  Add a dark map  ')
    expect(q.insert).toHaveBeenCalledWith({ body: 'Add a dark map', created_by: 'user-1' })
    expect(saved).toEqual({
      id: 'req-1', body: 'Add a dark map', createdAt: rowA.created_at, mine: true,
    })

    vi.stubGlobal('navigator', { onLine: false })
    await expect(loadFeatureRequests()).resolves.toEqual([saved])
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
  })

  it('notifies an open Features page when a request is added', async () => {
    const added = vi.fn()
    const unsubscribe = subscribeFeatureRequestAdded(added)
    supabaseMock.from.mockReturnValue(query({ data: rowA, error: null }))

    const saved = await submitFeatureRequest('Add a dark map')
    expect(added).toHaveBeenCalledWith(saved)
    unsubscribe()
    await submitFeatureRequest('Add another')
    expect(added).toHaveBeenCalledTimes(1)
  })

  it('maps server errors to a friendly message', async () => {
    supabaseMock.from.mockReturnValue(query({
      data: null,
      error: { code: '23514', message: 'new row violates check constraint "feature_requests_body_length"' },
    }))
    await expect(submitFeatureRequest('Add a dark map'))
      .rejects.toThrow('Could not send your feature request. Please try again.')
  })
})
