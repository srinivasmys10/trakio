import { describe, expect, it } from 'vitest'
import { buildRunActivity } from '../running/activityRecord'
import { syntheticRun } from '../running/__fixtures__/syntheticTraces'
import { buildActivityStream } from '../running/streamCodec'
import { processTrack } from '../running/trackProcessing'
import { buildImportedRun } from '../running/files/importRun'
import {
  buildHealthWrite, clientId, hcSessionToImportedRun, isOwnSession, MAX_SAMPLES_PER_RECORD, zoneOffsetMinutes, type HcSessionRaw,
} from './healthConnectMapping'

const ID = '9b2c1f4e-1d2a-4c3b-8e5f-6a7b8c9d0e1f'
const START = Date.parse('2026-12-26T19:30:00.000Z')

function recorded(km = 3.1, heartRateBpm: number | undefined = 150) {
  const { trace } = syntheticRun({ seed: 4, distanceKm: km, heartRateBpm, climbM: 10, manualPauses: [{ fromS: 300, toS: 360 }] })
  const t = { ...trace, platform: 'android' as const }
  const processed = processTrack(t)
  const activity = { ...buildRunActivity({ id: ID, startedAtMs: START, timezone: 'Australia/Sydney', processed, source: 'phone', recordingPlatform: 'android', nowMs: START + 5000 }), notes: 'Easy', rpe: 4 }
  return { activity, stream: buildActivityStream(t, processed, { source: 'phone', platform: 'android', provider: 'fused' }) }
}

describe('zoneOffsetMinutes', () => {
  it('uses the run’s own timezone, including daylight saving', () => {
    expect(zoneOffsetMinutes(START, 'Australia/Sydney')).toBe(660)
    expect(zoneOffsetMinutes(Date.parse('2026-07-01T00:00:00Z'), 'Australia/Sydney')).toBe(600)
    expect(zoneOffsetMinutes(START, 'UTC')).toBe(0)
    expect(zoneOffsetMinutes(START, 'Nowhere/Invalid')).toBe(0)
  })
})

describe('buildHealthWrite', () => {
  const { activity, stream } = recorded()
  const plan = buildHealthWrite(activity, stream)
  if (!plan.ok) throw new Error('expected a plan')
  const p = plan.payload

  it('writes a running session with the route, laps, pauses and notes with effort', () => {
    expect(p.session.clientRecordId).toBe(`trakio:${ID}:session`)
    expect(p.session.startMs).toBe(START)
    expect(p.session.endMs).toBe(START + activity.elapsedS * 1000)
    expect(p.session.route?.length).toBeGreaterThan(100)
    expect(p.session.route?.every(r => r.tMs >= p.session.startMs && r.tMs <= p.session.endMs)).toBe(true)
    expect(p.session.laps.length).toBe(activity.splits.length)
    expect(p.session.pauses).toEqual([{ startMs: START + 300_000, endMs: START + 360_000 }])
    expect(p.session.notes).toBe('Easy\n\nEffort 4/10')
    expect(p.zoneOffsetMin).toBe(660)
    expect(p.version).toBe(Date.parse(activity.clientUpdatedAt))
  })

  it('splits distance by lap so it adds up to the run’s distance', () => {
    const total = p.distances.reduce((a, d) => a + d.meters, 0)
    expect(Math.abs(total - activity.distanceM)).toBeLessThan(5)
    expect(p.distances.map(d => d.clientRecordId)).toEqual(activity.splits.map((_, i) => clientId(ID, 'distance', i)))
  })

  it('chunks heart rate and speed into bounded records inside the session', () => {
    expect(p.heartRates.length).toBeGreaterThanOrEqual(1)
    for (const r of [...p.heartRates, ...p.speeds]) {
      expect(r.samples.length).toBeLessThanOrEqual(MAX_SAMPLES_PER_RECORD)
      expect(r.endMs).toBeGreaterThan(r.startMs)
      expect(r.endMs).toBeLessThanOrEqual(p.session.endMs)
      expect(r.samples.every(s => s.tMs >= r.startMs && s.tMs <= r.endMs)).toBe(true)
    }
    expect(p.elevationGained?.meters).toBe(activity.elevationGainM)
  })

  it('lists every client record id it writes, for deletes', () => {
    expect(new Set(plan.clientRecordIds).size).toBe(plan.clientRecordIds.length)
    expect(plan.clientRecordIds[0]).toBe(`trakio:${ID}:session`)
    expect(plan.clientRecordIds.every(c => c.startsWith(`trakio:${ID}:`))).toBe(true)
  })

  it('keeps a single series sample at the exact session end', () => {
    const { activity, stream } = recorded(0.1, undefined)
    const boundary = { ...activity, elapsedS: 10, distanceM: 0, splits: [], hasRoute: false, avgHeartRateBpm: 140 }
    const boundaryStream = {
      ...stream,
      channels: { heart_rate: { t_ms: [10_000], values: [140] } },
      pauses: [],
      meta: { ...stream.meta, endMs: 10_000 },
    }
    const plan = buildHealthWrite(boundary, boundaryStream)
    if (!plan.ok) throw new Error('expected a plan')
    expect(plan.payload.session.endMs).toBe(START + 10_000)
    expect(plan.payload.heartRates).toHaveLength(1)
    expect(plan.payload.heartRates[0].samples).toEqual([{ tMs: START + 10_000, bpm: 140 }])
    expect(plan.payload.heartRates[0].endMs).toBeGreaterThan(plan.payload.heartRates[0].startMs)
  })

  it('never sends imported runs back', () => {
    expect(buildHealthWrite({ ...activity, source: 'health_connect' }, stream)).toEqual({ ok: false, reason: 'not_recorded' })
    expect(buildHealthWrite({ ...activity, source: 'file_import' }, stream)).toEqual({ ok: false, reason: 'not_recorded' })
  })

  it('waits for the stream rather than overwriting a stored route with none', () => {
    expect(buildHealthWrite(activity, null)).toEqual({ ok: false, reason: 'stream_needed' })
    const plain = buildHealthWrite({ ...activity, hasRoute: false, avgHeartRateBpm: null, splits: [] }, null)
    expect(plain.ok && plain.payload.session.route).toBeNull()
    expect(plain.ok && plain.payload.distances).toHaveLength(1)
  })
})

function watchSession(over: Partial<HcSessionRaw> = {}): HcSessionRaw {
  const pts = Array.from({ length: 300 }, (_, i) => ({ tMs: START + i * 5000, lat: -33.87 + i * 0.00012, lon: 151.21, hAccM: 4, altM: 20 }))
  const distance = Array.from({ length: 25 }, (_, i) => ({ startMs: START + i * 60_000, endMs: START + (i + 1) * 60_000, meters: 200 }))
  return {
    id: 'abc-123', dataOrigin: 'com.garmin.android.apps.connectmobile', startMs: START, endMs: START + 1_500_000, exerciseType: 'running',
    title: 'Morning Run', notes: null, route: { status: 'data', points: pts }, segments: [], laps: [],
    distance, heartRate: pts.map(p => ({ tMs: p.tMs, bpm: 150 })), cadence: pts.map(p => ({ tMs: p.tMs, spm: 170 })),
    elevationGainM: 12, caloriesKcal: 380, ...over,
  }
}

describe('hcSessionToImportedRun', () => {
  it('keeps the watch’s own distance along the route', () => {
    const run = hcSessionToImportedRun(watchSession())
    expect(run.format).toBe('health_connect')
    expect(run.fixes).toHaveLength(300)
    expect(run.fixes[100].deviceDistanceM).toBeCloseTo(100 * 5 * (200 / 60), 0)
    const preview = buildImportedRun(run, { id: ID, timezone: 'UTC', sourceUid: 'hc:abc-123', fileName: 'Morning Run', source: 'health_connect' })
    expect(preview.activity.source).toBe('health_connect')
    expect(preview.activity.sourceUid).toBe('hc:abc-123')
    // Distance records end at 25 min (5000 m); the route ends at 1495 s.
    expect(Math.abs(preview.activity.distanceM - 4983)).toBeLessThan(20)
    expect(preview.activity.avgHeartRateBpm).toBe(150)
    expect(preview.activity.avgCadenceSpm).toBe(170)
    expect(preview.activity.caloriesKcal).toBe(380)
    expect(preview.stream?.meta.source).toBe('health_connect')
  })

  it('imports a session without route access as a run without a map, and says why', () => {
    const run = hcSessionToImportedRun(watchSession({ route: { status: 'consent_required' } }))
    expect(run.fixes).toEqual([])
    expect(run.note).toMatch(/didn’t share this run’s route/)
    const preview = buildImportedRun(run, { id: ID, timezone: 'UTC', sourceUid: 'hc:x', fileName: 'x', source: 'health_connect' })
    expect(preview.activity.hasRoute).toBe(false)
    expect(preview.activity.distanceM).toBe(5000)
    expect(preview.messages.join(' ')).toMatch(/recording app’s own distance/)
  })

  it('treats pause and rest segments as pauses', () => {
    const run = hcSessionToImportedRun(watchSession({ segments: [{ startMs: START + 600_000, endMs: START + 660_000, type: 'pause' }, { startMs: START + 700_000, endMs: START + 710_000, type: 'other' }] }))
    expect(run.manualPauses).toEqual([{ startMs: 600_000, endMs: 660_000 }])
    expect(run.timerS).toBe(1440)
  })

  it('doesn’t guess distance along the route from a single whole-run record', () => {
    const run = hcSessionToImportedRun(watchSession({ distance: [{ startMs: START, endMs: START + 1_500_000, meters: 5000 }] }))
    expect(run.fixes[10].deviceDistanceM).toBeUndefined()
    expect(run.totalDistanceM).toBe(5000)
  })

  it('recognises Trakio’s own sessions so they never loop back', () => {
    expect(isOwnSession({ dataOrigin: 'com.trakio.app', clientRecordId: null })).toBe(true)
    expect(isOwnSession({ dataOrigin: 'com.other', clientRecordId: `trakio:${ID}:session` })).toBe(true)
    expect(isOwnSession({ dataOrigin: 'com.garmin', clientRecordId: 'garmin-1' })).toBe(false)
  })
})
