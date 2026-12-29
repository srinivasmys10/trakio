import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { supabaseMock, authIdMock } = vi.hoisted(() => ({
  supabaseMock: { from: vi.fn(), rpc: vi.fn() },
  authIdMock: vi.fn(),
}))

vi.mock('./supabase', () => ({ supabase: supabaseMock, supabaseUrl: 'https://example.supabase.co' }))
vi.mock('./auth', () => ({ getAuthUserId: authIdMock }))

import {
  RUN_ACTIVITY_INDEX_KEY, deleteRunActivity, getRunActivitySyncState, loadPendingRichFreeRuns, loadRunActivity,
  loadRunActivityIndex, loadRunActivityStream, loadRunActivityView, restoreRunActivity, richRunIds, saveRunActivity,
  updateRunActivityDetails,
} from './runActivities'
import type { RunActivitySummary } from './runActivities'
import { loadFreeRuns } from './running'
import type { FreeRun } from './running'
import { buildRunActivity, toActivityRow, toSplitRows } from './running/activityRecord'
import type { RunActivity } from './running/activityRecord'
import { buildActivityStream, encodeActivityStream } from './running/streamCodec'
import type { ActivityStreamV1 } from './running/streamCodec'
import { processTrack } from './running/trackProcessing'
import { syntheticRun } from './running/__fixtures__/syntheticTraces'
import { MUTATION_TYPES } from './offline/mutationTypes'
import { enqueueMutation, listMutations } from './offline/queue'
import type { OfflineMutation } from './offline/queue'
import { getCachedValue, setCachedValue } from './offline/readCache'
import { replayMutation } from './offline/replay'
import {
  evictRunStreams, getLocalRunActivity, getLocalRunStream, isLocalRunDeleted, putLocalRunActivity, putLocalRunStream,
} from './offline/runActivityStore'
import { getOfflineStorage, resetOfflineStorageForTests } from './offline/storage'
import { syncNow, stopOfflineSyncForTests } from './offline/sync'
import { getTempId } from './offline/tempIds'

const USER = 'user-1'
const ID_1 = '0f8fad5b-d9cb-469f-a165-70867728950e'
const ID_2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const START = Date.UTC(2026, 11, 26, 19, 30, 0)

function sample(id = ID_1, seed = 3): { activity: RunActivity; stream: ActivityStreamV1 } {
  const { trace } = syntheticRun({ seed, distanceKm: 2.2 })
  const processed = processTrack(trace)
  return {
    activity: buildRunActivity({
      id, startedAtMs: START, timezone: 'Australia/Sydney', processed, source: 'phone', recordingPlatform: 'web',
      nowMs: START + 2_000_000,
    }),
    stream: buildActivityStream(trace, processed, { source: 'phone', platform: 'web', provider: 'browser' }),
  }
}

// ─── Supabase query-builder mock ─────────────────────────────────────────────
interface Call { table: string; ops: Array<{ method: string; args: unknown[] }> }
let calls: Call[] = []
const responses: Array<{ table: string; data: unknown; error?: unknown }> = []

function mockFrom() {
  supabaseMock.from.mockImplementation((table: string) => {
    const call: Call = { table, ops: [] }
    calls.push(call)
    const proxy: unknown = new Proxy({}, {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined
        if (prop === 'then') {
          return (resolve: (v: unknown) => unknown, reject: (r: unknown) => unknown) => {
            const index = responses.findIndex(r => r.table === table)
            const response = index >= 0 ? responses.splice(index, 1)[0] : { data: null, error: null }
            return Promise.resolve({ data: response.data, error: response.error ?? null }).then(resolve, reject)
          }
        }
        return (...args: unknown[]) => {
          call.ops.push({ method: prop, args })
          return proxy
        }
      },
    })
    return proxy
  })
}

function online(value: boolean) {
  vi.stubGlobal('navigator', { onLine: value })
}

async function queued(): Promise<OfflineMutation[]> {
  return listMutations(USER)
}

async function cachedRuns(): Promise<FreeRun[]> {
  return (await getCachedValue<FreeRun[]>(USER, 'running:freeRuns')) ?? []
}

beforeEach(() => {
  vi.resetAllMocks()
  resetOfflineStorageForTests()
  stopOfflineSyncForTests()
  authIdMock.mockResolvedValue(USER)
  calls = []
  responses.length = 0
  mockFrom()
  online(false)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('saveRunActivity (offline first)', () => {
  it('stores the run and stream locally, shows it in the run list and queues one upload', async () => {
    const { activity, stream } = sample()
    const saved = await saveRunActivity({ activity: { ...activity, title: '  Park  loop ' }, stream })
    expect(saved.title).toBe('Park loop')

    const local = await getLocalRunActivity(USER, ID_1)
    expect(local).toMatchObject({ syncState: 'pending', activity: { id: ID_1, title: 'Park loop', localDate: '2026-12-27' } })
    const localStream = await getLocalRunStream(USER, ID_1)
    expect(localStream).toMatchObject({ activityId: ID_1, encoding: 'gzip-base64-json-v1', synced: false })

    const runs = await cachedRuns()
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ ref: ID_1, date: '2026-12-27', distanceM: activity.distanceM, durationS: activity.movingS })
    expect(runs[0].id).toBeLessThan(0)
    // The existing run list reads the same cache offline.
    expect((await loadFreeRuns()).map(r => r.ref)).toEqual([ID_1])

    const mutations = await queued()
    expect(mutations.map(m => m.type)).toEqual([MUTATION_TYPES.runActivitySave])
    expect(mutations[0].payload).toEqual({ activityId: ID_1, freeRunLocalId: runs[0].id, restore: false })
    expect(await getRunActivitySyncState(ID_1)).toBe('pending')
    expect(supabaseMock.from).not.toHaveBeenCalled()
    expect(supabaseMock.rpc).not.toHaveBeenCalled()

    // Saving the same run again (double tap, retry) is a no-op.
    await saveRunActivity({ activity, stream })
    expect(await queued()).toHaveLength(1)
    expect(await cachedRuns()).toHaveLength(1)
  })

  it('refuses runs the database would reject and stores nothing', async () => {
    const { activity } = sample()
    await expect(saveRunActivity({ activity: { ...activity, elapsedS: 0, movingS: 0 }, stream: null })).rejects.toMatchObject({ code: 'validation' })
    await expect(saveRunActivity({ activity: { ...activity, notes: 'x'.repeat(600) }, stream: null })).rejects.toMatchObject({ code: 'validation' })
    expect(await getLocalRunActivity(USER, ID_1)).toBeNull()
    expect(await queued()).toEqual([])
  })

  it('saves a run without a stream', async () => {
    const { activity } = sample()
    await saveRunActivity({ activity: { ...activity, hasRoute: false }, stream: null })
    expect(await getLocalRunStream(USER, ID_1)).toBeNull()
    expect(await loadRunActivityStream(ID_1)).toEqual({ status: 'none' })
  })
})

describe('replaying a queued save', () => {
  it('calls the atomic RPC with the local activity, splits and stream, then maps the free run id', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    const [mutation] = await queued()
    supabaseMock.rpc.mockResolvedValue({ data: { status: 'saved', free_run_id: 42 }, error: null })

    await replayMutation(USER, mutation)

    expect(supabaseMock.rpc).toHaveBeenCalledTimes(1)
    const [fn, args] = supabaseMock.rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(fn).toBe('save_run_activity')
    expect(args.p_activity).toEqual(toActivityRow(activity))
    expect(args.p_splits).toEqual(toSplitRows(activity.splits))
    const encoded = await getLocalRunStream(USER, ID_1)
    expect(args.p_stream).toEqual({
      encoding: encoded?.encoding, data: encoded?.data, sample_count: encoded?.sampleCount, byte_size: encoded?.byteSize, sha256: encoded?.sha256,
    })
    expect(args.p_restore).toBe(false)

    const localId = (await cachedRuns())[0].id
    expect(await getTempId(USER, 'run', localId)).toBe(42)
    expect((await getLocalRunActivity(USER, ID_1))?.syncState).toBe('synced')
    expect((await getLocalRunStream(USER, ID_1))?.synced).toBe(true)
  })

  it('drops the local copy when the server says the run was deleted elsewhere', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    const [mutation] = await queued()
    supabaseMock.rpc.mockResolvedValue({ data: { status: 'deleted' }, error: null })
    await replayMutation(USER, mutation)
    expect(await getLocalRunActivity(USER, ID_1)).toBeNull()
    expect(await getLocalRunStream(USER, ID_1)).toBeNull()
    expect(await cachedRuns()).toEqual([])
  })

  it('drops the local copy when another device imported the same file first', async () => {
    const { activity, stream } = sample()
    activity.source = 'file_import'
    activity.sourceUid = 'file:' + 'c'.repeat(64)
    activity.recordingPlatform = null
    await saveRunActivity({ activity, stream })
    const [mutation] = await queued()
    supabaseMock.rpc.mockResolvedValue({ data: { status: 'duplicate' }, error: null })
    await replayMutation(USER, mutation)
    expect(await getLocalRunActivity(USER, ID_1)).toBeNull()
    expect(await getLocalRunStream(USER, ID_1)).toBeNull()
    expect(await cachedRuns()).toEqual([])
  })

  it('skips the upload when the run was deleted locally before it synced', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    await deleteRunActivity(ID_1)
    const [save] = await queued()
    await replayMutation(USER, save)
    expect(supabaseMock.rpc).not.toHaveBeenCalled()
  })

  it('lets a queued edit of the run-list entry resolve to the server id (sync order)', async () => {
    online(true)
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    const localId = (await cachedRuns())[0].id
    // Simulate the existing free-run form editing the mirrored entry while it is still local.
    await enqueueMutation(USER, MUTATION_TYPES.freeRunUpdate, {
      id: localId, input: { date: '2026-12-27', distanceM: activity.distanceM, durationS: activity.movingS, notes: 'From list' },
    })
    supabaseMock.rpc.mockResolvedValue({ data: { status: 'saved', free_run_id: 77 }, error: null })
    responses.push({ table: 'free_runs', data: { id: 77 } })

    const result = await syncNow({ userId: USER })

    expect(result).toMatchObject({ processed: 2, failed: 0 })
    const update = calls.find(c => c.table === 'free_runs' && c.ops.some(op => op.method === 'update'))
    expect(update?.ops.find(op => op.method === 'eq' && op.args[0] === 'id')?.args).toEqual(['id', 77])
    expect(await queued()).toEqual([])
  })
})

describe('editing details', () => {
  it('updates locally, mirrors notes in the run list, and queues a last-write-wins edit', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    const updated = await updateRunActivityDetails(ID_1, { title: 'Tempo', notes: ' Felt strong ', rpe: 7 })
    expect(updated).toMatchObject({ title: 'Tempo', notes: 'Felt strong', rpe: 7, distanceM: activity.distanceM })
    expect(Date.parse(updated.clientUpdatedAt)).toBeGreaterThan(Date.parse(activity.clientUpdatedAt))
    expect((await getLocalRunActivity(USER, ID_1))?.activity.notes).toBe('Felt strong')
    expect((await getLocalRunActivity(USER, ID_1))?.syncState).toBe('pending')
    expect((await cachedRuns())[0].notes).toBe('Felt strong')

    const edit = (await queued())[1]
    expect(edit.type).toBe(MUTATION_TYPES.runActivityUpdate)
    expect(edit.payload).toEqual({ activityId: ID_1, title: 'Tempo', notes: 'Felt strong', rpe: 7, clientUpdatedAt: updated.clientUpdatedAt })

    supabaseMock.rpc.mockResolvedValue({ data: { status: 'updated' }, error: null })
    await replayMutation(USER, edit)
    expect(supabaseMock.rpc).toHaveBeenCalledWith('update_run_activity_details', {
      p_id: ID_1, p_title: 'Tempo', p_notes: 'Felt strong', p_rpe: 7, p_client_updated_at: updated.clientUpdatedAt,
    })
  })

  it('reports a conflict when the server has a newer edit', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    await updateRunActivityDetails(ID_1, { title: 'Tempo' })
    const edit = (await queued())[1]
    supabaseMock.rpc.mockResolvedValueOnce({ data: { status: 'stale' }, error: null })
    await expect(replayMutation(USER, edit)).rejects.toMatchObject({
      code: 'conflict',
      message: expect.stringMatching(/changed on another device/),
    })
  })

  it('rejects invalid details and unknown runs', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    await expect(updateRunActivityDetails(ID_1, { rpe: 12 })).rejects.toMatchObject({ code: 'validation' })
    await expect(updateRunActivityDetails(ID_2, { title: 'x' })).rejects.toMatchObject({ code: 'not-found' })
  })
})

describe('delete and undo', () => {
  it('removes the run everywhere locally, hides it until the delete syncs, and can be undone', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    await setCachedValue<RunActivitySummary[]>(USER, RUN_ACTIVITY_INDEX_KEY, [{
      id: ID_1, activityType: 'run', title: activity.title, startedAt: activity.startedAt, localDate: activity.localDate,
      distanceM: activity.distanceM, movingS: activity.movingS, source: 'phone', hasRoute: true,
    }])

    const backup = await deleteRunActivity(ID_1)
    expect(backup?.activity.id).toBe(ID_1)
    expect(backup?.stream?.encoding).toBe('gzip-base64-json-v1')
    expect(await getLocalRunActivity(USER, ID_1)).toBeNull()
    expect(await isLocalRunDeleted(USER, ID_1)).toBe(true)
    expect(await cachedRuns()).toEqual([])
    expect(await loadRunActivity(ID_1)).toBeNull()
    expect(await loadRunActivityIndex()).toEqual([])
    expect((await queued()).map(m => m.type)).toEqual([MUTATION_TYPES.runActivitySave, MUTATION_TYPES.runActivityDelete])

    if (!backup) throw new Error('expected a backup')
    const restored = await restoreRunActivity(backup)
    expect(await isLocalRunDeleted(USER, ID_1)).toBe(false)
    expect((await getLocalRunActivity(USER, ID_1))?.syncState).toBe('pending')
    expect((await getLocalRunStream(USER, ID_1))?.data).toBe(backup.stream?.data)
    expect((await cachedRuns()).map(r => r.ref)).toEqual([ID_1])
    expect(Date.parse(restored.clientUpdatedAt)).toBeGreaterThan(Date.parse(activity.clientUpdatedAt))
    const mutations = await queued()
    expect(mutations.map(m => m.type)).toEqual([MUTATION_TYPES.runActivitySave, MUTATION_TYPES.runActivityDelete, MUTATION_TYPES.runActivitySave])
    expect(mutations[2].payload).toMatchObject({ activityId: ID_1, restore: true })
    expect((await loadRunActivityIndex()).map(s => s.id)).toEqual([ID_1])
  })

  it('replays a delete through the RPC and then forgets the local marker', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    await deleteRunActivity(ID_1)
    const del = (await queued())[1]
    supabaseMock.rpc.mockResolvedValue({ data: null, error: null })
    await replayMutation(USER, del)
    expect(supabaseMock.rpc).toHaveBeenCalledWith('delete_run_activity', { p_id: ID_1 })
    expect(await isLocalRunDeleted(USER, ID_1)).toBe(false)
  })
})

describe('loading from the server', () => {
  it('downloads an activity once and keeps it for offline use', async () => {
    online(true)
    const { activity } = sample(ID_2)
    responses.push({ table: 'run_activities', data: JSON.parse(JSON.stringify(toActivityRow(activity))) })
    responses.push({ table: 'run_activity_splits', data: JSON.parse(JSON.stringify(toSplitRows(activity.splits))) })

    expect(await loadRunActivity(ID_2)).toEqual(activity)
    expect(await getRunActivitySyncState(ID_2)).toBe('synced')
    online(false)
    expect(await loadRunActivity(ID_2)).toEqual(activity)
    expect(calls.filter(c => c.table === 'run_activities')).toHaveLength(1)
  })

  it('returns null offline for a run that was never on this device', async () => {
    expect(await loadRunActivity(ID_2)).toBeNull()
    expect(await loadRunActivityStream(ID_2)).toEqual({ status: 'unavailable', reason: 'offline' })
  })

  it('downloads, decodes and caches a stream', async () => {
    online(true)
    const { stream } = sample(ID_2)
    const encoded = await encodeActivityStream(stream)
    responses.push({ table: 'run_activity_streams', data: { encoding: encoded.encoding, data: encoded.data, sample_count: encoded.sampleCount, byte_size: encoded.byteSize, sha256: encoded.sha256 } })
    const result = await loadRunActivityStream(ID_2)
    expect(result).toEqual({ status: 'ready', stream })
    expect((await getLocalRunStream(USER, ID_2))?.synced).toBe(true)
    online(false)
    expect(await loadRunActivityStream(ID_2)).toEqual({ status: 'ready', stream })
  })

  it('reports a corrupt local stream as unavailable instead of throwing', async () => {
    await putLocalRunStream(USER, {
      activityId: ID_2, encoding: 'gzip-base64-json-v1', data: 'AAAA', sampleCount: 1, byteSize: 3, sha256: null, synced: true, lastAccessedAt: 1,
    })
    expect(await loadRunActivityStream(ID_2)).toEqual({ status: 'unavailable', reason: 'corrupt' })
  })

  it('merges the server index with unsynced local runs and prunes runs deleted elsewhere', async () => {
    const pending = sample(ID_1)
    await saveRunActivity(pending)
    const gone = sample(ID_2, 4)
    await putLocalRunActivity(USER, { activity: { ...gone.activity, startedAt: '2026-12-20T07:00:00.000Z' }, syncState: 'synced', savedAt: 1 })
    online(true)
    responses.push({ table: 'run_activities', data: [{
      id: '9b2c1f4e-1d2a-4c3b-8e5f-6a7b8c9d0e1f', title: 'Imported', started_at: '2026-12-01T06:00:00+00:00', local_date: '2026-12-01',
      distance_m: 8000, moving_s: 2700, source: 'health_connect', has_route: false,
    }] })

    const index = await loadRunActivityIndex()
    expect(index.map(s => [s.id, s.title])).toEqual([[ID_1, pending.activity.title], ['9b2c1f4e-1d2a-4c3b-8e5f-6a7b8c9d0e1f', 'Imported']])
    expect(await getLocalRunActivity(USER, ID_2)).toBeNull()
    expect(richRunIds(index).has(ID_1)).toBe(true)

    // Offline it falls back to the cached server list plus local runs.
    online(false)
    expect((await loadRunActivityIndex()).map(s => s.id)).toEqual(index.map(s => s.id))
  })
})

describe('local storage housekeeping', () => {
  it('evicts least recently used synced streams but never unsynced ones', async () => {
    const make = (activityId: string, synced: boolean, lastAccessedAt: number) => putLocalRunStream(USER, {
      activityId, encoding: 'base64-json-v1', data: 'x'.repeat(100), sampleCount: 1, byteSize: 75, sha256: null, synced, lastAccessedAt,
    })
    await make('a', true, 1)
    await make('b', true, 2)
    await make('c', false, 0)
    await make('d', true, 3)
    expect(await evictRunStreams(USER, 250, 'b')).toEqual(['a', 'd'])
    expect(await getLocalRunStream(USER, 'b')).not.toBeNull()
    expect(await getLocalRunStream(USER, 'c')).not.toBeNull()
    expect(await evictRunStreams(USER, 10_000)).toEqual([])
  })

  it('clears every run table for the signed-out user only', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    await deleteRunActivity(ID_1)
    await restoreRunActivity({ activity, stream: null })
    await putLocalRunActivity('user-2', { activity: { ...activity, id: ID_2 }, syncState: 'synced', savedAt: 1 })
    await getOfflineStorage().clearUser(USER)
    expect(await getLocalRunActivity(USER, ID_1)).toBeNull()
    expect(await getLocalRunStream(USER, ID_1)).toBeNull()
    expect(await isLocalRunDeleted(USER, ID_1)).toBe(false)
    expect(await queued()).toEqual([])
    expect(await getLocalRunActivity('user-2', ID_2)).not.toBeNull()
  })
})

describe('detail page and run list helpers (M3)', () => {
  it('keeps fields left out of an edit', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity: { ...activity, title: 'Hill reps', rpe: 8 }, stream })
    const updated = await updateRunActivityDetails(ID_1, { notes: 'Only notes changed' })
    expect(updated).toMatchObject({ title: 'Hill reps', rpe: 8, notes: 'Only notes changed' })
    const cleared = await updateRunActivityDetails(ID_1, { rpe: null })
    expect(cleared).toMatchObject({ title: 'Hill reps', rpe: null, notes: 'Only notes changed' })
  })

  it('lists queued runs as run-list entries until they sync', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    const pending = await loadPendingRichFreeRuns()
    expect(pending).toEqual([(await cachedRuns())[0]])
    expect((await getLocalRunActivity(USER, ID_1))?.freeRunLocalId).toBe(pending[0].id)

    supabaseMock.rpc.mockResolvedValue({ data: { status: 'saved', free_run_id: 5 }, error: null })
    await replayMutation(USER, (await queued())[0])
    expect(await loadPendingRichFreeRuns()).toEqual([])
  })

  it('tells the detail page whether a run is ready, missing or not on this device', async () => {
    const { activity, stream } = sample()
    await saveRunActivity({ activity, stream })
    expect(await loadRunActivityView(ID_1)).toMatchObject({ status: 'ready', syncState: 'pending', activity: { id: ID_1 } })
    expect(await loadRunActivityView(ID_2)).toEqual({ status: 'offline' })
    await deleteRunActivity(ID_1)
    expect(await loadRunActivityView(ID_1)).toEqual({ status: 'missing' })
    online(true)
    responses.push({ table: 'run_activities', data: null })
    expect(await loadRunActivityView(ID_2)).toEqual({ status: 'missing' })
  })
})
