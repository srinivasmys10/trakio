import { describe, expect, it } from 'vitest'
import { buildRunActivity, type RunActivity } from '../running/activityRecord'
import { syntheticRun } from '../running/__fixtures__/syntheticTraces'
import { buildActivityStream, type ActivityStreamV1 } from '../running/streamCodec'
import { processTrack } from '../running/trackProcessing'
import type { HcStatus, TrakioHealthConnectPlugin } from '../native/healthConnect'
import type { HcSessionRaw } from './healthConnectMapping'
import { canRead, canWrite, createHealthSync, READ_PERMISSIONS, WRITE_PERMISSIONS } from './healthSync'

const START = Date.parse('2026-12-20T19:30:00.000Z')
const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']

function run(id: string, source: RunActivity['source'] = 'phone') {
  const { trace } = syntheticRun({ seed: 2, distanceKm: 1.5, heartRateBpm: 140 })
  const processed = processTrack({ ...trace, platform: 'android' })
  const activity = buildRunActivity({ id, startedAtMs: START, timezone: 'UTC', processed, source, recordingPlatform: source === 'phone' ? 'android' : null, nowMs: START })
  return { activity, stream: buildActivityStream(trace, processed, { source, platform: 'android', provider: 'fused' }) }
}

function harness(
  granted: string[] = [...WRITE_PERMISSIONS, ...READ_PERMISSIONS],
  sessions: HcSessionRaw[] = [],
  opts: { onWrite?: (payload: { activityId: string }) => Promise<void> | void; readError?: Error } = {},
) {
  const kv = new Map<string, unknown>()
  const runs = new Map<string, { activity: RunActivity; stream: ActivityStreamV1 | null }>()
  const written: string[] = []
  const deleted: string[][] = []
  const saved: RunActivity[] = []
  let status: HcStatus = { availability: 'available', granted }
  let nextId = 0
  const plugin = {
    getStatus: async () => status,
    requestAccess: async () => status,
    openHealthConnect: async () => {},
    writeRun: async ({ payload }) => {
      await opts.onWrite?.(payload)
      written.push(payload.activityId)
      return { written: 1 }
    },
    writeStrengthWorkout: async () => ({ written: 1 }),
    deleteRun: async ({ clientRecordIds }) => { deleted.push(clientRecordIds) },
    readSessions: async () => {
      if (opts.readError) throw opts.readError
      return { sessions }
    },
  } as TrakioHealthConnectPlugin
  const sync = createHealthSync({
    plugin,
    load: async <T,>(k: string) => (kv.has(k) ? structuredClone(kv.get(k)) as T : null),
    store: async (k, v) => { kv.set(k, structuredClone(v)) },
    loadActivity: async id => runs.get(id)?.activity ?? null,
    loadStream: async (id) => { const s = runs.get(id)?.stream; return s ? { status: 'ready', stream: s } : { status: 'none' } },
    index: async () => [...runs.values()].map(r => ({ id: r.activity.id, title: r.activity.title, startedAt: r.activity.startedAt, distanceM: r.activity.distanceM, movingS: r.activity.movingS, sourceUid: r.activity.sourceUid })),
    saveImported: async (activity, stream) => { saved.push(activity); runs.set(activity.id, { activity, stream }) },
    newId: () => `33333333-3333-4333-8333-${String(++nextId).padStart(12, '0')}`,
    timezone: () => 'UTC',
    now: () => START + 86_400_000,
  })
  return { sync, runs, written, deleted, saved, setStatus: (s: HcStatus) => { status = s } }
}

describe('Health Connect export', () => {
  it('does nothing until the user turns saving on', async () => {
    const h = harness()
    const r = run(ids[0]); h.runs.set(ids[0], r)
    await h.sync.onRunEvent({ kind: 'saved', activityId: ids[0] })
    expect(h.written).toEqual([])
    expect(await h.sync.link(ids[0])).toBeNull()
  })

  it('turning it on sends recent Trakio runs, not imported ones', async () => {
    const h = harness()
    h.runs.set(ids[0], run(ids[0]))
    h.runs.set(ids[1], run(ids[1], 'file_import'))
    await h.sync.updateSettings({ exportEnabled: true })
    await h.sync.processQueue()
    expect(h.written).toEqual([ids[0]])
    expect((await h.sync.link(ids[0]))?.status).toBe('synced')
    expect(await h.sync.link(ids[1])).toBeNull()
  })

  it('re-sends after an edit and deletes on delete', async () => {
    const h = harness()
    h.runs.set(ids[0], run(ids[0]))
    await h.sync.updateSettings({ exportEnabled: true })
    await h.sync.processQueue()
    await h.sync.onRunEvent({ kind: 'edited', activityId: ids[0] })
    expect(h.written).toEqual([ids[0], ids[0]])
    const link = await h.sync.link(ids[0])
    h.runs.delete(ids[0])
    await h.sync.onRunEvent({ kind: 'deleted', activityId: ids[0] })
    expect(h.deleted).toEqual([link?.clientRecordIds])
    expect(await h.sync.link(ids[0])).toBeNull()
  })

  it('keeps runs pending while permission is missing, then sends them', async () => {
    const h = harness(['exercise_read'])
    h.runs.set(ids[0], run(ids[0]))
    await h.sync.updateSettings({ exportEnabled: true })
    await h.sync.processQueue()
    expect(h.written).toEqual([])
    expect((await h.sync.link(ids[0]))?.problem).toBe('permission')
    h.setStatus({ availability: 'available', granted: [...WRITE_PERMISSIONS] })
    await h.sync.processQueue()
    expect(h.written).toEqual([ids[0]])
  })

  it('waits when the route isn’t on this phone', async () => {
    const h = harness()
    h.runs.set(ids[0], { activity: run(ids[0]).activity, stream: null })
    await h.sync.updateSettings({ exportEnabled: true })
    await h.sync.processQueue()
    expect(h.written).toEqual([])
    expect((await h.sync.link(ids[0]))?.problem).toBe('stream_needed')
  })

  it('requires all write/read permissions rather than just exercise permission', () => {
    const status = (granted: string[]): HcStatus => ({ availability: 'available', granted })
    expect(canWrite(status(['exercise_write']))).toBe(false)
    expect(canWrite(status(['exercise_write', 'route_write']))).toBe(false)
    expect(canWrite(status([...WRITE_PERMISSIONS]))).toBe(true)
    expect(canRead(status(['exercise_read']))).toBe(false)
    expect(canRead(status(['exercise_read', 'route_read']))).toBe(false)
    expect(canRead(status([...READ_PERMISSIONS]))).toBe(true)
  })

  it('runs the queue again when a new link arrives while a pass is in progress', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let started!: () => void
    const startedP = new Promise<void>(resolve => { started = resolve })
    let writes = 0
    const h = harness(undefined, [], {
      onWrite: async () => {
        writes++
        if (writes === 1) { started(); await gate }
      },
    })
    h.runs.set(ids[0], run(ids[0]))
    await h.sync.updateSettings({ exportEnabled: true })
    await startedP
    h.runs.set(ids[1], run(ids[1]))
    const event = h.sync.onRunEvent({ kind: 'saved', activityId: ids[1] })
    release()
    await event
    expect(h.written).toEqual([ids[0], ids[1]])
    expect((await h.sync.link(ids[1]))?.status).toBe('synced')
  })

  it('stops exporting queued runs after export is turned off mid-pass', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let started!: () => void
    const startedP = new Promise<void>(resolve => { started = resolve })
    let writes = 0
    const h = harness(undefined, [], {
      onWrite: async () => {
        writes++
        if (writes === 1) { started(); await gate }
      },
    })
    h.runs.set(ids[0], run(ids[0]))
    h.runs.set(ids[1], run(ids[1]))
    await h.sync.updateSettings({ exportEnabled: true })
    await startedP
    await h.sync.updateSettings({ exportEnabled: false })
    release()
    await h.sync.processQueue()
    expect(h.written).toEqual([ids[0]])
    expect((await h.sync.link(ids[1]))?.status).toBe('pending')
  })
})

function session(id: string, over: Partial<HcSessionRaw> = {}): HcSessionRaw {
  const pts = Array.from({ length: 120 }, (_, i) => ({ tMs: START + i * 5000, lat: -33.87 + i * 0.0001, lon: 151.21 }))
  return { id, dataOrigin: 'com.watch', startMs: START, endMs: START + 600_000, exerciseType: 'running', route: { status: 'data', points: pts }, distance: [{ startMs: START, endMs: START + 600_000, meters: 1330 }], ...over }
}

describe('Health Connect import', () => {
  it('imports new sessions once, skipping Trakio’s own and look-alike runs', async () => {
    const own = session('own', { dataOrigin: 'com.trakio.app' })
    const h = harness(undefined, [session('a', { startMs: START + 3_600_000, endMs: START + 4_200_000, route: { status: 'consent_required' } }), own, session('b')])
    h.runs.set(ids[0], run(ids[0]))
    const first = await h.sync.importSessions()
    expect(first).toEqual({ imported: 1, alreadyImported: 0, duplicates: 1, withoutRoute: 1, failed: 0 })
    expect(h.saved.map(a => a.sourceUid)).toEqual(['hc:a'])
    const again = await h.sync.importSessions()
    expect(again.imported).toBe(0)
    expect(again.alreadyImported).toBe(1)
    expect((await h.sync.settings()).lastImport).toEqual(again)
  })

  it('needs read permission', async () => {
    const h = harness(['exercise_write'])
    await expect(h.sync.importSessions()).rejects.toThrow(/Allow Trakio to read/)
  })

  it('imports on app open only when enabled', async () => {
    const h = harness(undefined, [session('a')])
    await h.sync.onAppOpen()
    expect(h.saved).toHaveLength(0)
    await h.sync.updateSettings({ importOnOpen: true })
    await h.sync.onAppOpen()
    expect(h.saved).toHaveLength(1)
    expect((await h.sync.settings()).lastImportError).toBeNull()
  })

  it('stores the error when an import on app open fails', async () => {
    const h = harness(undefined, [], { readError: new Error('Health Connect unavailable') })
    await h.sync.updateSettings({ importOnOpen: true })
    await h.sync.onAppOpen()
    const s = await h.sync.settings()
    expect(s.lastImportError).toBe('Health Connect unavailable')
    expect(s.lastImportAtWall).not.toBeNull()
  })
})
