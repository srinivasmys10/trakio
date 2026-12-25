// ─── Spike/recorder JSONL trace parser (pure) ─────────────────────────────────
// Reads the JSONL trace format written by the M0 spike recorders
// (spikes/android-gps, spikes/web-gps; see spikes/README.md) into a RawTrace.
// Real recordings in this format are the engine's regression fixtures
// (src/lib/running/__fixtures__/), and the M5 native recorder's raw capture
// keeps the same fields so recovery can reuse this parser.

import { isFiniteNumber } from './geo'
import type { KnownInterruption, LocationProvider, RawFix, RawTrace, TimedValue, TrackPlatform } from './trackTypes'

export interface ParsedTrace {
  trace: RawTrace
  header: Record<string, unknown>
  /** Lines that were not valid JSON (a killed process can leave a torn last line). */
  badLines: number
  /** True when the trace ends with a `stop` event; false means the recorder was killed or the tab closed. */
  stoppedCleanly: boolean
}

/** International Standard Atmosphere altitude for a pressure, relative to a reference pressure. */
export function pressureAltitudeM(hPa: number, referenceHPa: number): number {
  const alt = (p: number) => 44330 * (1 - (p / 1013.25) ** (1 / 5.255))
  return alt(hPa) - alt(referenceHPa)
}

function num(value: unknown): number | undefined {
  return isFiniteNumber(value) ? value : undefined
}

const PLATFORMS: readonly TrackPlatform[] = ['android', 'ios', 'web', 'import']
const PROVIDERS: readonly LocationProvider[] = ['fused', 'gps', 'browser', 'corelocation', 'import']

export function parseSpikeTrace(text: string): ParsedTrace {
  let header: Record<string, unknown> = {}
  const fixes: RawFix[] = []
  const baroHPa: TimedValue[] = []
  const interruptions: KnownInterruption[] = []
  let badLines = 0
  let stopMs: number | null = null
  let hiddenSince: number | null = null
  let lastMs = 0
  let provider: LocationProvider | undefined

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    let obj: unknown
    try {
      obj = JSON.parse(line)
    } catch {
      badLines++
      continue
    }
    if (typeof obj !== 'object' || obj === null) {
      badLines++
      continue
    }
    const o: Record<string, unknown> = { ...obj }
    const t = num(o.t_ms)
    if (t !== undefined) lastMs = Math.max(lastMs, t)
    if (o.type === 'header') {
      header = o
    } else if (o.type === 'fix') {
      const lat = num(o.lat)
      const lon = num(o.lon)
      if (t === undefined || lat === undefined || lon === undefined) {
        badLines++
        continue
      }
      const fix: RawFix = { tMs: t, lat, lon }
      const wall = num(o.wall)
      const acc = num(o.acc)
      const speed = num(o.speed)
      const speedAcc = num(o.speedAcc)
      const bearing = num(o.bearing)
      const alt = num(o.alt)
      const altEllipsoid = num(o.altEllipsoid)
      const vAcc = num(o.vAcc)
      if (wall !== undefined) fix.wallMs = wall
      if (acc !== undefined) fix.accM = acc
      if (speed !== undefined) fix.speedMps = speed
      if (speedAcc !== undefined) fix.speedAccMps = speedAcc
      if (bearing !== undefined) fix.bearingDeg = bearing
      if (alt !== undefined) fix.altMslM = alt
      if (altEllipsoid !== undefined) fix.altEllipsoidM = altEllipsoid
      if (vAcc !== undefined) fix.vAccM = vAcc
      if (o.mock === true) fix.mock = true
      if (provider === undefined) provider = PROVIDERS.find(p => p === o.provider)
      fixes.push(fix)
    } else if (o.type === 'baro') {
      const hPa = num(o.hPa)
      if (t !== undefined && hPa !== undefined && hPa > 300 && hPa < 1100) baroHPa.push({ tMs: t, value: hPa })
    } else if (o.type === 'event' && t !== undefined) {
      if (o.name === 'hidden' && hiddenSince === null) hiddenSince = t
      else if (o.name === 'visible' && hiddenSince !== null) {
        if (t > hiddenSince) interruptions.push({ startMs: hiddenSince, endMs: t, reason: 'hidden_tab' })
        hiddenSince = null
      } else if (o.name === 'stop') stopMs = t
    }
  }
  if (hiddenSince !== null && lastMs > hiddenSince) interruptions.push({ startMs: hiddenSince, endMs: lastMs, reason: 'hidden_tab' })

  baroHPa.sort((a, b) => a.tMs - b.tMs)
  const reference = baroHPa.length > 0 ? baroHPa[0].value : 0
  const baroRelAltM = baroHPa.map(s => ({ tMs: s.tMs, value: pressureAltitudeM(s.value, reference) }))

  const platform = PLATFORMS.find(p => p === header.platform)
  const headerProvider = PROVIDERS.find(p => p === header.provider || p === header.mode)
  const trace: RawTrace = {
    fixes,
    interruptions,
    endMs: stopMs ?? lastMs,
  }
  if (baroRelAltM.length > 0) trace.baroRelAltM = baroRelAltM
  if (platform) trace.platform = platform
  const resolvedProvider = headerProvider ?? provider
  if (resolvedProvider) trace.provider = resolvedProvider
  return { trace, header, badLines, stoppedCleanly: stopMs !== null }
}
