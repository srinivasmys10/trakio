import type { ManualPause, RawFix, TimedValue } from '../trackTypes'

// ─── Imported run (what every file parser produces) ──────────────────────────

/** `health_connect`: a session read from Health Connect (M10), not a file. */
export type ImportFormat = 'gpx' | 'tcx' | 'fit' | 'health_connect'

export interface ImportedRun {
  format: ImportFormat
  /** Wall-clock start, epoch ms (the first timestamp in the file). */
  startedAtWall: number
  /** Positions, tMs from the start, in time order. */
  fixes: RawFix[]
  heartRate: TimedValue[]
  /** Steps per minute (both feet). */
  cadence: TimedValue[]
  /** Pauses the device recorded (FIT timer stops; GPX/TCX segment breaks). */
  manualPauses: ManualPause[]
  /** Length of the recording, ms from the start. */
  endMs: number
  /** The file's own total distance, used only when it has no route (treadmill). */
  totalDistanceM: number | null
  /** The device's moving (timer) time in seconds, used only when it has no route. */
  timerS: number | null
  caloriesKcal: number | null
  title: string | null
  notes: string | null
  /** A short message for the user about what was (not) imported, or null. */
  note: string | null
}

export class ImportError extends Error {
  name = 'ImportError'
}

/** Sports that are clearly not a run. Unknown or generic types are accepted. */
export const NOT_RUNNING = /bik|cycl|ride|swim|ski|row|kayak|canoe|paddl|drive|motor|golf|tennis|yoga|strength|elliptical/i

/**
 * Running cadence arrives per foot (Garmin, ~80–100) or as steps per minute
 * (~160–200). Anything at or below 120 is taken as per foot and doubled.
 */
export function toStepsPerMinute(value: number): number {
  return value <= 120 ? value * 2 : value
}

/** Builds an ImportedRun from absolute-time samples: sorts, drops duplicates, makes times relative. */
export function finishImport(input: {
  format: ImportFormat
  positions: (Omit<RawFix, 'tMs'> & { wallMs: number })[]
  heartRate: { wallMs: number; value: number }[]
  cadence: { wallMs: number; value: number }[]
  pauses: { startWall: number; endWall: number }[]
  startWall: number | null
  endWall: number | null
  totalDistanceM: number | null
  timerS?: number | null
  caloriesKcal: number | null
  title: string | null
  notes: string | null
  note: string | null
}): ImportedRun {
  let earliestWall = Infinity
  for (const p of input.positions) if (Number.isFinite(p.wallMs) && p.wallMs < earliestWall) earliestWall = p.wallMs
  for (const s of input.heartRate) if (Number.isFinite(s.wallMs) && s.wallMs < earliestWall) earliestWall = s.wallMs
  for (const s of input.cadence) if (Number.isFinite(s.wallMs) && s.wallMs < earliestWall) earliestWall = s.wallMs
  const hasEarliest = earliestWall !== Infinity
  const first = input.startWall !== null && Number.isFinite(input.startWall)
    ? input.startWall
    : (hasEarliest ? earliestWall : null)
  if (first === null) {
    throw new ImportError('This file has no timestamps, so it looks like a planned route rather than a recorded run.')
  }
  const rel = (wall: number) => Math.round(wall - first)
  const fixes: RawFix[] = []
  for (const p of [...input.positions].sort((a, b) => a.wallMs - b.wallMs)) {
    const tMs = rel(p.wallMs)
    if (tMs < 0 || (fixes.length && tMs <= fixes[fixes.length - 1].tMs)) continue
    fixes.push({ ...p, tMs })
  }
  const timed = (list: { wallMs: number; value: number }[]) => {
    const out: TimedValue[] = []
    for (const s of [...list].sort((a, b) => a.wallMs - b.wallMs)) {
      const tMs = rel(s.wallMs)
      if (tMs < 0 || !Number.isFinite(s.value) || (out.length && tMs <= out[out.length - 1].tMs)) continue
      out.push({ tMs, value: s.value })
    }
    return out
  }
  const heartRate = timed(input.heartRate)
  const cadence = timed(input.cadence)
  let lastSample = 0
  for (const f of fixes) if (f.tMs > lastSample) lastSample = f.tMs
  for (const s of heartRate) if (s.tMs > lastSample) lastSample = s.tMs
  for (const s of cadence) if (s.tMs > lastSample) lastSample = s.tMs
  const endMs = Math.max(lastSample, input.endWall !== null && Number.isFinite(input.endWall) ? rel(input.endWall) : 0)
  const manualPauses = input.pauses
    .map(p => ({ startMs: rel(p.startWall), endMs: rel(p.endWall) }))
    .filter(p => p.endMs > p.startMs && p.startMs >= 0 && p.startMs < endMs)
    .sort((a, b) => a.startMs - b.startMs)
  return {
    format: input.format,
    startedAtWall: first,
    fixes,
    heartRate,
    cadence,
    manualPauses,
    endMs,
    totalDistanceM: input.totalDistanceM,
    timerS: input.timerS ?? null,
    caloriesKcal: input.caloriesKcal,
    title: input.title,
    notes: input.notes,
    note: input.note,
  }
}
