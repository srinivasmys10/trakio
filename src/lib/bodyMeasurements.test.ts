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
  deleteBodyMeasurement, loadBodyMeasurements, newBodyMeasurementId, saveBodyMeasurement,
} from './bodyMeasurements'
import { listMutations } from './offline/queue'
import { MUTATION_TYPES } from './offline/mutationTypes'
import { resetOfflineStorageForTests } from './offline/storage'
import { getCachedValue } from './offline/readCache'
import type { BodyMeasurementRow } from '../types/rows'
import type { BodyMeasurementInput } from '../types'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'range', 'upsert', 'delete', 'single']) {
    q[method] = vi.fn(() => q)
  }
  q.then = (
    resolve: (value: QueryResult) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject)
  return q
}

const baseInput: BodyMeasurementInput = {
  id: '10000000-0000-4000-8000-000000000301',
  measured_on: '2026-12-31',
  metric: 'bodyweight',
  value: 72.5,
  secondary_value: null,
  unit: 'kg',
  side: null,
  note: 'Morning',
}

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  authIdMock.mockResolvedValue('user-1')
  vi.stubGlobal('navigator', { onLine: false })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('body measurements offline cache and queue', () => {
  it('adds, edits and deletes while offline with idempotent queued mutations', async () => {
    const saved = await saveBodyMeasurement(baseInput)
    expect(saved).toMatchObject({
      id: baseInput.id,
      metric: 'bodyweight',
      value: 72.5,
      unit: 'kg',
      pending: true,
    })
    expect(supabaseMock.from).not.toHaveBeenCalled()
    expect(await loadBodyMeasurements()).toEqual([saved])

    const edited = await saveBodyMeasurement({ ...baseInput, value: 72 })
    expect(edited.pending).toBe(true)
    expect(await loadBodyMeasurements()).toHaveLength(1)
    expect((await loadBodyMeasurements())[0].value).toBe(72)

    const secondId = newBodyMeasurementId()
    await saveBodyMeasurement({
      ...baseInput,
      id: secondId,
      metric: 'waist',
      value: 82,
      unit: 'cm',
      measured_on: '2026-12-30',
      note: null,
    })
    let cached = await getCachedValue<Array<{ id: string }>>('user-1', 'body:measurements')
    expect(cached?.map(item => item.id)).toEqual([baseInput.id, secondId])

    await deleteBodyMeasurement(secondId)
    cached = await getCachedValue<Array<{ id: string }>>('user-1', 'body:measurements')
    expect(cached?.map(item => item.id)).toEqual([baseInput.id])

    const mutations = await listMutations('user-1')
    expect(mutations.map(m => m.type)).toEqual([
      MUTATION_TYPES.bodyMeasurementSave,
      MUTATION_TYPES.bodyMeasurementSave,
      MUTATION_TYPES.bodyMeasurementSave,
      MUTATION_TYPES.bodyMeasurementDelete,
    ])
    expect(mutations[0].payload).toEqual({
      id: baseInput.id,
      measured_on: '2026-12-31',
      metric: 'bodyweight',
      value: 72.5,
      secondary_value: null,
      unit: 'kg',
      side: null,
      note: 'Morning',
    })
    expect(mutations[3].payload).toEqual({ id: secondId })
  })

  it('validates inputs before queueing or writing', async () => {
    await expect(saveBodyMeasurement({ ...baseInput, unit: 'lb' } as never)).rejects.toMatchObject({ code: 'validation' })
    await expect(saveBodyMeasurement({ ...baseInput, metric: 'waist' })).rejects.toMatchObject({ code: 'validation' })
    await expect(saveBodyMeasurement({ ...baseInput, measured_on: '2026-02-30' })).rejects.toMatchObject({ code: 'validation' })
    await expect(saveBodyMeasurement({ ...baseInput, id: 'not-a-uuid' })).rejects.toMatchObject({ code: 'validation' })
    await expect(saveBodyMeasurement({ ...baseInput, value: 10 })).rejects.toMatchObject({ code: 'validation' })
    expect(supabaseMock.from).not.toHaveBeenCalled()
    expect(await listMutations('user-1')).toEqual([])
  })
})

describe('body measurements online writes', () => {
  it('upserts canonically with the client UUID and refreshes the cache', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    const row: BodyMeasurementRow = {
      id: baseInput.id,
      user_id: 'user-1',
      measured_on: '2026-12-31',
      metric: 'bodyweight',
      value: 72.5,
      secondary_value: null,
      unit: 'kg',
      side: null,
      note: 'Morning',
      client_mutation_id: baseInput.id,
      created_at: '2026-12-31T08:00:00.000Z',
    }
    const upsertQ = query({ data: row, error: null })
    supabaseMock.from.mockReturnValueOnce(upsertQ)

    const saved = await saveBodyMeasurement(baseInput)
    expect(saved).toMatchObject({ id: baseInput.id, value: 72.5, unit: 'kg' })
    expect(saved.pending).toBeUndefined()
    expect(upsertQ.upsert).toHaveBeenCalledWith({
      id: baseInput.id,
      user_id: 'user-1',
      measured_on: '2026-12-31',
      metric: 'bodyweight',
      value: 72.5,
      secondary_value: null,
      unit: 'kg',
      side: null,
      note: 'Morning',
      client_mutation_id: baseInput.id,
    }, { onConflict: 'id' })

    const cached = await getCachedValue('user-1', 'body:measurements')
    expect(cached).toEqual([saved])
  })

  it('queues a local copy when the online request loses connectivity', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    supabaseMock.from.mockReturnValue(query({ data: null, error: new TypeError('Failed to fetch') }))

    const saved = await saveBodyMeasurement(baseInput)
    expect(saved.pending).toBe(true)
    expect(await loadBodyMeasurements()).toMatchObject([{ id: baseInput.id, pending: true }])
    const mutations = await listMutations('user-1')
    expect(mutations).toHaveLength(1)
    expect(mutations[0].type).toBe(MUTATION_TYPES.bodyMeasurementSave)
  })

  it('deletes online and falls back to the queue when unreachable', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    const deleteQ = query({ data: null, error: null })
    supabaseMock.from.mockReturnValueOnce(deleteQ)
    await deleteBodyMeasurement(baseInput.id)
    expect(deleteQ.delete).toHaveBeenCalled()
    expect(deleteQ.eq).toHaveBeenCalledWith('id', baseInput.id)
    expect(deleteQ.eq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(await listMutations('user-1')).toEqual([])

    supabaseMock.from.mockReturnValue(query({ data: null, error: new TypeError('Failed to fetch') }))
    await deleteBodyMeasurement(baseInput.id)
    const mutations = await listMutations('user-1')
    expect(mutations).toHaveLength(1)
    expect(mutations[0].type).toBe(MUTATION_TYPES.bodyMeasurementDelete)
  })
})
