import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearMutations, clearOfflineQueue, enqueueMutation, getMutation, listMutations, newMutationId,
  removeMutation, retryFailedMutations, subscribeOfflineQueue, updateMutation,
} from './queue'
import {
  UnresolvedTempIdError, clearTempIds, getTempId, nextLocalId, resolveTempId, setTempId,
} from './tempIds'
import {
  clearLibraryDrafts, createLibraryDraft, deleteLibraryDraft, draftRecordToItem, listLibraryDraftRecords,
  listLibraryDrafts, markLibraryDraftFailed, readLibraryDraft, sanitizeLibraryFields,
  subscribeLibraryDrafts, updateLibraryDraft,
} from './drafts'
import { resetOfflineStorageForTests } from './storage'

beforeEach(() => {
  resetOfflineStorageForTests()
  vi.useRealTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('temp IDs', () => {
  it('allocates unique negative IDs even for concurrent calls', async () => {
    const ids = await Promise.all([nextLocalId('user-1'), nextLocalId('user-1'), nextLocalId('user-1')])
    expect(ids).toEqual([-1, -2, -3])
    await expect(nextLocalId('user-2')).resolves.toBe(-1)
  })

  it('persists server ID mappings and resolves only mapped negative IDs', async () => {
    await expect(getTempId('user-1', 'slot', 42)).resolves.toBe(42)
    await expect(getTempId('user-1', 'slot', -1)).resolves.toBeNull()
    await expect(resolveTempId('user-1', 'slot', 42)).resolves.toBe(42)

    const error = await resolveTempId('user-1', 'slot', -1).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(UnresolvedTempIdError)
    expect(error).toMatchObject({ entity: 'slot', localId: -1 })

    await setTempId('user-1', 'slot', -1, 900)
    await expect(getTempId('user-1', 'slot', -1)).resolves.toBe(900)
    await expect(resolveTempId('user-1', 'slot', -1)).resolves.toBe(900)
    // Positive IDs are never stored as temp mappings.
    await setTempId('user-1', 'slot', 42, 900)
    await expect(getTempId('user-1', 'slot', 42)).resolves.toBe(42)

    await clearTempIds('user-1')
    await expect(getTempId('user-1', 'slot', -1)).resolves.toBeNull()
  })
})

describe('offline mutation queue', () => {
  it('persists mutations in monotonic insertion order across users', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'))
    const first = await enqueueMutation('user-1', 'slot.addMany', { a: 1 })
    const second = await enqueueMutation('user-1', 'slot.complete', { b: 2 })
    const third = await enqueueMutation('user-1', 'slot.remove', { c: 3 })
    const otherUser = await enqueueMutation('user-2', 'favourite.set', { d: 4 })
    expect(second.createdAt).toBeGreaterThan(first.createdAt)
    expect(third.createdAt).toBeGreaterThan(second.createdAt)
    expect(otherUser.userId).toBe('user-2')

    const list = await listMutations('user-1')
    expect(list.map(item => item.id)).toEqual([first.id, second.id, third.id])
    expect(list.every(item => item.status === 'pending' && item.attempts === 0)).toBe(true)
    expect((await listMutations('user-2')).map(item => item.id)).toEqual([otherUser.id])
    await expect(getMutation('user-1', second.id)).resolves.toMatchObject({ payload: { b: 2 } })
  })

  it('updates, retries failed mutations, removes and clears entries', async () => {
    const first = await enqueueMutation('user-1', 'slot.addMany', { n: 1 })
    const second = await enqueueMutation('user-1', 'slot.remove', { id: 1 })
    await updateMutation({ ...first, status: 'failed', attempts: 2, lastError: 'boom' })
    await expect(retryFailedMutations('user-1')).resolves.toBe(1)
    await expect(getMutation('user-1', first.id)).resolves.toMatchObject({
      status: 'pending', attempts: 0, lastError: undefined,
    })

    await removeMutation('user-1', first.id)
    expect((await listMutations('user-1')).map(item => item.id)).toEqual([second.id])
    await clearMutations('user-1')
    expect(await listMutations('user-1')).toHaveLength(0)

    await enqueueMutation('user-1', 'slot.addMany', {})
    await clearOfflineQueue('user-1')
    expect(await listMutations('user-1')).toHaveLength(0)
  })

  it('notifies subscribers and generates unique IDs', async () => {
    const events: Array<string | undefined> = []
    const unsubscribe = subscribeOfflineQueue(event => events.push(event))
    const first = await enqueueMutation('user-1', 'slot.addMany', {})
    await updateMutation({ ...first, attempts: 1 })
    await removeMutation('user-1', first.id)
    unsubscribe()
    expect(events).toEqual(['added', 'changed', 'changed'])
    expect(newMutationId()).not.toBe(newMutationId())
  })
})

describe('library drafts', () => {
  it('normalises and persists local drafts with negative IDs', async () => {
    const draft = await createLibraryDraft('user-1', {
      name: '  Split Squat  ',
      description: 'x'.repeat(2500),
      exercise_type: 'lower_body',
      impact_areas: [' quads ', '', 'glutes'],
      default_sets: 99,
      default_reps: '',
      sort_order: 5,
    })
    expect(draft.id).toBe(-1)
    expect(draft.is_draft).toBe(true)
    expect(draft).toMatchObject({
      name: 'Split Squat',
      exercise_type: 'lower_body',
      impact_areas: ['quads', 'glutes'],
      default_sets: 20,
      default_reps: '10',
      created_by: 'user-1',
    })
    expect(draft.description).toHaveLength(2000)

    const record = await readLibraryDraft('user-1', -1)
    expect(record).toMatchObject({ localId: -1, userId: 'user-1', status: 'draft' })
    await expect(readLibraryDraft('user-2', -1)).resolves.toBeNull()
    expect(draftRecordToItem(record!)).toEqual(draft)

    const listed = await listLibraryDrafts('user-1')
    expect(listed).toEqual([draft])
  })

  it('lists drafts oldest-first, updates them, marks failures and clears them', async () => {
    const a = await createLibraryDraft('user-1', { name: 'A', exercise_type: 'other', impact_areas: [], default_sets: 3, default_reps: '10', sort_order: 0, description: '' })
    const b = await createLibraryDraft('user-1', { name: 'B', exercise_type: 'other', impact_areas: [], default_sets: 3, default_reps: '10', sort_order: 0, description: '' })
    const records = await listLibraryDraftRecords('user-1')
    expect(records.map(record => record.localId)).toEqual([a.id, b.id])

    const updated = await updateLibraryDraft('user-1', a.id, { name: 'A2', description: 'changed' })
    expect(updated).toMatchObject({ id: a.id, name: 'A2', description: 'changed' })
    await expect(readLibraryDraft('user-1', a.id)).resolves.toMatchObject({ status: 'draft' })

    await markLibraryDraftFailed('user-1', b.id, 'offline')
    await expect(readLibraryDraft('user-1', b.id)).resolves.toMatchObject({ status: 'failed', error: 'offline' })
    const reset = await updateLibraryDraft('user-1', b.id, { name: 'B2' })
    expect(reset.name).toBe('B2')
    await expect(readLibraryDraft('user-1', b.id)).resolves.toMatchObject({ status: 'draft' })

    await deleteLibraryDraft('user-1', a.id)
    await expect(readLibraryDraft('user-1', a.id)).resolves.toBeNull()
    await clearLibraryDrafts('user-1')
    await expect(listLibraryDrafts('user-1')).resolves.toEqual([])
  })

  it('notifies subscribers on draft changes and sanitises fields', async () => {
    const listener = vi.fn()
    const unsubscribe = subscribeLibraryDrafts(listener)
    const draft = await createLibraryDraft('user-1', {
      name: 'X', description: 'd', exercise_type: 'other', impact_areas: [], default_sets: 1, default_reps: '8', sort_order: 0,
    })
    await updateLibraryDraft('user-1', draft.id, { default_sets: 2 })
    await markLibraryDraftFailed('user-1', draft.id, 'bad')
    await deleteLibraryDraft('user-1', draft.id)
    unsubscribe()
    expect(listener).toHaveBeenCalledTimes(4)
    expect(sanitizeLibraryFields({ default_sets: 0, default_reps: '   ', name: '  n  ' }))
      .toEqual({ default_sets: 3, default_reps: '10', name: 'n' })
  })
})

describe('offline mutation validation', () => {
  it('ignores corrupted stored entries and keeps schema version on new mutations', async () => {
    const { getOfflineStorage } = await import('./storage')
    const good = await enqueueMutation('user-1', 'slot.remove', { id: 7 })
    expect(good.schemaVersion).toBe(1)
    await getOfflineStorage().put('mutations', 'user-1::broken', {
      id: 'broken', userId: 'user-1', type: 'slot.remove', payload: null,
      createdAt: 'not-a-number', attempts: 0, status: 'pending',
    })
    const list = await listMutations('user-1')
    expect(list.map(item => item.id)).toEqual([good.id])
  })

  it('validates persisted payload shapes before replay', async () => {
    const { validateMutationPayload } = await import('./mutationValidation')
    const { replayMutation } = await import('./replay')
    expect(validateMutationPayload('slot.remove', { id: 1 })).toBeNull()
    expect(validateMutationPayload('slot.remove', { id: '1' })).toMatch(/slot id/)
    expect(validateMutationPayload('day.complete', { weekStart: '2026-12-21', weekday: 'Funday', completed: true }))
      .toMatch(/day completion/)
    expect(validateMutationPayload('modeState.save', { modeId: 'gauge', payload: [] })).toMatch(/mode state/)
    expect(validateMutationPayload('runActivity.update', {
      activityId: 'a', title: 'Run', notes: null, rpe: null, clientUpdatedAt: '2026-12-21T00:00:00Z',
    })).toBeNull()

    const bodyId = '10000000-0000-4000-8000-000000000501'
    expect(validateMutationPayload('body.measurement.save', {
      id: bodyId, measured_on: '2026-12-31', metric: 'bodyweight', value: 72.5,
      secondary_value: null, unit: 'kg', side: null, note: null,
    })).toBeNull()
    expect(validateMutationPayload('body.measurement.save', {
      id: bodyId, measured_on: '2026-12-31', metric: 'bodyweight', value: 72.5,
      secondary_value: null, unit: 'lb', side: null, note: null,
    })).toMatch(/body measurement/)
    expect(validateMutationPayload('body.measurement.save', {
      id: bodyId, measured_on: '2026-12-31', metric: 'waist', value: 82,
      secondary_value: null, unit: 'cm', side: 'middle', note: null,
    })).toMatch(/body measurement/)
    expect(validateMutationPayload('body.measurement.save', {
      id: 'not-a-uuid', measured_on: '2026-12-31', metric: 'waist', value: 82,
      secondary_value: null, unit: 'cm', side: null, note: null,
    })).toMatch(/body measurement/)
    expect(validateMutationPayload('body.measurement.delete', { id: bodyId })).toBeNull()
    expect(validateMutationPayload('body.measurement.delete', { id: 'bad' })).toMatch(/body measurement/)

    // Expanded body metrics: canonical units, side, optional secondary and BP pair.
    expect(validateMutationPayload('body.measurement.save', {
      id: bodyId, measured_on: '2026-12-31', metric: 'upper_arm', value: 36,
      secondary_value: null, unit: 'cm', side: 'left', note: null,
    })).toBeNull()
    expect(validateMutationPayload('body.measurement.save', {
      id: bodyId, measured_on: '2026-12-31', metric: 'blood_pressure', value: 120,
      secondary_value: 80, unit: 'mmHg', side: null, note: null,
    })).toBeNull()
    for (const invalid of [
      { metric: 'blood_pressure', unit: 'mmHg', value: 120, secondary_value: null },
      { metric: 'blood_pressure', unit: 'mmHg', value: 120, secondary_value: 200 },
      { metric: 'blood_pressure', unit: 'mmHg', value: 50, secondary_value: 80 },
      { metric: 'waist', unit: 'cm', value: 82, secondary_value: 0 },
      { metric: 'waist', unit: 'cm', value: 82, secondary_value: 501 },
      { metric: 'waist', unit: 'cm', value: 82, secondary_value: null, side: 'middle' },
      { metric: 'upper_arm', unit: 'kg', value: 36, secondary_value: null },
      { metric: 'resting_pulse', unit: 'bpm', value: 10, secondary_value: null },
      { metric: 'height', unit: 'cm', value: 180, secondary_value: null },
    ]) {
      expect(validateMutationPayload('body.measurement.save', {
        id: bodyId, measured_on: '2026-12-31', side: null, note: null, ...invalid,
      })).toMatch(/body measurement/)
    }

    // Strength session payloads reuse the shared model validation.
    const strengthSession = {
      id: '10000000-0000-4000-8000-000000000601',
      name: 'Push day',
      notes: null,
      startedAt: '2026-12-31T07:00:00.000Z',
      endedAt: '2026-12-31T07:45:00.000Z',
      durationSec: 2700,
      timezone: 'UTC',
      localDate: '2026-12-31',
      isDeload: false,
      source: 'manual',
      sourceUid: null,
      clientUpdatedAt: '2026-12-31T07:46:00.000Z',
      exercises: [{
        id: '10000000-0000-4000-8000-000000000602',
        exerciseId: 7,
        exerciseName: 'Bench Press',
        position: 0,
        notes: null,
        restSec: 120,
        sets: [{
          id: '10000000-0000-4000-8000-000000000603',
          position: 0,
          reps: 8,
          weightKg: 60,
          setKind: 'working',
          rpe: 8,
          rir: null,
          durationSec: null,
          distanceM: null,
          repsLeft: null,
          repsRight: null,
          note: null,
        }],
      }],
    }
    expect(validateMutationPayload('strength.session.save', { session: strengthSession })).toBeNull()
    expect(validateMutationPayload('strength.session.save', {
      session: { ...strengthSession, exercises: [] },
    })).toBeNull()
    expect(validateMutationPayload('strength.session.save', {
      session: { ...strengthSession, id: 'bad' },
    })).toMatch(/invalid strength session/)
    expect(validateMutationPayload('strength.session.save', {
      session: {
        ...strengthSession,
        exercises: [{ ...strengthSession.exercises[0], sets: [] }],
      },
    })).toBeNull()
    expect(validateMutationPayload('strength.session.save', {
      session: {
        ...strengthSession,
        exercises: [{
          ...strengthSession.exercises[0],
          sets: [{ ...strengthSession.exercises[0].sets[0], reps: null, rpe: 11 }],
        }],
      },
    })).toMatch(/invalid strength session/)
    expect(validateMutationPayload('strength.session.delete', {
      sessionId: '10000000-0000-4000-8000-000000000601',
    })).toBeNull()
    expect(validateMutationPayload('strength.session.delete', { sessionId: 'bad' }))
      .toMatch(/invalid strength session delete/)

    await expect(replayMutation('user-1', {
      id: 'm1', userId: 'user-1', type: 'slot.remove', payload: { id: 'bad' },
      createdAt: 1, attempts: 0, status: 'pending', schemaVersion: 1,
    })).rejects.toMatchObject({ code: 'validation', message: expect.stringMatching(/Invalid saved offline change/) })

    await expect(replayMutation('user-1', {
      id: 'm2', userId: 'user-1', type: 'slot.remove', payload: { id: 1 },
      createdAt: 1, attempts: 0, status: 'pending', schemaVersion: 99,
    })).rejects.toMatchObject({ code: 'validation', message: expect.stringMatching(/Unsupported saved offline change version/) })
  })
})
