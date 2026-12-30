import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn(), rpc: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('./supabase', () => ({
  supabase: supabaseMock,
  supabaseUrl: 'https://example.supabase.co',
}))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))

import {
  deleteProgressionRule, getCachedProgressionRules, loadProgressionRules, rowToProgressionRule,
  saveProgressionRule,
} from './progressionRules'
import { resetOfflineStorageForTests } from './offline/storage'
import type { StrengthProgressionRuleRow } from '../types/rows'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'upsert', 'delete', 'single']) {
    q[method] = vi.fn(() => q)
  }
  q.then = (
    resolve: (value: QueryResult) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject)
  return q
}

const row: StrengthProgressionRuleRow = {
  id: '30000000-0000-4000-8000-000000000001',
  user_id: 'user-1',
  exercise_id: 7,
  kind: 'double',
  config: { increment_kg: 2.5, min_reps: 8, max_reps: 12, target_sets: 3, target_reps: 8, deload_percent: 10, rationale: 'Base' },
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-02T00:00:00.000Z',
}

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  authIdMock.mockResolvedValue('user-1')
  vi.stubGlobal('navigator', { onLine: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('progression rule mapping and caching', () => {
  it('maps rows safely and drops unsupported config keys/values', () => {
    expect(rowToProgressionRule(row)).toEqual({
      id: row.id,
      exerciseId: 7,
      kind: 'double',
      config: row.config,
      updatedAt: row.updated_at,
    })
    expect(rowToProgressionRule({
      ...row,
      exercise_id: '12' as unknown as number,
      kind: 'wave',
      config: {
        increment_kg: 5,
        min_reps: '8',
        target_sets: Number.NaN,
        rationale: 'Keep',
        unknown: true,
      } as never,
    })).toMatchObject({
      exerciseId: 12,
      kind: 'double',
      config: { increment_kg: 5, rationale: 'Keep' },
    })
    expect(rowToProgressionRule({ ...row, config: [] as never }).config).toEqual({})
  })

  it('loads rules through the read cache and serves cached rules when offline', async () => {
    const loadQuery = query({ data: [row], error: null })
    supabaseMock.from.mockReturnValueOnce(loadQuery)
    expect(await loadProgressionRules()).toEqual([rowToProgressionRule(row)])
    expect(supabaseMock.from).toHaveBeenCalledWith('strength_progression_rules')
    expect(loadQuery.order).toHaveBeenCalledWith('exercise_id', { ascending: true })
    expect(await getCachedProgressionRules('user-1')).toEqual([rowToProgressionRule(row)])

    vi.stubGlobal('navigator', { onLine: false })
    expect(await loadProgressionRules()).toEqual([rowToProgressionRule(row)])
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
  })
})

describe('progression rule writes', () => {
  it('validates and upserts a rule online, then updates the cache', async () => {
    const savedRow = { ...row, kind: 'linear', config: { increment_kg: 5, target_reps: 5 } }
    const upsertQuery = query({ data: savedRow, error: null })
    supabaseMock.from.mockReturnValueOnce(upsertQuery)

    const saved = await saveProgressionRule({
      exerciseId: 7,
      kind: 'linear',
      config: { increment_kg: 5, target_reps: 5, rationale: '  add 5  ', unknown: 1 } as never,
    })
    expect(saved).toEqual(rowToProgressionRule(savedRow))
    const [upserted, options] = (upsertQuery.upsert as ReturnType<typeof vi.fn>).mock.calls[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(options).toEqual({ onConflict: 'user_id,exercise_id' })
    expect(upserted).toMatchObject({
      user_id: 'user-1',
      exercise_id: 7,
      kind: 'linear',
      config: { increment_kg: 5, target_reps: 5, rationale: 'add 5' },
    })
    expect(typeof upserted.updated_at).toBe('string')
    expect(await getCachedProgressionRules('user-1')).toEqual([saved])

    // Saving again replaces the cached rule for the same exercise.
    supabaseMock.from.mockReturnValueOnce(query({ data: { ...savedRow, kind: 'amrap' }, error: null }))
    const updated = await saveProgressionRule({ exerciseId: 7, kind: 'amrap', config: {} })
    expect(updated.kind).toBe('amrap')
    expect((await getCachedProgressionRules('user-1'))?.map(rule => rule.kind)).toEqual(['amrap'])
  })

  it('rejects invalid rules and offline edits without touching the network', async () => {
    await expect(saveProgressionRule({
      exerciseId: 7, kind: 'wave' as never, config: {},
    })).rejects.toMatchObject({ code: 'validation' })
    await expect(saveProgressionRule({
      exerciseId: 0, kind: 'linear', config: {},
    })).rejects.toMatchObject({ code: 'validation' })
    await expect(saveProgressionRule({
      exerciseId: 7, kind: 'double', config: { min_reps: 12, max_reps: 8 },
    })).rejects.toMatchObject({ code: 'validation' })

    vi.stubGlobal('navigator', { onLine: false })
    await expect(saveProgressionRule({
      exerciseId: 7, kind: 'linear', config: {},
    })).rejects.toMatchObject({ code: 'network' })
    await expect(deleteProgressionRule(7)).rejects.toMatchObject({ code: 'network' })
    expect(supabaseMock.from).not.toHaveBeenCalled()
  })

  it('maps connectivity failures on online writes to network errors', async () => {
    supabaseMock.from.mockReturnValue(query({ data: null, error: new TypeError('Failed to fetch') }))
    await expect(saveProgressionRule({
      exerciseId: 7, kind: 'linear', config: {},
    })).rejects.toMatchObject({ code: 'network' })
    await expect(deleteProgressionRule(7)).rejects.toMatchObject({ code: 'network' })
  })

  it('deletes a rule online and removes it from the cache', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: [row], error: null }))
    await loadProgressionRules()
    const deleteQuery = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(deleteQuery)
    await deleteProgressionRule(7)
    expect(deleteQuery.delete).toHaveBeenCalled()
    expect(deleteQuery.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(deleteQuery.eq).toHaveBeenCalledWith('exercise_id', 7)
    expect(await getCachedProgressionRules('user-1')).toEqual([])
  })
})
