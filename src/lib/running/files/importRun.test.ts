import { describe, expect, it } from 'vitest'
import { buildRunActivity, type RunActivity } from '../activityRecord'
import { syntheticRun } from '../__fixtures__/syntheticTraces'
import { base64ToBytes, buildActivityStream, streamToRawTrace } from '../streamCodec'
import { processTrack } from '../trackProcessing'
import type { RawTrace } from '../trackTypes'
import { exportRun } from './exportRun'
import { ImportError } from './importTypes'
import { decodeImportFile, findDuplicateRun, importSourceUid, MAX_IMPORT_BYTES, prepareImport, type ExistingRun } from './importRun'
import { GARMIN_CYCLING, GARMIN_FOOTPOD_NO_GPS, GARMIN_RUN_GPS_HR, SDK_ACTIVITY_SHORT } from './__fixtures__/realFitFiles'

const ID = '9b2c1f4e-1d2a-4c3b-8e5f-6a7b8c9d0e1f'
const ID_2 = '9b2c1f4e-1d2a-4c3b-8e5f-6a7b8c9d0e20'
const START = Date.parse('2026-12-26T19:30:00.000Z')
const OPTIONS = { id: ID, timezone: 'Australia/Sydney', nowMs: START }
const enc = (s: string) => new TextEncoder().encode(s)

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const transform = new CompressionStream('gzip')
  const writer = transform.writable.getWriter()
  void writer.write(bytes as Uint8Array<ArrayBuffer>).then(() => writer.close())
  const reader = transform.readable.getReader()
  const chunks: number[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(...value)
  }
  return new Uint8Array(chunks)
}

function phoneRun(trace: RawTrace): { activity: RunActivity; stream: ReturnType<typeof buildActivityStream> } {
  const processed = processTrack(trace)
  return {
    activity: buildRunActivity({ id: ID_2, startedAtMs: START, timezone: 'Australia/Sydney', processed, source: 'phone', recordingPlatform: 'android', nowMs: START }),
    stream: buildActivityStream(trace, processed, { source: 'phone', platform: 'android', provider: 'fused' }),
  }
}

function gpx(body: string, extra = ''): string {
  return `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"${extra}>${body}</gpx>`
}

function trkpts(n: number, opts: { from?: number; stepS?: number; time?: boolean } = {}): string {
  const from = opts.from ?? START
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    const t = new Date(from + i * (opts.stepS ?? 1) * 1000).toISOString()
    out.push(`<trkpt lat="${(-33.9 + i * 0.00002).toFixed(6)}" lon="151.2"><ele>20</ele>${opts.time === false ? '' : `<time>${t}</time>`}</trkpt>`)
  }
  return out.join('')
}

async function rejects(promise: Promise<unknown>, message: RegExp) {
  await expect(promise).rejects.toBeInstanceOf(ImportError)
  await expect(promise).rejects.toThrow(message)
}

// ─── Round trips: Trakio → file → Trakio ──────────────────────────────────────

describe('export → import round trip', () => {
  const { trace } = syntheticRun({ seed: 21, distanceKm: 5.2, heartRateBpm: 152, manualPauses: [{ fromS: 900, toS: 960 }], dropouts: [{ fromS: 1400, toS: 1425 }] })
  const original = phoneRun({ ...trace, cadenceSpm: trace.fixes.map(f => ({ tMs: f.tMs, value: 172 })) })

  it('TCX keeps distance, laps, time and heart rate', async () => {
    const file = exportRun(original.activity, original.stream, 'tcx')
    const back = (await prepareImport(file.fileName, enc(file.text), OPTIONS)).activity
    expect(back.source).toBe('file_import')
    expect(Math.abs(back.distanceM - original.activity.distanceM)).toBeLessThanOrEqual(2)
    expect(back.splits).toHaveLength(original.activity.splits.length)
    back.splits.forEach((s, i) => {
      expect(Math.abs(s.endMs - original.activity.splits[i].endMs)).toBeLessThanOrEqual(2000)
    })
    expect(Math.abs(back.elapsedS - original.activity.elapsedS)).toBeLessThanOrEqual(2)
    expect(Math.abs(back.movingS - original.activity.movingS)).toBeLessThanOrEqual(15)
    expect(Math.abs((back.avgHeartRateBpm ?? 0) - (original.activity.avgHeartRateBpm ?? 0))).toBeLessThanOrEqual(1)
    expect(Math.abs((back.avgCadenceSpm ?? 0) - 172)).toBeLessThanOrEqual(2)
    expect(back.hasRoute).toBe(true)
    expect(back.startedAt).toBe(original.activity.startedAt)
  })

  it('GPX keeps the route, time and heart rate; distance is re-measured within 3%', async () => {
    const file = exportRun(original.activity, original.stream, 'gpx')
    const back = (await prepareImport(file.fileName, enc(file.text), OPTIONS)).activity
    expect(Math.abs(back.distanceM - original.activity.distanceM) / original.activity.distanceM).toBeLessThan(0.03)
    expect(Math.abs(back.elapsedS - original.activity.elapsedS)).toBeLessThanOrEqual(2)
    expect(Math.abs((back.avgHeartRateBpm ?? 0) - (original.activity.avgHeartRateBpm ?? 0))).toBeLessThanOrEqual(1)
    expect(back.splits.length).toBe(original.activity.splits.length)
  })

  it('re-processing a saved import gives the same numbers (detail page = saved summary)', async () => {
    const file = exportRun(original.activity, original.stream, 'tcx')
    const preview = await prepareImport(file.fileName, enc(file.text), OPTIONS)
    expect(preview.stream?.meta.platform).toBe('import')
    const again = processTrack(streamToRawTrace(preview.stream!))
    expect(Math.abs(again.summary.distanceM - preview.activity.distanceM)).toBeLessThanOrEqual(1)
  })
})

// ─── Real watch files ─────────────────────────────────────────────────────────

describe('real FIT files', () => {
  it('matches the Garmin watch’s own distance and heart rate for a GPS run', async () => {
    const p = await prepareImport('run.fit', base64ToBytes(GARMIN_RUN_GPS_HR), OPTIONS)
    expect(p.format).toBe('fit')
    expect(p.activity.distanceM).toBe(4835) // watch: 4835.38 m
    expect(p.activity.elapsedS).toBe(2625)
    expect(p.activity.avgHeartRateBpm).toBeCloseTo(148, 0)
    expect(p.activity.maxHeartRateBpm).toBe(171)
    expect(p.activity.caloriesKcal).toBe(336)
    expect(p.activity.hasRoute).toBe(true)
    expect(p.activity.splits.map(s => s.isPartial)).toEqual([false, false, false, false, true])
    expect(p.activity.startedAt).toBe('2013-02-06T12:11:14.000Z')
    expect(p.messages).toEqual([])
  })

  it('uses the file’s distance and timer for a foot-pod run without GPS', async () => {
    const p = await prepareImport('pod.fit', base64ToBytes(GARMIN_FOOTPOD_NO_GPS), OPTIONS)
    expect(p.activity.hasRoute).toBe(false)
    expect(p.activity.distanceM).toBe(10249)
    expect(p.activity.movingS).toBe(3773)
    expect(p.activity.elapsedS).toBe(3883)
    expect(p.activity.avgCadenceSpm).toBeGreaterThan(170) // 88 per foot → steps per minute
    expect(p.activity.avgHeartRateBpm).toBeGreaterThan(160)
    expect(p.activity.splits).toEqual([])
    expect(p.stream?.channels.heart_rate?.values.length).toBeGreaterThan(100)
    expect(p.messages.join(' ')).toMatch(/no GPS route/)
  })

  it('rejects a cycling ride', async () => {
    await rejects(prepareImport('ride.fit', base64ToBytes(GARMIN_CYCLING), OPTIONS), /cycling activity, not a run/)
  })

  it('reads a tiny SDK example file', async () => {
    const p = await prepareImport('short.fit', base64ToBytes(SDK_ACTIVITY_SHORT), OPTIONS)
    expect(p.activity.elapsedS).toBe(14)
    expect(p.activity.distanceM).toBe(6)
  })

  it('rejects a damaged FIT file', async () => {
    const bytes = base64ToBytes(GARMIN_RUN_GPS_HR).slice(0, 40)
    await expect(prepareImport('bad.fit', bytes, OPTIONS)).rejects.toBeInstanceOf(ImportError)
  })
})

// ─── GPX/TCX edge cases ───────────────────────────────────────────────────────

describe('GPX and TCX edge cases', () => {
  it('imports a plain GPX track (no accuracy, no speed) by straight-line distance', async () => {
    const p = await prepareImport('a.gpx', enc(gpx(`<trk><name>Lunch</name><type>running</type><trkseg>${trkpts(600)}</trkseg></trk>`)), OPTIONS)
    // 599 steps of ~2.22 m
    expect(p.activity.distanceM).toBeGreaterThan(1300)
    expect(p.activity.distanceM).toBeLessThan(1360)
    expect(p.activity.title).toBe('Lunch')
    expect(p.activity.movingTimeEstimated).toBe(false)
  })

  it('treats a segment break as a pause', async () => {
    const body = `<trk><trkseg>${trkpts(100)}</trkseg><trkseg>${trkpts(100, { from: START + 400_000 })}</trkseg></trk>`
    const p = await prepareImport('a.gpx', enc(gpx(body)), OPTIONS)
    expect(p.stream?.pauses.some(x => x.kind === 'manual' && x.endMs - x.startMs > 290_000)).toBe(true)
    expect(p.activity.movingS).toBeLessThan(220)
  })

  it('counts sparse "smart recording" points without treating them as lost signal', async () => {
    const p = await prepareImport('a.gpx', enc(gpx(`<trk><trkseg>${trkpts(120, { stepS: 15 })}</trkseg></trk>`)), OPTIONS)
    expect(p.stream?.gaps.filter(g => g.reason === 'signal')).toEqual([])
    expect(p.activity.distanceM).toBeGreaterThan(260)
  })

  it.each([
    ['a route only', gpx('<rte><rtept lat="1" lon="2"/></rte>'), /planned route/],
    ['no timestamps', gpx(`<trk><trkseg>${trkpts(10, { time: false })}</trkseg></trk>`), /no timestamps/],
    ['a bike ride', gpx(`<trk><type>cycling</type><trkseg>${trkpts(10)}</trkseg></trk>`), /not a run/],
    ['broken XML', '<gpx><trk>', /damaged/],
    ['a course TCX', '<TrainingCenterDatabase><Courses><Course/></Courses></TrainingCenterDatabase>', /planned course/],
    ['a biking TCX', '<TrainingCenterDatabase><Activities><Activity Sport="Biking"><Id>2026-01-01T00:00:00Z</Id></Activity></Activities></TrainingCenterDatabase>', /Biking activity, not a run/],
    ['something else', '{"type":"FeatureCollection"}', /GPX, TCX and FIT/],
  ])('rejects %s with a clear message', async (_: string, text: string, message: RegExp) => {
    await rejects(prepareImport('x', enc(text), OPTIONS), message)
  })

  it('imports the first run of a multi-track file and says so', async () => {
    const body = `<trk><type>running</type><trkseg>${trkpts(50)}</trkseg></trk><trk><trkseg>${trkpts(50, { from: START + 3_600_000 })}</trkseg></trk>`
    const p = await prepareImport('a.gpx', enc(gpx(body)), OPTIONS)
    expect(p.messages.join(' ')).toMatch(/had 2 runs; the first was imported/)
    expect(p.activity.elapsedS).toBeLessThan(60)
  })

  it('reads Garmin heart rate and cadence extensions from GPX (cadence per foot → steps/min)', async () => {
    const pts = Array.from({ length: 30 }, (_, i) => `<trkpt lat="${-33.9 + i * 0.00002}" lon="151.2"><time>${new Date(START + i * 1000).toISOString()}</time>`
      + '<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>150</gpxtpx:hr><gpxtpx:cad>86</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>').join('')
    const p = await prepareImport('a.gpx', enc(gpx(`<trk><trkseg>${pts}</trkseg></trk>`, ' xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"')), OPTIONS)
    expect(p.activity.avgHeartRateBpm).toBe(150)
    expect(p.activity.avgCadenceSpm).toBe(172)
  })
})

// ─── Files, limits and identity ───────────────────────────────────────────────

describe('file handling', () => {
  const sample = gpx(`<trk><trkseg>${trkpts(30)}</trkseg></trk>`)

  it('opens .gz files (Strava bulk export)', async () => {
    const p = await prepareImport('a.gpx.gz', await gzip(enc(sample)), OPTIONS)
    expect(p.format).toBe('gpx')
  })

  it('reports a damaged .gz file', async () => {
    const gz = await gzip(enc(sample))
    await rejects(decodeImportFile('a.gpx.gz', gz.slice(0, 20)), /damaged/)
  })

  it('detects the format from content, not the extension', async () => {
    expect((await decodeImportFile('activity.txt', enc(sample))).format).toBe('gpx')
    expect((await decodeImportFile('activity.gpx', base64ToBytes(SDK_ACTIVITY_SHORT))).format).toBe('fit')
  })

  it('detects GPX and TCX after a long XML prolog or leading comments', async () => {
    const comment = `<!-- ${'metadata '.repeat(1_000)} -->`
    const gpxText = `<?xml version="1.0"?>\n${comment}\n${sample}`
    expect(gpxText.indexOf('<gpx')).toBeGreaterThan(4096)
    expect((await decodeImportFile('activity.gpx', enc(gpxText))).format).toBe('gpx')
    const tcxText = `<?xml version="1.0"?>${comment}<TrainingCenterDatabase><Courses/></TrainingCenterDatabase>`
    expect((await decodeImportFile('activity.tcx', enc(tcxText))).format).toBe('tcx')
    const doctype = `<!DOCTYPE gpx [<!ENTITY x "${'a'.repeat(5_000)}">]>`
    expect((await decodeImportFile('activity.gpx', enc(`${doctype}${sample}`))).format).toBe('gpx')
  })

  it('refuses empty and oversized files', async () => {
    await rejects(decodeImportFile('a.gpx', new Uint8Array(0)), /empty/)
    await rejects(decodeImportFile('a.gpx', new Uint8Array(MAX_IMPORT_BYTES + 1)), /over 25 MB/)
  })

  it('identifies a file by its content, ignoring line endings', async () => {
    const lf = await importSourceUid(await decodeImportFile('a.gpx', enc(sample.replace(/></g, '>\n<'))))
    const crlf = await importSourceUid(await decodeImportFile('a.gpx', enc(sample.replace(/></g, '>\r\n<'))))
    expect(lf).toMatch(/^file:[0-9a-f]{64}$/)
    expect(crlf).toBe(lf)
    const other = await importSourceUid(await decodeImportFile('b.gpx', enc(sample.replace('lon="151.2"', 'lon="151.3"'))))
    expect(other).not.toBe(lf)
  })

  it('refuses runs over the 200 km / 24 h limits', async () => {
    const pts = `<trkpt lat="-33.9" lon="151.2"><time>${new Date(START).toISOString()}</time></trkpt>`
      + `<trkpt lat="-33.9" lon="151.2001"><time>${new Date(START + 25 * 3_600_000).toISOString()}</time></trkpt>`
    await rejects(prepareImport('a.gpx', enc(gpx(`<trk><trkseg>${pts}</trkseg></trk>`)), OPTIONS), /200 km or 24 hours/)
  })
})

describe('findDuplicateRun', () => {
  const base = async () => (await prepareImport('a.gpx', enc(gpx(`<trk><trkseg>${trkpts(600)}</trkseg></trk>`)), OPTIONS)).activity
  const existing = (over: Partial<ExistingRun>): ExistingRun => ({ id: 'x', title: 'Morning Run', startedAt: new Date(START).toISOString(), distanceM: 1330, movingS: 599, ...over })

  it('finds the same file by hash', async () => {
    const a = await base()
    expect(findDuplicateRun(a, [existing({ sourceUid: a.sourceUid, startedAt: '2001-01-01T00:00:00Z' })])?.kind).toBe('same_file')
  })

  it('finds the same run from another source: start within 2 min, similar distance and time', async () => {
    const a = await base()
    expect(findDuplicateRun(a, [existing({ startedAt: new Date(START + 90_000).toISOString(), distanceM: 1400, movingS: 610 })])?.kind).toBe('similar')
  })

  it('ignores runs that start later or are clearly different', async () => {
    const a = await base()
    expect(findDuplicateRun(a, [
      existing({ startedAt: new Date(START + 10 * 60_000).toISOString() }),
      existing({ distanceM: 5000 }),
      existing({ movingS: 2000 }),
    ])).toBeNull()
  })

  it('does not match a similar run when the activity start date is invalid', async () => {
    const a = await base()
    expect(findDuplicateRun({ ...a, startedAt: 'not-a-date' }, [existing({})])).toBeNull()
    expect(findDuplicateRun({ ...a, startedAt: 'not-a-date' }, [existing({ sourceUid: a.sourceUid })])?.kind).toBe('same_file')
  })
})
