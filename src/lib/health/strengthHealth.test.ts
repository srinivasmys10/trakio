import { describe, expect, it } from 'vitest'
import type { StrengthSession, StrengthSet } from '../../types'
import type { HcStatus, TrakioHealthConnectPlugin } from '../native/healthConnect'
import {
  buildStrengthHealthWrite, strengthHealthClientId, STRENGTH_HEALTH_EXERCISE_TYPE,
  type StrengthHealthWritePayload,
} from './healthConnectMapping'
import { canWriteStrength, createHealthSync } from './healthSync'

const SESSION_ID = '55555555-5555-4555-8555-555555555555'
const START_MS = Date.parse('2026-12-28T18:00:00.000Z')

function set(index: number, overrides: Partial<StrengthSet> = {}): StrengthSet {
  return {
    id: `60000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    position: index, reps: 8, weightKg: 60, setKind: 'working', rpe: null, rir: null,
    durationSec: null, distanceM: null, repsLeft: null, repsRight: null, note: null, ...overrides,
  }
}

function session(overrides: Partial<StrengthSession> = {}): StrengthSession {
  const start = START_MS
  return {
    id: SESSION_ID,
    name: '  Push Day  ',
    notes: '  felt strong  ',
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + 45 * 60_000).toISOString(),
    durationSec: 2700,
    timezone: 'Australia/Sydney',
    localDate: '2026-12-29',
    isDeload: false,
    source: 'manual',
    sourceUid: null,
    clientUpdatedAt: new Date(start + 50 * 60_000).toISOString(),
    exercises: [{
      id: '70000000-0000-4000-8000-000000000001',
      exerciseId: 1, exerciseName: 'Bench Press', position: 0, notes: null, restSec: 120,
      sets: [set(0), set(1, { weightKg: 65 })],
    }],
    ...overrides,
  }
}

describe('strength Health Connect mapping', () => {
  it('maps a completed session to one strength-training exercise session', () => {
    const plan = buildStrengthHealthWrite(session())
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    const p = plan.payload
    expect(p.sessionId).toBe(SESSION_ID)
    expect(p.version).toBe(Date.parse('2026-12-28T18:50:00.000Z'))
    expect(p.zoneOffsetMin).toBe(660)
    expect(p.session.clientRecordId).toBe(strengthHealthClientId(SESSION_ID))
    expect(p.session.clientRecordId).toBe(`trakio:${SESSION_ID}:strength`)
    expect(p.session.exerciseType).toBe(STRENGTH_HEALTH_EXERCISE_TYPE)
    expect(p.session.startMs).toBe(START_MS)
    expect(p.session.endMs).toBe(START_MS + 45 * 60_000)
    expect(p.session.title).toBe('Push Day')
    expect(p.session.notes).toBe('felt strong')
    expect(plan.clientRecordIds).toEqual([`trakio:${SESSION_ID}:strength`])
    // Only session-level data leaves the app: no sets, weights or body data.
    expect(JSON.stringify(p)).not.toMatch(/weightKg|reps|Bench/)
  })

  it('only accepts completed sessions with logged sets and positive duration', () => {
    expect(buildStrengthHealthWrite(session({ endedAt: session().startedAt }))).toEqual({ ok: false, reason: 'no_time' })
    expect(buildStrengthHealthWrite(session({ durationSec: 0 }))).toEqual({ ok: false, reason: 'no_time' })
    expect(buildStrengthHealthWrite(session({ startedAt: 'nope' }))).toEqual({ ok: false, reason: 'not_completed' })
    expect(buildStrengthHealthWrite(session({ exercises: [] }))).toEqual({ ok: false, reason: 'empty' })
    expect(buildStrengthHealthWrite(session({ exercises: [{ ...session().exercises[0], sets: [] }] }))).toEqual({ ok: false, reason: 'empty' })
  })

  it('bounds title length and falls back for blank names and versions', () => {
    const plan = buildStrengthHealthWrite(session({ name: '   ', notes: null, clientUpdatedAt: 'bad' }))
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.payload.session.title).toBe('Strength workout')
    expect(plan.payload.session.notes).toBeNull()
    expect(plan.payload.version).toBe(1)
    const long = buildStrengthHealthWrite(session({ name: 'x'.repeat(300) }))
    expect(long.ok && long.payload.session.title.length).toBe(120)
  })
})

function harness(granted: string[] = ['exercise_write']) {
  const kv = new Map<string, unknown>()
  const sessions = new Map<string, StrengthSession>()
  const writes: StrengthHealthWritePayload[] = []
  const deletes: string[][] = []
  let status: HcStatus = { availability: 'available', granted }
  const writeFailures: (Error | null)[] = []
  const plugin = {
    getStatus: async () => status,
    requestAccess: async () => status,
    openHealthConnect: async () => {},
    writeRun: async () => ({ written: 0 }),
    writeStrengthWorkout: async ({ payload }: { payload: StrengthHealthWritePayload }) => {
      const fail = writeFailures.shift()
      if (fail) throw fail
      writes.push(payload)
      return { written: 1 }
    },
    deleteRun: async ({ clientRecordIds }: { clientRecordIds: string[] }) => { deletes.push(clientRecordIds) },
    readSessions: async () => ({ sessions: [] }),
  } as unknown as TrakioHealthConnectPlugin
  const sync = createHealthSync({
    plugin,
    load: async <T,>(key: string) => (kv.has(key) ? structuredClone(kv.get(key)) as T : null),
    store: async (key, value) => { kv.set(key, structuredClone(value)) },
    loadActivity: async () => null,
    loadStream: async () => ({ status: 'none' }),
    index: async () => [],
    saveImported: async () => {},
    loadStrengthSession: async id => sessions.get(id) ?? null,
    indexStrengthSessions: async () => [...sessions.values()].map(s => ({ id: s.id, startedAt: s.startedAt })),
    newId: () => '88888888-8888-4888-8888-888888888888',
    timezone: () => 'UTC',
    now: () => START_MS + 2 * 86_400_000,
  })
  return {
    sync, sessions, writes, deletes, writeFailures,
    setStatus: (next: HcStatus) => { status = next },
  }
}

describe('strength Health Connect sync queue', () => {
  it('never writes without opt-in and defaults strength export to off', async () => {
    const h = harness()
    h.sessions.set(SESSION_ID, session())
    expect((await h.sync.settings()).strengthExportEnabled).toBe(false)
    await h.sync.onStrengthEvent({ kind: 'saved', sessionId: SESSION_ID })
    await h.sync.processQueue()
    expect(h.writes).toEqual([])
    expect(await h.sync.strengthLink(SESSION_ID)).toBeNull()
  })

  it('writes completed sessions after opt-in and keeps links per session', async () => {
    const h = harness()
    h.sessions.set(SESSION_ID, session())
    const draftId = '99999999-9999-4999-8999-999999999999'
    h.sessions.set(draftId, session({ id: draftId, exercises: [] }))
    await h.sync.updateSettings({ strengthExportEnabled: true })
    await h.sync.processQueue()
    expect(h.writes.map(w => w.sessionId)).toEqual([SESSION_ID])
    expect((await h.sync.strengthLink(SESSION_ID))?.status).toBe('synced')
    expect(await h.sync.strengthLink(draftId)).toBeNull()
    expect(await h.sync.link(SESSION_ID)).toBeNull()
  })

  it('resyncs on edit with a bumped version and deletes on removal', async () => {
    const h = harness()
    const original = session()
    h.sessions.set(SESSION_ID, original)
    await h.sync.updateSettings({ strengthExportEnabled: true })
    await h.sync.processQueue()
    const edited = session({ name: 'Push Day B', clientUpdatedAt: new Date(START_MS + 90 * 60_000).toISOString() })
    h.sessions.set(SESSION_ID, edited)
    await h.sync.onStrengthEvent({ kind: 'edited', sessionId: SESSION_ID })
    expect(h.writes).toHaveLength(2)
    expect(h.writes[1].session.title).toBe('Push Day B')
    expect(h.writes[1].version).toBeGreaterThan(h.writes[0].version)
    const link = await h.sync.strengthLink(SESSION_ID)
    h.sessions.delete(SESSION_ID)
    await h.sync.onStrengthEvent({ kind: 'deleted', sessionId: SESSION_ID })
    expect(h.deletes).toEqual([link?.clientRecordIds])
    expect(await h.sync.strengthLink(SESSION_ID)).toBeNull()
  })

  it('queues a delete for a synced session even after opt-in is turned off', async () => {
    const h = harness()
    h.sessions.set(SESSION_ID, session())
    await h.sync.updateSettings({ strengthExportEnabled: true })
    await h.sync.processQueue()
    await h.sync.updateSettings({ strengthExportEnabled: false })
    h.sessions.delete(SESSION_ID)
    await h.sync.onStrengthEvent({ kind: 'deleted', sessionId: SESSION_ID })
    expect(h.deletes).toHaveLength(1)
    expect(await h.sync.strengthLink(SESSION_ID)).toBeNull()
  })

  it('leaves the session queued and retryable when permission is denied', async () => {
    const h = harness([])
    h.sessions.set(SESSION_ID, session())
    await h.sync.updateSettings({ strengthExportEnabled: true })
    await h.sync.processQueue()
    expect(h.writes).toEqual([])
    const waiting = await h.sync.strengthLink(SESSION_ID)
    expect(waiting?.status).toBe('pending')
    expect(waiting?.problem).toBe('permission')
    // The Trakio session is untouched.
    expect(h.sessions.get(SESSION_ID)?.name.trim()).toBe('Push Day')
    h.setStatus({ availability: 'available', granted: ['exercise_write'] })
    await h.sync.processQueue()
    expect(h.writes).toHaveLength(1)
    expect((await h.sync.strengthLink(SESSION_ID))?.status).toBe('synced')
    expect((await h.sync.strengthLink(SESSION_ID))?.problem).toBeNull()
  })

  it('marks transient write failures retryable and recovers on the next pass', async () => {
    const h = harness()
    await h.sync.updateSettings({ strengthExportEnabled: true })
    h.sessions.set(SESSION_ID, session())
    h.writeFailures.push(new Error('Health Connect busy'))
    await h.sync.onStrengthEvent({ kind: 'saved', sessionId: SESSION_ID })
    expect((await h.sync.strengthLink(SESSION_ID))?.problem).toBe('error')
    expect(h.writes).toHaveLength(0)
    await h.sync.processQueue()
    expect((await h.sync.strengthLink(SESSION_ID))?.status).toBe('synced')
    expect(h.writes).toHaveLength(1)
  })

  it('needs only exercise_write for strength, unlike full run export', () => {
    const s = (granted: string[]): HcStatus => ({ availability: 'available', granted })
    expect(canWriteStrength(s(['exercise_write']))).toBe(true)
    expect(canWriteStrength(s(['exercise_read']))).toBe(false)
    expect(canWriteStrength(null)).toBe(false)
  })
})
