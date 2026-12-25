import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn() },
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
})

afterEach(() => {
  vi.useRealTimers()
})

describe('mode state (server-backed)', () => {
  it('loads one mode scoped to the user and mode', async () => {
    const q = query({ data: { payload: { experiments: [] } }, error: null })
    supabaseMock.from.mockReturnValueOnce(q)
    await expect(loadModeState('user-1', 'fieldlab')).resolves.toEqual({ experiments: [] })
    expect(supabaseMock.from).toHaveBeenCalledWith('user_mode_state')
    expect(q.select).toHaveBeenCalledWith('payload')
    expect(q.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(q.eq).toHaveBeenCalledWith('mode_id', 'fieldlab')
    expect(q.maybeSingle).toHaveBeenCalled()
  })

  it('returns null when nothing is saved or the payload is not an object', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: null }))
    await expect(loadModeState('user-1', 'gauge')).resolves.toBeNull()
    supabaseMock.from.mockReturnValueOnce(query({ data: { payload: [] }, error: null }))
    await expect(loadModeState('user-1', 'gauge')).resolves.toBeNull()
  })

  it('upserts an owner-scoped payload for the mode', async () => {
    const q = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(q)
    await saveModeState('user-1', 'gauge', { v: 1, checkIns: {} })
    expect(q.upsert).toHaveBeenCalledWith(
      {
        user_id: 'user-1',
        mode_id: 'gauge',
        payload: { v: 1, checkIns: {} },
        updated_at: '2026-12-25T09:00:00.000Z',
      },
      { onConflict: 'user_id,mode_id' },
    )
  })

  it('refuses payloads that are not small objects and deletes only that mode', async () => {
    await expect(saveModeState('user-1', 'fieldlab', [])).rejects.toThrow('too large')
    await expect(saveModeState('user-1', 'fieldlab', { note: 'x'.repeat(70_000) })).rejects.toThrow('too large')
    expect(supabaseMock.from).not.toHaveBeenCalled()

    const q = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(q)
    await deleteModeState('user-1', 'fieldlab')
    expect(q.delete).toHaveBeenCalled()
    expect(q.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(q.eq).toHaveBeenCalledWith('mode_id', 'fieldlab')
  })

  it('surfaces a safe fallback message on failure', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: { message: 'offline' } }))
    await expect(loadModeState('user-1', 'fieldlab')).rejects.toThrow('Could not load your saved mode data.')
    supabaseMock.from.mockReturnValueOnce(query({ data: null, error: { message: 'offline' } }))
    await expect(saveModeState('user-1', 'fieldlab', {})).rejects.toThrow('Could not save your mode data.')
  })
})
