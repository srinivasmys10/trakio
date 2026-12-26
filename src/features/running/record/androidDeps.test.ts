import { describe, expect, it } from 'vitest'
import { baroToRelativeAltitude, createAndroidRecorderDeps, findNativeRecording, mergeNativeRecording, POLL_MS } from './androidDeps'
import type { NativeBaro, NativeFix, NativeRecorderStatus, NativeSamples, TrakioRunRecorderPlugin } from '../../../lib/native/runRecorder'
import { createRecorder } from '../../../lib/running/recorder'
import { offsetLatLon } from '../../../lib/running/geo'
import type { SavedRecording } from '../../../lib/offline/recordingStore'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'

/** A fake of the Java service + plugin: preview ring, session fixes timed from the session start. */
function fakePlugin() {
  const state = {
    mode: 'idle' as NativeRecorderStatus['mode'],
    sessionId: null as string | null,
    startedAtWall: 0,
    preview: [] as NativeFix[],
    seq: 0,
    fixes: [] as NativeFix[],
    nowMs: 0,
    file: new Map<string, NativeFix[]>(),
    baro: [] as NativeBaro[],
    baroFile: new Map<string, NativeBaro[]>(),
    hr: [] as { tMs: number; bpm: number }[],
    hrFile: new Map<string, { tMs: number; bpm: number }[]>(),
    locationEnabled: true,
    calls: [] as string[],
  }
  const plugin: TrakioRunRecorderPlugin = {
    getStatus: async () => ({
      mode: state.mode, location: 'granted', precise: true, notifications: 'granted', ignoringBatteryOptimizations: true,
      playServices: true, provider: 'fused',
      ...(state.mode === 'recording' && state.sessionId ? { sessionId: state.sessionId, startedAtWall: state.startedAtWall } : {}),
      ...(state.mode === 'idle' && state.file.size ? { recoverable: { sessionId: [...state.file.keys()][0], startedAtWall: state.startedAtWall } } : {}),
    }),
    requestLocation: async () => plugin.getStatus(),
    requestNotifications: async () => plugin.getStatus(),
    startPreview: async () => { state.calls.push('startPreview'); if (state.mode === 'idle') state.mode = 'preview' },
    stopPreview: async () => { state.calls.push('stopPreview'); if (state.mode === 'preview') state.mode = 'idle' },
    startRecording: async ({ sessionId, startedAtWall }) => {
      state.calls.push(`startRecording:${sessionId}`)
      state.mode = 'recording'; state.sessionId = sessionId; state.startedAtWall = startedAtWall
      return { provider: 'fused' }
    },
    readSamples: async ({ afterSeq = -1, afterTMs = -1, afterBaroTMs = -1, afterHrTMs = -1, sessionId }): Promise<NativeSamples> => {
      if (sessionId && state.mode !== 'recording') {
        return {
          mode: state.mode, sessionId, fixes: (state.file.get(sessionId) ?? []).filter(f => (f.tMs ?? -1) > afterTMs),
          baro: (state.baroFile.get(sessionId) ?? []).filter(b => b.tMs > afterBaroTMs),
          hr: (state.hrFile.get(sessionId) ?? []).filter(h => h.tMs > afterHrTMs),
        }
      }
      if (state.mode === 'recording') {
        return {
          mode: 'recording', provider: 'fused', nowMs: state.nowMs, sessionId: state.sessionId ?? undefined, locationEnabled: state.locationEnabled,
          fixes: state.fixes.filter(f => (f.tMs ?? -1) > afterTMs), baro: state.baro.filter(b => b.tMs > afterBaroTMs),
          hr: state.hr.filter(h => h.tMs > afterHrTMs),
        }
      }
      return { mode: state.mode, locationEnabled: state.locationEnabled, fixes: state.preview.filter(f => (f.seq ?? -1) > afterSeq) }
    },
    stopRecording: async () => { state.calls.push('stopRecording'); if (state.sessionId) { state.file.set(state.sessionId, [...state.fixes]); state.hrFile.set(state.sessionId, [...state.hr]) } state.mode = 'idle' },
    clearSession: async ({ sessionId }) => { state.calls.push(`clearSession:${sessionId}`); state.file.delete(sessionId); state.mode = 'idle'; state.sessionId = null; state.fixes = [] },
    openAppSettings: async () => {},
    openBatterySettings: async () => {},
    getDiagnostics: async () => ({ fieldTestMode: false, batchScreenOff: false, sessions: [] }),
    setDiagnostics: async () => ({ fieldTestMode: false, batchScreenOff: false, sessions: [] }),
    exportDiagnostics: async () => ({ uri: 'file:///x', fileName: 'x.jsonl', bytes: 1 }),
  }
  return { plugin, state }
}

function harness() {
  const native = fakePlugin()
  const perf = { t: 1000 }
  const timers = new Set<() => void>()
  const resumes = new Set<() => void>()
  const deps = createAndroidRecorderDeps({
    plugin: native.plugin,
    perfNow: () => perf.t,
    every: (_ms, fn) => { timers.add(fn); return () => { timers.delete(fn) } },
    onResume: (fn) => { resumes.add(fn); return () => { resumes.delete(fn) } },
  })
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
  const tick = async () => { for (const fn of [...timers]) fn(); await flush() }
  return { native, perf, deps, tick, flush, resume: async () => { for (const fn of [...resumes]) fn(); await flush() }, timers }
}

function fixAt(tS: number, speed = 3): NativeFix {
  const [lat, lon] = offsetLatLon(-33.87, 151.21, tS * speed, 0)
  return { tMs: tS * 1000, wallMs: 1798000000000 + tS * 1000, lat, lon, accM: 5, speedMps: speed }
}

describe('createAndroidRecorderDeps', () => {
  it('polls warm-up fixes by sequence and stops the preview when left', async () => {
    const h = harness()
    const got: unknown[][] = []
    const stop = h.deps.location.start(fixes => got.push([...fixes]), () => {})
    await h.flush()
    expect(h.native.state.calls).toEqual(['startPreview'])
    h.native.state.preview.push({ seq: 1, lat: -33.87, lon: 151.21, accM: 9 }, { seq: 2, lat: -33.87, lon: 151.21, accM: 7 })
    await h.tick()
    await h.tick()
    expect(got).toHaveLength(1)
    expect(got[0]).toEqual([{ lat: -33.87, lon: 151.21, accM: 9 }, { lat: -33.87, lon: 151.21, accM: 7 }])
    stop()
    await h.flush()
    expect(h.native.state.calls).toEqual(['startPreview', 'stopPreview'])
    expect(h.timers.size).toBe(0)
  })

  it('drives a full recording: start, screen-locked catch-up with clock sync, finish and clear', async () => {
    const h = harness()
    let wall = Date.UTC(2026, 11, 26, 19, 30)
    const rec = createRecorder({
      ownerId: 'u', location: h.deps.location, wakeLock: h.deps.wakeLock, visibility: h.deps.visibility,
      persistence: { saveMeta: async () => {}, appendChunk: async () => {}, clear: () => h.deps.clearNative() },
      now: h.deps.now, wall: () => wall, newId: () => ID, timezone: () => 'Australia/Sydney', every: () => () => {},
      platform: 'android', provider: h.deps.provider, backgroundRecording: true, hooks: h.deps.hooks,
    })
    rec.warmUp()
    h.native.state.preview.push({ seq: 1, lat: -33.87, lon: 151.21, accM: 5 }, { seq: 2, lat: -33.87, lon: 151.21, accM: 5 }, { seq: 3, lat: -33.87, lon: 151.21, accM: 5 })
    await h.tick()
    expect(rec.getSnapshot().signal).toBe('ready')

    expect(rec.start()).toBe(true)
    await h.flush()
    expect(h.native.state.calls).toContain(`startRecording:${ID}`)

    // Screen locked for 10 minutes: JS sleeps (and its performance clock fell 4 s behind), the service records.
    for (let s = 1; s <= 600; s++) h.native.state.fixes.push(fixAt(s))
    h.native.state.nowMs = 600_000
    h.perf.t += 596_000
    wall += 600_000
    await h.resume()
    const live = rec.getSnapshot().live
    expect(live?.elapsedMs).toBe(600_000)
    expect(live?.distanceM ?? 0).toBeGreaterThan(1760)
    expect(live?.distanceM ?? 0).toBeLessThan(1820)
    expect(live?.completedSplits).toHaveLength(1)

    // Already delivered fixes are not delivered twice.
    const pointsBefore = rec.getSnapshot().points.length
    await h.tick()
    expect(rec.getSnapshot().points.length).toBe(pointsBefore)

    h.native.state.fixes.push(fixAt(601), fixAt(602))
    h.native.state.nowMs = 602_500
    await rec.catchUp()
    const done = rec.finish()
    expect(done?.trace.fixes).toHaveLength(602)
    expect(done?.trace).toMatchObject({ platform: 'android', provider: 'fused' })
    expect(done?.processed.summary.elapsedMs).toBe(602_500)
    await h.flush()
    expect(h.native.state.calls).toContain('stopRecording')
    expect(h.native.state.file.has(ID)).toBe(true)

    await rec.complete()
    expect(h.native.state.calls).toContain(`clearSession:${ID}`)
    expect(h.native.state.file.has(ID)).toBe(false)
  })

  it('reports a failed start and shuts down cleanly on sign-out', async () => {
    const h = harness()
    const errors: string[] = []
    h.native.plugin.startPreview = async () => { throw new Error('PERMISSION') }
    h.deps.location.start(() => {}, kind => errors.push(kind))
    await h.flush()
    expect(errors).toEqual(['denied'])
    h.deps.hooks.onRecordingStart?.({ sessionId: ID, startedAtWall: 0, elapsedMs: 0, lastFixTMs: -1, resumed: false })
    await h.deps.shutdown()
    expect(h.native.state.calls).toContain(`clearSession:${ID}`)
    expect(h.timers.size).toBe(0)
  })
})

describe('recovery', () => {
  it('finds a running session or one left on disk', async () => {
    const h = harness()
    expect(await findNativeRecording(h.native.plugin, await h.native.plugin.getStatus())).toBeNull()
    await h.native.plugin.startRecording({ sessionId: ID, startedAtWall: 5 })
    h.native.state.fixes.push(fixAt(1), fixAt(2), { lat: 1, lon: 1 })
    const running = await findNativeRecording(h.native.plugin, await h.native.plugin.getStatus())
    expect(running).toMatchObject({ running: true, sessionId: ID, startedAtWall: 5 })
    expect(running?.fixes.map(f => f.tMs)).toEqual([1000, 2000])
    await h.native.plugin.stopRecording()
    const left = await findNativeRecording(h.native.plugin, await h.native.plugin.getStatus())
    expect(left).toMatchObject({ running: false, sessionId: ID })
    expect(left?.fixes).toHaveLength(2)
  })

  it('merges the JS session with the service’s complete fixes', () => {
    const saved: SavedRecording = {
      meta: {
        id: ID, ownerId: 'u', startedAtWall: 5, timezone: 'Australia/Sydney', autoPause: false, paused: false, pauseStartMs: null,
        manualPauses: [{ startMs: 1000, endMs: 2000 }], interruptions: [], hiddenStartMs: null, chunkCount: 1, lastTMs: 2000, savedAtWall: 0,
      },
      fixes: [{ tMs: 1000, lat: 1, lon: 1 }, { tMs: 2000, lat: 1, lon: 1 }],
      nextChunk: 1,
    }
    const native = {
      running: false, sessionId: ID, startedAtWall: 5,
      fixes: [{ tMs: 2000, lat: 2, lon: 2 }, { tMs: 3000, lat: 2, lon: 2 }], baro: [],
      hr: [{ tMs: 1000, value: 140 }, { tMs: 3000, value: 150 }],
    }
    const merged = mergeNativeRecording({ ...saved, heartRate: [{ tMs: 1000, value: 138 }] }, native, { ownerId: 'u', timezone: 'UTC', nowWall: 9 })
    expect(merged.fixes.map(f => [f.tMs, f.lat])).toEqual([[1000, 1], [2000, 2], [3000, 2]])
    expect(merged.meta).toMatchObject({ autoPause: false, manualPauses: [{ startMs: 1000, endMs: 2000 }], lastTMs: 3000, timezone: 'Australia/Sydney' })
    // Native HR fills gaps and is kept through recovery.
    expect(merged.heartRate).toEqual([{ tMs: 1000, value: 140 }, { tMs: 3000, value: 150 }])

    const rebuilt = mergeNativeRecording(null, native, { ownerId: 'u', timezone: 'UTC', nowWall: 9 })
    expect(rebuilt.meta).toMatchObject({ id: ID, ownerId: 'u', startedAtWall: 5, timezone: 'UTC', autoPause: true, lastTMs: 3000, savedAtWall: 9 })
    expect(rebuilt.meta.activityType).toBe('run')
    const walk = mergeNativeRecording(
      { ...saved, meta: { ...saved.meta, activityType: 'walk' } },
      native,
      { ownerId: 'u', timezone: 'UTC', nowWall: 9 },
    )
    expect(walk.meta.activityType).toBe('walk')
    const other = mergeNativeRecording({ ...saved, meta: { ...saved.meta, id: 'different' } }, native, { ownerId: 'u', timezone: 'UTC', nowWall: 9 })
    expect(other.meta.id).toBe(ID)
    expect(other.fixes).toHaveLength(2)
  })

  it('keeps the poll interval at about once a second', () => {
    expect(POLL_MS).toBe(1000)
  })
})

// ─── M6: barometer and Location switch ────────────────────────────────────────

/** Pressure for an altitude change (inverse of the ISA formula around 1013.25 hPa). */
const hPaAt = (altM: number) => 1013.25 * (1 - altM / 44330) ** 5.255

describe('barometer (M6)', () => {
  it('converts pressure to altitude relative to the first sample', () => {
    const rel = baroToRelativeAltitude([{ tMs: 2000, hPa: hPaAt(10) }, { tMs: 1000, hPa: hPaAt(0) }, { tMs: 3000, hPa: 5000 }])
    expect(rel.map(r => r.tMs)).toEqual([1000, 2000])
    expect(rel[0].value).toBe(0)
    expect(rel[1].value).toBeCloseTo(10, 0)
  })

  it('polls barometer samples with the fixes and gives them to the recorder at Finish', async () => {
    const h = harness()
    const rec = createRecorder({
      ownerId: 'u', location: h.deps.location, wakeLock: h.deps.wakeLock, visibility: h.deps.visibility,
      persistence: { saveMeta: async () => {}, appendChunk: async () => {}, clear: () => h.deps.clearNative() },
      now: h.deps.now, wall: () => Date.UTC(2026, 11, 26, 19, 30), newId: () => ID, timezone: () => 'Australia/Sydney', every: () => () => {},
      platform: 'android', provider: h.deps.provider, backgroundRecording: true, hooks: h.deps.hooks, sensors: h.deps.sensors,
    })
    rec.warmUp()
    h.native.state.preview.push({ seq: 1, lat: -33.87, lon: 151.21, accM: 5 }, { seq: 2, lat: -33.87, lon: 151.21, accM: 5 }, { seq: 3, lat: -33.87, lon: 151.21, accM: 5 })
    await h.tick()
    expect(rec.start()).toBe(true)
    await h.flush()
    // 5 minutes up a 30 m climb, sampled every second.
    for (let t = 0; t <= 300; t++) {
      h.native.state.fixes.push(fixAt(t))
      h.native.state.baro.push({ tMs: t * 1000, hPa: hPaAt((30 * t) / 300) })
    }
    h.native.state.nowMs = 300_000
    h.perf.t += 300_000
    await h.tick()
    await rec.catchUp()
    const result = rec.finish()
    expect(result?.trace.baroRelAltM?.length).toBe(301)
    expect(result?.processed.summary.elevationSource).toBe('baro')
    expect(result?.processed.summary.elevationGainM ?? 0).toBeGreaterThan(25)
    expect(h.deps.sensors().baroRelAltM).toHaveLength(301)
    await h.deps.clearNative()
    expect(h.deps.sensors()).toEqual({})
  })

  it('adopts barometer samples saved with a recovered session', async () => {
    const h = harness()
    h.native.state.file.set(ID, [fixAt(0), fixAt(1)])
    h.native.state.baroFile.set(ID, [{ tMs: 0, hPa: hPaAt(0) }, { tMs: 1000, hPa: hPaAt(2) }])
    h.native.state.hrFile.set(ID, [{ tMs: 0, bpm: 140 }, { tMs: 1000, bpm: 150 }])
    const found = await findNativeRecording(h.native.plugin, await h.native.plugin.getStatus())
    expect(found?.baro).toHaveLength(2)
    expect(found?.hr).toEqual([{ tMs: 0, value: 140 }, { tMs: 1000, value: 150 }])
    h.deps.adoptSensors(found?.sessionId ?? '', found?.baro ?? [])
    expect(h.deps.sensors().baroRelAltM?.[1].value).toBeCloseTo(2, 0)
    // Samples for another session are ignored.
    h.deps.adoptSensors('other-session', [{ tMs: 5000, hPa: hPaAt(50) }])
    expect(h.deps.sensors().baroRelAltM).toHaveLength(2)
  })
})

describe('Location switched off (M6)', () => {
  it('reports the off error while the system switch is off', async () => {
    const h = harness()
    const errors: string[] = []
    const stop = h.deps.location.start(() => {}, kind => errors.push(kind))
    await h.flush()
    h.native.state.locationEnabled = false
    await h.tick()
    expect(errors).toEqual(['off'])
    h.native.state.locationEnabled = true
    await h.tick()
    expect(errors).toEqual(['off'])
    stop()
  })
})
