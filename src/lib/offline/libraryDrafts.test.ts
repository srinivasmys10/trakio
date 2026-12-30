import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isAppError } from '../errors'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('../supabase', () => ({
  supabase: supabaseMock,
  supabaseUrl: 'https://project.supabase.co',
}))
vi.mock('../auth', () => ({ getAuthUserId: authIdMock }))

import {
  addExercise, clearExerciseCache, deleteExercise, discardLibraryDraft, getCachedExerciseLibrary,
  loadExerciseLibrary, publishLibraryDraft, restoreExercise, updateExercise,
} from '../exerciseLibrary'
import { listLibraryDraftRecords, readLibraryDraft } from './drafts'
import { listMutations } from './queue'
import { getTempId } from './tempIds'
import { resetOfflineStorageForTests } from './storage'
import type { ExerciseLibraryRow } from '../../types/rows'

type QueryResult = { data: unknown; error: unknown }

function query(result: QueryResult) {
  const q: Record<string, unknown> = {}
  for (const method of [
    'select', 'eq', 'order', 'range', 'insert', 'update', 'delete', 'upsert', 'single', 'is', 'not',
  ]) {
    q[method] = vi.fn(() => q)
  }
  q.then = (
    resolve: (value: QueryResult) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject)
  return q
}

const serverRow: ExerciseLibraryRow = {
  id: 7, name: 'Server Squat', description: 'Bend', exercise_type: 'lower_body',
  impact_areas: ['quads'], default_sets: 3, default_reps: '10',
  sort_order: 1, created_by: 'user-1', archived_at: null, created_at: '2026-01-01T00:00:00Z',
  slug: null, primary_muscles: null, secondary_muscles: null, equipment: null,
  difficulty: null, instructions: null, aliases: null, is_starter: false,
}

const newItem = {
  name: 'Draft Move', description: 'On device', exercise_type: 'lower_body' as const,
  impact_areas: ['quads'], default_sets: 4, default_reps: '8',
  sort_order: 2,
}

async function loadEmptyServerLibrary() {
  supabaseMock.from.mockReturnValueOnce(query({ data: [], error: null }))
  await loadExerciseLibrary()
  supabaseMock.from.mockClear()
}

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  clearExerciseCache()
  authIdMock.mockResolvedValue('user-1')
  vi.stubGlobal('navigator', { onLine: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('offline library drafts', () => {
  it('creates a local draft offline without calling the network or queueing a publish', async () => {
    await loadEmptyServerLibrary()
    vi.stubGlobal('navigator', { onLine: false })
    const created = await addExercise(newItem)
    expect(created.id).toBeLessThan(0)
    expect(created.is_draft).toBe(true)
    expect(created).toMatchObject({ name: 'Draft Move', created_by: 'user-1' })
    expect(supabaseMock.from).not.toHaveBeenCalled()
    expect(await listMutations('user-1')).toHaveLength(0)
    expect(getCachedExerciseLibrary()).toEqual([created])
  })

  it('preserves sanitized structured metadata on local drafts', async () => {
    await loadEmptyServerLibrary()
    vi.stubGlobal('navigator', { onLine: false })
    const created = await addExercise({
      ...newItem,
      slug: 'Back Squat',
      primary_muscles: ['Quads', 'not-a-muscle'],
      secondary_muscles: ['glutes'],
      equipment: ['Barbell'],
      difficulty: 'intermediate',
      instructions: ['Brace', 'Squat to depth'],
      aliases: ['back squat'],
    })
    expect(created).toMatchObject({
      slug: 'back-squat',
      primary_muscles: ['quads'],
      secondary_muscles: ['glutes'],
      equipment: ['barbell'],
      difficulty: 'intermediate',
      instructions: ['Brace', 'Squat to depth'],
      aliases: ['back squat'],
      is_starter: false,
    })
    const record = await readLibraryDraft('user-1', created.id)
    expect(record?.item.primary_muscles).toEqual(['quads'])
  })

  it('merges drafts into a cached server library when loading offline', async () => {
    supabaseMock.from.mockReturnValueOnce(query({ data: [serverRow], error: null }))
    await expect(loadExerciseLibrary()).resolves.toEqual([expect.objectContaining({ id: 7 })])

    vi.stubGlobal('navigator', { onLine: false })
    const draft = await addExercise(newItem)
    clearExerciseCache()
    const items = await loadExerciseLibrary()
    expect(items.map(item => item.id)).toEqual([7, draft.id])
    expect(items[1]).toMatchObject({ id: draft.id, is_draft: true, name: 'Draft Move' })
    // Only the initial online load hit the network; the offline read used cache + drafts.
    expect(supabaseMock.from).toHaveBeenCalledTimes(1)
  })

  it('refuses to publish offline and marks the draft as failed', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const draft = await addExercise(newItem)

    const error = await publishLibraryDraft(draft.id).catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect(error).toMatchObject({ code: 'offline' })
    expect((error as Error).message).toMatch(/Connect to the internet/)
    expect(supabaseMock.from).not.toHaveBeenCalled()
    const record = await readLibraryDraft('user-1', draft.id)
    expect(record).toMatchObject({ status: 'failed', error: expect.stringMatching(/Connect to the internet/) })
    expect(await listMutations('user-1')).toHaveLength(0)
  })

  it('publishes a draft online only on explicit confirmation with a deterministic mutation ID', async () => {
    await loadEmptyServerLibrary()
    vi.stubGlobal('navigator', { onLine: false })
    const draft = await addExercise(newItem)
    const record = await readLibraryDraft('user-1', draft.id)
    vi.stubGlobal('navigator', { onLine: true })

    const publishedRow: ExerciseLibraryRow = {
      ...serverRow, id: 55, name: 'Draft Move', description: 'On device',
      default_sets: 4, default_reps: '8', sort_order: 2,
    }
    const upsertQ = query({ data: publishedRow, error: null })
    supabaseMock.from.mockReturnValueOnce(upsertQ)

    const published = await publishLibraryDraft(draft.id)
    expect(published).toMatchObject({ id: 55, name: 'Draft Move' })
    expect(published.is_draft).toBeUndefined()
    expect(upsertQ.upsert).toHaveBeenCalledWith(
      {
        name: 'Draft Move',
        description: 'On device',
        exercise_type: 'lower_body',
        impact_areas: ['quads'],
        default_sets: 4,
        default_reps: '8',
        sort_order: 2,
        slug: null,
        primary_muscles: [],
        secondary_muscles: [],
        equipment: [],
        difficulty: null,
        instructions: [],
        aliases: [],
        created_by: 'user-1',
        client_mutation_id: `draft:${draft.id}:${record!.createdAt}`,
      },
      { onConflict: 'created_by,client_mutation_id' },
    )
    expect(await readLibraryDraft('user-1', draft.id)).toBeNull()
    await expect(getTempId('user-1', 'exercise', draft.id)).resolves.toBe(55)
    expect(getCachedExerciseLibrary()).toEqual([published])
    expect(await listMutations('user-1')).toHaveLength(0)
  })

  it('keeps a failed publish as a draft and reuses the same client_mutation_id on retry', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const draft = await addExercise(newItem)
    const record = await readLibraryDraft('user-1', draft.id)
    vi.stubGlobal('navigator', { onLine: true })

    const failedQ = query({ data: null, error: new TypeError('Failed to fetch') })
    supabaseMock.from.mockReturnValueOnce(failedQ)
    const error = await publishLibraryDraft(draft.id).catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect(error).toMatchObject({ code: 'offline' })
    expect((error as Error).message).toMatch(/still saved as a draft/i)
    expect(await readLibraryDraft('user-1', draft.id)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/Network error/),
    })
    expect(await listMutations('user-1')).toHaveLength(0)

    const publishedRow: ExerciseLibraryRow = {
      ...serverRow, id: 56, name: 'Draft Move', description: 'On device',
      default_sets: 4, default_reps: '8', sort_order: 2,
    }
    const retryQ = query({ data: publishedRow, error: null })
    supabaseMock.from.mockReturnValueOnce(retryQ)
    const published = await publishLibraryDraft(draft.id)
    expect(published.id).toBe(56)

    const firstUpsert = (failedQ.upsert as ReturnType<typeof vi.fn>).mock.calls[0] as [Record<string, unknown>, Record<string, unknown>]
    const secondUpsert = (retryQ.upsert as ReturnType<typeof vi.fn>).mock.calls[0] as [Record<string, unknown>, Record<string, unknown>]
    const firstMutationId = firstUpsert[0].client_mutation_id
    const secondMutationId = secondUpsert[0].client_mutation_id
    expect(secondMutationId).toBe(firstMutationId)
    expect(firstMutationId).toBe(`draft:${draft.id}:${record!.createdAt}`)
    expect(await readLibraryDraft('user-1', draft.id)).toBeNull()
  })

  it('does not treat a non-connectivity publish failure as a network error', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const draft = await addExercise(newItem)
    vi.stubGlobal('navigator', { onLine: true })
    supabaseMock.from.mockReturnValueOnce(query({
      data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    }))

    const error = await publishLibraryDraft(draft.id).catch((e: unknown) => e)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).not.toMatch(/duplicate key/)
    expect(await readLibraryDraft('user-1', draft.id)).toMatchObject({ status: 'failed' })
    expect(await getTempId('user-1', 'exercise', draft.id)).toBeNull()
  })

  it('discards a draft locally without touching the server', async () => {
    await loadEmptyServerLibrary()
    vi.stubGlobal('navigator', { onLine: false })
    const draft = await addExercise(newItem)
    await discardLibraryDraft(draft.id)
    expect(await listLibraryDraftRecords('user-1')).toEqual([])
    expect(getCachedExerciseLibrary()).toEqual([])
    expect(supabaseMock.from).not.toHaveBeenCalled()

    await expect(discardLibraryDraft(7)).rejects.toThrow(/Only local drafts/)
  })

  it('allows editing and deleting local drafts offline but refuses shared exercises offline', async () => {
    await loadEmptyServerLibrary()
    vi.stubGlobal('navigator', { onLine: false })
    const draft = await addExercise(newItem)

    const updated = await updateExercise(draft.id, { name: 'Renamed Draft', default_sets: 5 })
    expect(updated).toMatchObject({ id: draft.id, name: 'Renamed Draft', default_sets: 5, is_draft: true })
    expect(await readLibraryDraft('user-1', draft.id)).toMatchObject({
      item: { name: 'Renamed Draft', default_sets: 5 },
    })

    const sharedUpdate = await updateExercise(7, { name: 'Nope' }).catch((e: unknown) => e)
    expect(sharedUpdate).toMatchObject({ code: 'offline' })
    const sharedDelete = await deleteExercise(7).catch((e: unknown) => e)
    expect(sharedDelete).toMatchObject({ code: 'offline' })
    const sharedRestore = await restoreExercise(7).catch((e: unknown) => e)
    expect(sharedRestore).toMatchObject({ code: 'offline' })

    await deleteExercise(draft.id)
    expect(await readLibraryDraft('user-1', draft.id)).toBeNull()
    expect(getCachedExerciseLibrary()).toEqual([])
    expect(supabaseMock.from).not.toHaveBeenCalled()

    await expect(restoreExercise(draft.id)).rejects.toThrow(/could not be restored/i)
  })
})
