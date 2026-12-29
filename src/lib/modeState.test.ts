import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn(), rpc: vi.fn() },
}))

vi.mock('./supabase', () => ({ supabase: supabaseMock }))
vi.mock('./db', () => ({
  runDb: async (op: () => PromiseLike<{ data: unknown; error: unknown }>, options?: { fallback: string }) => {
    const { data, error } = await op()
    if (error) throw new Error(options?.fallback ?? 'error')
    return data
  },
}))

import { deleteModeState, loadModeState, saveModeState } from './modeState'
import { resetOfflineStorageForTests } from './offline/storage'

type Result = { data: unknown; error: unknown }
function query(result: Result) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'upsert', 'delete', 'maybeSingle']) q[method] = vi.fn(() => q)
  q.then = (resolve: (value: Result) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject)
  return q
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-25T09:00:00Z'))
  vi.resetAllMocks()
  resetOfflineStorageForTests()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('mode state (server-backed)', () => {
  it('loads one mode scoped to the user and mode and remembers its revision', async () => {
    const q = query({ data: { payload: { experiments: [] }, revision: 3 }, error: null })
    supabaseMock.from.mockReturnValueOnce(q)
    await expect(loadModeState('user-1', 'fieldlab')).resolves.toEqual({ experiments: [] })
    expect(supabaseMock.from).toHaveBeenCalledWith('user_mode_state')
    expect(q.select).toHaveBeenCalledWith('payload, revision')
    expect(q.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(q.eq).toHaveBeenCalledWith('mode_id', 'fieldlab')
    expect(q.maybeSingle).toHaveBeenCalled()

    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'saved', revision: 4 }, error: null })
    await saveModeState('user-1', 'fieldlab', { experiments: [] })
    expect(supabaseMock.rpc).toHaveBeenCalledWith('save_user_mode_state', {
      p_mode_id: 'fieldlab',
      p_payload: { experiments: [] },
      p_expected_revision: 3,
    })
  })

  it('returns null when nothing is saved or the payload is not an object', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: null }))
    await expect(loadModeState('user-1', 'gauge')).resolves.toBeNull()
    supabaseMock.from.mockReturnValueOnce(query({ data: { payload: [], revision: 1 }, error: null }))
    await expect(loadModeState('user-1', 'gauge')).resolves.toBeNull()
  })

  it('saves through the versioned RPC with the known revision', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'saved', revision: 1 }, error: null })
    await saveModeState('user-1', 'gauge', { v: 1, checkIns: {} })
    expect(supabaseMock.rpc).toHaveBeenCalledWith('save_user_mode_state', {
      p_mode_id: 'gauge',
      p_payload: { v: 1, checkIns: {} },
      p_expected_revision: null,
    })
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'saved', revision: 2 }, error: null })
    await saveModeState('user-1', 'gauge', { v: 2, checkIns: {} })
    expect(supabaseMock.rpc).toHaveBeenLastCalledWith('save_user_mode_state', {
      p_mode_id: 'gauge',
      p_payload: { v: 2, checkIns: {} },
      p_expected_revision: 1,
    })
  })

  it('reports a conflict with the current revision instead of overwriting', async () => {
    supabaseMock.rpc.mockResolvedValueOnce({
      data: { status: 'conflict', revision: 5, payload: { v: 9 }, updated_at: '2026-12-25T10:00:00Z' },
      error: null,
    })
    await expect(saveModeState('user-1', 'gauge', { v: 2 })).rejects.toMatchObject({
      code: 'conflict', message: expect.stringMatching(/changed on another device/),
    })
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'saved', revision: 6 }, error: null })
    await saveModeState('user-1', 'gauge', { v: 2 })
    expect(supabaseMock.rpc).toHaveBeenLastCalledWith('save_user_mode_state', {
      p_mode_id: 'gauge',
      p_payload: { v: 2 },
      p_expected_revision: 5,
    })
  })

  it('refuses payloads that are not small objects and deletes only that mode', async () => {
    await expect(saveModeState('user-1', 'fieldlab', [])).rejects.toThrow('too large')
    await expect(saveModeState('user-1', 'fieldlab', { note: 'x'.repeat(70_000) })).rejects.toThrow('too large')
    expect(supabaseMock.rpc).not.toHaveBeenCalled()

    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'deleted' }, error: null })
    await deleteModeState('user-1', 'fieldlab')
    expect(supabaseMock.rpc).toHaveBeenCalledWith('delete_user_mode_state', {
      p_mode_id: 'fieldlab',
      p_expected_revision: null,
    })
  })

  it('surfaces a safe fallback message on failure', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: { message: 'offline' } }))
    await expect(loadModeState('user-1', 'fieldlab')).rejects.toThrow('Could not load your saved mode data.')
    supabaseMock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } })
    await expect(saveModeState('user-1', 'fieldlab', {})).rejects.toThrow('Could not save your mode data.')
  })
})
