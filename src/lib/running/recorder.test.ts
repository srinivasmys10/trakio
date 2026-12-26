import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRecorder, type LocationErrorKind, type LocationFix, type Recorder, type RecorderDeps, type WakeLockStatus } from './recorder'
import { buildRecordedRun, canSaveRecording } from './recordedRun'
import { offsetLatLon } from './geo'
import { processTrack } from './trackProcessing'
import { streamToRawTrace } from './streamCodec'
import { appendRecordingChunk, clearSavedRecording, hasSavedRecording, loadSavedRecording, saveRecordingMeta } from '../offline/recordingStore'
import { resetOfflineStorageForTests } from '../offline/storage'

const OWNER = 'user-1'
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'

interface Fake {
  deps: RecorderDeps
  mono: { t: number }
  wall: { t: number }
  emitFix: (fix: LocationFix) => void
  emitError: (kind: LocationErrorKind) => void
  setHidden: (hidden: boolean) => void
  tick: () => void
  locationRunning: () => boolean
  wakeLock: { acquired: number; released: number; status: WakeLockStatus | null }
}

function fake(): Fake {
  const mono = { t: 10_000 }
  const wall = { t: Date.UTC(2026, 11, 26, 19, 30, 0) }
  let onFix: ((f: readonly LocationFix[]) => void) | null = null
  let onError: ((k: LocationErrorKind) => void) | null = null
  let visibility: ((h: boolean) => void) | null = null
  let hidden = false
  const timers = new Set<() => void>()
  const wakeLock = { acquired: 0, released: 0, status: null as WakeLockStatus | null }
  const deps: RecorderDeps = {
    ownerId: OWNER,
    location: {
      start: (fix, error) => {
        onFix = fix
        onError = error
        return () => { onFix = null; onError = null }
      },
    },
    wakeLock: {
      acquire: (cb) => { wakeLock.acquired++; wakeLock.status = 'held'; cb('held') },
      release: () => { wakeLock.released++ },
    },
    visibility: {
      isHidden: () => hidden,
      subscribe: (cb) => { visibility = cb; return () => { visibility = null } },
    },
    persistence: {
      saveMeta: saveRecordingMeta,
      appendChunk: (sessionId, index, fixes) => appendRecordingChunk(OWNER, sessionId, index, fixes),
      clear: () => clearSavedRecording(OWNER),
    },
    now: () => mono.t,
    wall: () => wall.t,
    newId: () => ID,
    timezone: () => 'Australia/Sydney',
    every: (_ms, fn) => { timers.add(fn); return () => { timers.delete(fn) } },
  }
  return {
    deps, mono, wall, wakeLock,
    emitFix: (f) => onFix?.([f]),
    emitError: (k) => onError?.(k),
    setHidden: (h) => { hidden = h; visibility?.(h) },
    tick: () => { for (const fn of [...timers]) fn() },
    locationRunning: () => onFix !== null,
  }
}

/** Runs north at `speed` m/s for `seconds`, one fix per second, advancing both clocks. */
function run(f: Fake, seconds: number, speed = 3, startNorth = 0, accM = 5): number {
  let north = startNorth
  for (let s = 0; s < seconds; s++) {
    f.mono.t += 1000
    f.wall.t += 1000
    north += speed
    const [lat, lon] = offsetLatLon(-33.87, 151.21, north, 0)
    f.emitFix({ lat, lon, accM, speedMps: speed, wallMs: f.wall.t })
  }
  return north
}

function wait(f: Fake, seconds: number) {
  f.mono.t += seconds * 1000
  f.wall.t += seconds * 1000
}

let f: Fake
let rec: Recorder
const created: Recorder[] = []

/** Every recorder made in a test, so pending writes finish before the next test's storage is set up. */
function makeRecorder(deps: RecorderDeps): Recorder {
  const r = createRecorder(deps)
  created.push(r)
  return r
}

beforeEach(() => {
  resetOfflineStorageForTests()
  f = fake()
  rec = makeRecorder(f.deps)
})

afterEach(async () => {
  for (const r of created.splice(0)) {
    await r.flushed()
    r.dispose()
  }
})

describe('warm-up', () => {
  it('reports GPS status before Start and turns GPS off when left', () => {
    rec.warmUp()
    expect(rec.getSnapshot()).toMatchObject({ phase: 'warming', signal: 'searching', accuracyM: null })
    f.emitFix({ lat: -33.87, lon: 151.21, accM: 40 })
    expect(rec.getSnapshot()).toMatchObject({ signal: 'weak', accuracyM: 40 })
    run(f, 3, 0, 0, 6)
    expect(rec.getSnapshot().signal).toBe('ready')
    rec.stopWarmUp()
    expect(rec.getSnapshot().phase).toBe('idle')
    expect(f.locationRunning()).toBe(false)
  })

  it('blocks Start on approximate location or denied permission', () => {
    rec.warmUp()
    f.emitFix({ lat: -33.87, lon: 151.21, accM: 2500 })
    expect(rec.getSnapshot().approximate).toBe(true)
    expect(rec.start()).toBe(false)

    const g = fake()
    const r2 = makeRecorder(g.deps)
    r2.warmUp()
    g.emitError('denied')
    expect(r2.getSnapshot().locationError).toBe('denied')
    expect(r2.start()).toBe(false)
    expect(g.locationRunning()).toBe(false)
  })

  it('exposes the latest fix for the live map during warm-up and recording', () => {
    expect(rec.getSnapshot().lastFix).toBeNull()
    rec.warmUp()
    f.emitFix({ lat: -33.87, lon: 151.21, accM: 5 })
    expect(rec.getSnapshot().lastFix).toEqual({ lat: -33.87, lon: 151.21 })
    expect(rec.start()).toBe(true)
    run(f, 1, 3, 0)
    const liveFix = rec.getSnapshot().lastFix
    expect(liveFix?.lat ?? -33.87).toBeGreaterThan(-33.87)
    expect(liveFix?.lon ?? 151.21).toBeCloseTo(151.21, 4)
  })

  it('clears a transient error when fixes return', () => {
    rec.warmUp()
    f.emitError('timeout')
    expect(rec.getSnapshot().locationError).toBe('timeout')
    run(f, 1)
    expect(rec.getSnapshot().locationError).toBeNull()
  })
})

describe('recording', () => {
  it('records heart rate from a strap into the run (M13)', () => {
    rec.addHeartRate(150)
    rec.warmUp()
    expect(rec.start()).toBe(true)
    let north = 0
    for (let i = 0; i < 120; i++) {
      north = run(f, 1, 3, north)
      rec.addHeartRate(140 + (i % 10))
    }
    rec.refresh()
    expect(rec.getSnapshot().heartRateBpm).toBe(149)
    rec.addHeartRate(400)
    const result = rec.finish()
    expect(result?.trace.heartRateBpm?.length).toBe(120)
    expect(result?.processed.summary.avgHeartRateBpm).toBeCloseTo(144.5, 0)
  })

  it('records distance, splits and announcements, holding the wake lock', () => {
    rec.warmUp()
    expect(rec.start()).toBe(true)
    expect(f.wakeLock.acquired).toBe(1)
    expect(rec.getSnapshot()).toMatchObject({ phase: 'recording', sessionId: ID, wakeLock: 'held', announcement: { text: 'Recording started' } })
    run(f, 400, 3)
    const s = rec.getSnapshot()
    expect(s.live?.distanceM ?? 0).toBeGreaterThan(1150)
    expect(s.live?.distanceM ?? 0).toBeLessThan(1220)
    expect(s.live?.completedSplits).toHaveLength(1)
    expect(s.announcement?.text).toMatch(/^Kilometre 1 complete\. 5 minutes 3\d seconds per kilometre$/)
    expect(s.points.length).toBeGreaterThan(300)
  })

  it('excludes manual pauses from moving time and ignores movement while paused', () => {
    rec.start()
    let north = run(f, 100, 3)
    rec.pause()
    expect(rec.getSnapshot()).toMatchObject({ phase: 'paused', announcement: { text: 'Paused' } })
    north = run(f, 60, 3, north)
    rec.resume()
    expect(rec.getSnapshot().announcement?.text).toBe('Resumed')
    run(f, 100, 3, north)
    const live = rec.getSnapshot().live
    expect(live?.elapsedMs).toBe(260_000)
    expect(Math.abs((live?.movingMs ?? 0) - 200_000)).toBeLessThan(3000)
    // ~600 m run, the 180 m covered while paused not counted.
    expect(live?.distanceM ?? 0).toBeGreaterThan(560)
    expect(live?.distanceM ?? 0).toBeLessThan(620)
  })

  it('marks a hidden page as a gap, never as distance, and re-acquires the wake lock', () => {
    rec.start()
    const north = run(f, 60, 3)
    f.setHidden(true)
    wait(f, 45) // runner keeps going ~135 m with the screen off; no fixes arrive
    f.setHidden(false)
    expect(f.wakeLock.acquired).toBe(2)
    run(f, 60, 3, north + 135)
    const s = rec.getSnapshot()
    expect(s.interruptions).toBe(1)
    expect(s.live?.distanceM ?? 0).toBeLessThan(380)
    const done = rec.finish()
    expect(done?.processed.gaps.some(g => g.reason === 'hidden_tab')).toBe(true)
    expect(done?.trace.interruptions).toEqual([{ startMs: 60_000, endMs: 105_000, reason: 'hidden_tab' }])
  })

  it('finishes into a saveable activity whose stream re-processes to the same distance', () => {
    rec.start()
    run(f, 300, 3)
    rec.pause()
    wait(f, 20)
    const done = rec.finish()
    if (!done) throw new Error('expected a result')
    expect(rec.getSnapshot()).toMatchObject({ phase: 'finished', announcement: { text: 'Run finished' } })
    expect(f.locationRunning()).toBe(false)
    expect(f.wakeLock.released).toBeGreaterThan(0)
    expect(done.trace.manualPauses).toEqual([{ startMs: 300_000, endMs: 320_000 }])
    expect(canSaveRecording(done)).toBe(true)

    const built = buildRecordedRun(done, { notes: ' Easy ', rpe: 4 }, Date.UTC(2026, 11, 26, 20, 0))
    if (!built.ok) throw new Error(built.reason)
    expect(built.activity).toMatchObject({
      id: ID, title: 'Morning Run', notes: 'Easy', rpe: 4, source: 'phone', recordingPlatform: 'web',
      localDate: '2026-12-27', timezone: 'Australia/Sydney', hasRoute: true, elapsedS: 320,
    })
    expect(built.stream?.meta).toMatchObject({ platform: 'web', provider: 'browser' })
    if (!built.stream) throw new Error('expected a stream')
    const replayed = processTrack(streamToRawTrace(built.stream))
    expect(Math.abs(replayed.summary.distanceM - done.processed.summary.distanceM)).toBeLessThan(1)
  })

  it('reports runs with nothing to save', () => {
    rec.start()
    wait(f, 0.5)
    const done = rec.finish()
    if (!done) throw new Error('expected a result')
    expect(canSaveRecording(done)).toBe(false)
    expect(buildRecordedRun(done, {}).ok).toBe(false)
  })

  it('saves a time-only run when GPS never fixed', () => {
    rec.start()
    wait(f, 120)
    const done = rec.finish()
    if (!done) throw new Error('expected a result')
    const built = buildRecordedRun(done, { title: 'Treadmill' })
    expect(built.ok).toBe(true)
    if (built.ok) {
      expect(built.activity).toMatchObject({ title: 'Treadmill', hasRoute: false, distanceM: 0, elapsedS: 120 })
      expect(built.stream).toBeNull()
    }
  })

  it('records and saves a walk with a walk default title', () => {
    expect(rec.start({ activityType: 'walk' })).toBe(true)
    expect(rec.getSnapshot().activityType).toBe('walk')
    run(f, 60, 1.4)
    const done = rec.finish()
    if (!done) throw new Error('expected a result')
    expect(done.activityType).toBe('walk')
    const built = buildRecordedRun(done, {})
    expect(built.ok).toBe(true)
    if (built.ok) {
      expect(built.activity).toMatchObject({ activityType: 'walk', title: 'Morning Walk' })
    }
  })
})

describe('persistence and recovery', () => {
  it('persists while recording and recovers after a reload, counting the closed time as a gap', async () => {
    rec.start()
    const north = run(f, 200, 3)
    await rec.flushed()
    const saved = await loadSavedRecording(OWNER)
    expect(saved?.meta).toMatchObject({ id: ID, ownerId: OWNER, paused: false, timezone: 'Australia/Sydney' })
    expect(saved?.fixes.length).toBe(200)
    const distanceBefore = rec.getSnapshot().live?.distanceM ?? 0

    // The tab dies; the page is reopened 90 s later with a fresh monotonic clock.
    rec.dispose()
    wait(f, 90)
    f.mono.t = 5_000
    const reopened = makeRecorder(f.deps)
    const found = await loadSavedRecording(OWNER)
    if (!found) throw new Error('expected a saved recording')
    reopened.restore(found, { resume: true })
    const s = reopened.getSnapshot()
    expect(s).toMatchObject({ phase: 'recording', recovered: true })
    expect(s.live?.elapsedMs).toBe(290_000)
    expect(Math.abs((s.live?.distanceM ?? 0) - distanceBefore)).toBeLessThan(1)

    run(f, 60, 3, north + 270)
    const done = reopened.finish()
    const killed = done?.processed.gaps.find(gap => gap.reason === 'process_killed')
    expect(killed).toMatchObject({ startMs: 200_000 })
    expect((done?.processed.summary.elapsedMs ?? 0) - (done?.processed.summary.movingMs ?? 0)).toBeGreaterThanOrEqual(89_000)
  })

  it('can finish a recovered run at its last saved point instead', async () => {
    rec.start()
    run(f, 120, 3)
    rec.pause()
    await rec.flushed()
    rec.dispose()
    wait(f, 3600)
    const reopened = makeRecorder(f.deps)
    const found = await loadSavedRecording(OWNER)
    if (!found) throw new Error('expected a saved recording')
    expect(found.meta.paused).toBe(true)
    const done = reopened.restore(found, { resume: false })
    expect(reopened.getSnapshot().phase).toBe('finished')
    expect(done?.processed.summary.elapsedMs).toBe(120_000)
    expect(f.locationRunning()).toBe(false)
  })

  it('keeps a walk type through persistence and recovery', async () => {
    rec.start({ activityType: 'walk' })
    run(f, 60, 2)
    await rec.flushed()
    const found = await loadSavedRecording(OWNER)
    expect(found?.meta.activityType).toBe('walk')
    rec.dispose()
    const reopened = makeRecorder(f.deps)
    if (!found) throw new Error('expected a saved recording')
    const done = reopened.restore(found, { resume: false })
    expect(reopened.getSnapshot().activityType).toBe('walk')
    expect(done?.activityType).toBe('walk')
    const built = done ? buildRecordedRun(done, {}) : null
    expect(built?.ok && built.activity).toMatchObject({ activityType: 'walk', title: 'Morning Walk' })
  })

  it('forgets the recording once saved or discarded', async () => {
    rec.start()
    run(f, 10)
    await rec.flushed()
    expect(await hasSavedRecording(OWNER)).toBe(true)
    rec.finish()
    await rec.complete()
    expect(await hasSavedRecording(OWNER)).toBe(false)
    expect(rec.getSnapshot().phase).toBe('idle')

    rec.start()
    run(f, 10)
    await rec.discard()
    expect(await hasSavedRecording(OWNER)).toBe(false)
    expect(f.locationRunning()).toBe(false)
  })

  it('does not write anything after being disposed (sign-out)', async () => {
    rec.start()
    run(f, 3)
    rec.dispose()
    await clearSavedRecording(OWNER)
    run(f, 20)
    await rec.flushed()
    expect(await hasSavedRecording(OWNER)).toBe(false)
  })

  it('keeps chunks in order and survives a chunk written without its metadata', async () => {
    await saveRecordingMeta({
      id: ID, ownerId: OWNER, startedAtWall: 0, timezone: 'UTC', autoPause: true, paused: false, pauseStartMs: null,
      manualPauses: [], interruptions: [], hiddenStartMs: null, chunkCount: 1, lastTMs: 2000, savedAtWall: 0,
    })
    await appendRecordingChunk(OWNER, ID, 1, [{ tMs: 3000, lat: 1, lon: 1 }])
    await appendRecordingChunk(OWNER, ID, 0, [{ tMs: 1000, lat: 1, lon: 1 }, { tMs: 2000, lat: 1, lon: 1 }])
    const saved = await loadSavedRecording(OWNER)
    expect(saved?.fixes.map(x => x.tMs)).toEqual([1000, 2000, 3000])
    expect(saved?.nextChunk).toBe(2)
    expect(await loadSavedRecording('someone-else')).toBeNull()
  })
})

describe('native sources (source-timestamped batches)', () => {
  function nativeFake() {
    const g = fake()
    let deliver: ((fixes: readonly LocationFix[]) => void) | null = null
    const calls: string[] = []
    const queued: LocationFix[] = []
    const deps: RecorderDeps = {
      ...g.deps,
      location: {
        start: (onFixes) => { deliver = onFixes; return () => { deliver = null } },
        sync: async () => { calls.push('sync'); if (queued.length) deliver?.(queued.splice(0)) },
      },
      platform: 'android',
      provider: () => 'fused',
      backgroundRecording: true,
      hooks: {
        onRecordingStart: (info) => { calls.push(`start:${info.sessionId}:${info.resumed}:${info.lastFixTMs}`) },
        onRecordingFinish: () => calls.push('finish'),
      },
    }
    return { g, deps, calls, queued, deliver: (fixes: LocationFix[]) => deliver?.(fixes) }
  }

  function track(fromS: number, toS: number, speed = 3): LocationFix[] {
    const out: LocationFix[] = []
    for (let s = fromS; s < toS; s++) {
      const [lat, lon] = offsetLatLon(-33.87, 151.21, (s + 1) * speed, 0)
      out.push({ tMs: (s + 1) * 1000, lat, lon, accM: 5, speedMps: speed })
    }
    return out
  }

  it('uses the source time for a late batch, as after the WebView slept with the screen locked', () => {
    const n = nativeFake()
    const r = makeRecorder(n.deps)
    let emits = 0
    r.subscribe(() => { emits++ })
    r.start()
    expect(n.calls).toEqual([`start:${ID}:false:-1`])
    expect(r.getSnapshot()).toMatchObject({ platform: 'android', backgroundRecording: true })
    // Five minutes pass with no JS running, then everything arrives at once.
    wait(n.g, 300)
    emits = 0
    n.deliver(track(0, 300))
    expect(emits).toBe(1)
    const live = r.getSnapshot().live
    expect(live?.elapsedMs).toBe(300_000)
    expect(live?.distanceM ?? 0).toBeGreaterThan(870)
    expect(live?.distanceM ?? 0).toBeLessThan(910)
    expect(live?.movingMs ?? 0).toBeGreaterThan(295_000)
    expect(r.getSnapshot().interruptions).toBe(0)
  })

  it('catches up before finishing and records the platform and provider', async () => {
    const n = nativeFake()
    const r = makeRecorder(n.deps)
    r.start()
    wait(n.g, 120)
    n.deliver(track(0, 100))
    n.queued.push(...track(100, 120))
    await r.catchUp()
    const done = r.finish()
    expect(n.calls).toEqual([`start:${ID}:false:-1`, 'sync', 'finish'])
    expect(done?.trace).toMatchObject({ platform: 'android', provider: 'fused' })
    expect(done?.trace.fixes).toHaveLength(120)
    const built = done ? buildRecordedRun(done, {}) : null
    expect(built?.ok && built.activity.recordingPlatform).toBe('android')
    expect(built?.ok && built.stream?.meta).toMatchObject({ platform: 'android', provider: 'fused' })
  })

  it('tells the native side when a recovered run resumes, with the last fix it already has', async () => {
    const n = nativeFake()
    const r = makeRecorder(n.deps)
    r.start()
    wait(n.g, 60)
    n.deliver(track(0, 60))
    await r.flushed()
    r.dispose()
    const saved = await loadSavedRecording(OWNER)
    if (!saved) throw new Error('expected a saved recording')
    const r2 = makeRecorder(n.deps)
    r2.restore({ ...saved, fixes: track(0, 90).map(f => ({ ...f, tMs: f.tMs ?? 0 })) }, { resume: true })
    expect(n.calls[n.calls.length - 1]).toBe(`start:${ID}:true:90000`)
  })
})
