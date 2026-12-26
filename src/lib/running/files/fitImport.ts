import { isValidLatLon } from '../geo'
import { finishImport, ImportError, NOT_RUNNING, toStepsPerMinute, type ImportedRun } from './importTypes'

// ─── FIT reader (lazy-loads fit-file-parser, MIT) ────────────────────────────
// Reads the first running session of a FIT activity file: GPS records,
// heart rate, cadence and the watch's timer stops (pauses). Positions are
// converted from semicircles to degrees by the library.

type Parsed = Awaited<ReturnType<import('fit-file-parser').default['parseAsync']>>
type Position = Parameters<typeof finishImport>[0]['positions'][number]

const ms = (d: Date | undefined): number | null => {
  const t = d instanceof Date ? d.getTime() : Number.NaN
  return Number.isFinite(t) ? t : null
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** True when the bytes carry the FIT header signature ".FIT" at offset 8. */
export function looksLikeFit(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && bytes[8] === 0x2e && bytes[9] === 0x46 && bytes[10] === 0x49 && bytes[11] === 0x54
}

export async function parseFit(bytes: Uint8Array): Promise<ImportedRun> {
  if (!looksLikeFit(bytes)) throw new ImportError('This isn’t a FIT file.')
  const { default: FitParser } = await import('fit-file-parser')
  let parsed: Parsed
  try {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    // `force` tolerates a bad checksum or a truncated tail (watch battery died mid-write).
    parsed = await new FitParser({ force: true, mode: 'list', speedUnit: 'm/s', lengthUnit: 'm' }).parseAsync(buffer)
  } catch {
    throw new ImportError('This FIT file is damaged and can’t be read.')
  }
  const fileType = parsed.file_ids?.[0]?.type
  if (fileType && fileType !== 'activity') {
    throw new ImportError(fileType === 'course' ? 'This FIT file is a planned course, not a recorded run.' : `This FIT file is a ${String(fileType)} file, not a recorded run.`)
  }

  const sessions = parsed.sessions ?? []
  const running = sessions.filter(s => !NOT_RUNNING.test(String(s.sport ?? '')) && !NOT_RUNNING.test(String(s.sub_sport ?? '')))
  if (sessions.length > 0 && running.length === 0) throw new ImportError(`This FIT file is a ${String(sessions[0].sport)} activity, not a run.`)
  const session = running[0] ?? null
  const sessionStart = ms(session?.start_time)
  const sessionEnd = sessionStart !== null && finite(session?.total_elapsed_time) ? sessionStart + session.total_elapsed_time * 1000 : null
  const inSession = (t: number) => sessionStart === null || (t >= sessionStart - 1000 && (sessionEnd === null || t <= sessionEnd + 1000))

  const positions: Position[] = []
  const heartRate: { wallMs: number; value: number }[] = []
  const cadence: { wallMs: number; value: number }[] = []
  for (const r of parsed.records ?? []) {
    const wallMs = ms(r.timestamp)
    if (wallMs === null || !inSession(wallMs)) continue
    const lat = r.position_lat
    const lon = r.position_long
    if (finite(lat) && finite(lon) && isValidLatLon(lat, lon) && !(lat === 0 && lon === 0)) {
      const p: Position = { wallMs, lat, lon }
      const alt = finite(r.enhanced_altitude) ? r.enhanced_altitude : r.altitude
      if (finite(alt) && alt > -500 && alt < 9000) p.altMslM = alt
      const speed = finite(r.enhanced_speed) ? r.enhanced_speed : r.speed
      if (finite(speed) && speed >= 0 && speed < 50) p.speedMps = speed
      if (finite(r.distance) && r.distance >= 0) p.deviceDistanceM = r.distance
      positions.push(p)
    }
    if (finite(r.heart_rate) && r.heart_rate > 0 && r.heart_rate < 255) heartRate.push({ wallMs, value: r.heart_rate })
    if (finite(r.cadence) && r.cadence > 0 && r.cadence < 255) {
      const perFoot = r.cadence + (finite(r.fractional_cadence) ? r.fractional_cadence : 0)
      cadence.push({ wallMs, value: toStepsPerMinute(perFoot) })
    }
  }

  // Timer stop … start pairs are pauses.
  const pauses: { startWall: number; endWall: number }[] = []
  let stoppedAt: number | null = null
  const timerEvents = (parsed.events ?? [])
    .filter(e => e.event === 'timer')
    .map(e => ({ t: ms(e.timestamp), type: e.event_type }))
    .filter((e): e is { t: number; type: typeof e.type } => e.t !== null && inSession(e.t))
    .sort((a, b) => a.t - b.t)
  for (const e of timerEvents) {
    if ((e.type === 'stop' || e.type === 'stop_all' || e.type === 'stop_disable' || e.type === 'stop_disable_all') && stoppedAt === null) stoppedAt = e.t
    else if (e.type === 'start' && stoppedAt !== null) {
      pauses.push({ startWall: stoppedAt, endWall: e.t })
      stoppedAt = null
    }
  }

  if (positions.length === 0 && heartRate.length === 0 && cadence.length === 0 && !session) {
    throw new ImportError('This FIT file has no recorded run in it.')
  }
  const kcal = session?.total_calories
  const distance = session?.total_distance
  return finishImport({
    format: 'fit',
    positions, heartRate, cadence, pauses,
    startWall: sessionStart,
    endWall: sessionEnd,
    totalDistanceM: finite(distance) && distance > 0 ? distance : null,
    timerS: finite(session?.total_timer_time) && session.total_timer_time > 0 ? session.total_timer_time : null,
    caloriesKcal: finite(kcal) && kcal > 0 ? kcal : null,
    title: null,
    notes: null,
    note: running.length > 1 ? `This file had ${running.length} runs; the first was imported.` : null,
  })
}
