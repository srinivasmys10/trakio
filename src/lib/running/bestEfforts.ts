import type { GapInterval, PauseInterval, TrackPoint } from './trackTypes'

// ─── Best efforts (M13): fastest time over standard distances (pure) ─────────
// From the processed track: the shortest *moving* time (pauses and GPS gaps
// excluded) in which the run covered each distance, with linear interpolation
// between points so the window starts and ends exactly on the distance.

export const BEST_EFFORT_DISTANCES = [
  { id: '400m', label: '400 m', meters: 400 },
  { id: '1k', label: '1 km', meters: 1000 },
  { id: '1mi', label: '1 mile', meters: 1609.344 },
  { id: '5k', label: '5 km', meters: 5000 },
  { id: '10k', label: '10 km', meters: 10_000 },
  { id: 'half', label: 'Half marathon', meters: 21_097.5 },
  { id: 'marathon', label: 'Marathon', meters: 42_195 },
] as const

export type BestEffortId = (typeof BEST_EFFORT_DISTANCES)[number]['id']

export interface BestEffort {
  id: BestEffortId
  label: string
  meters: number
  /** Moving time, ms. */
  timeMs: number
  /** Where it started, metres into the run. */
  startM: number
}

function mergedBreaks(pauses: readonly PauseInterval[], gaps: readonly GapInterval[]): { startMs: number; endMs: number }[] {
  const all = [...pauses, ...gaps.filter(g => g.reason !== 'acquiring')]
    .map(i => ({ startMs: i.startMs, endMs: i.endMs }))
    .filter(i => i.endMs > i.startMs)
    .sort((a, b) => a.startMs - b.startMs)
  const out: { startMs: number; endMs: number }[] = []
  for (const i of all) {
    const last = out[out.length - 1]
    if (last && i.startMs <= last.endMs) last.endMs = Math.max(last.endMs, i.endMs)
    else out.push({ ...i })
  }
  return out
}

/** Best efforts for the distances this run covered. */
export function bestEfforts(points: readonly TrackPoint[], pauses: readonly PauseInterval[] = [], gaps: readonly GapInterval[] = []): BestEffort[] {
  if (points.length < 2) return []
  const breaks = mergedBreaks(pauses, gaps)
  // Moving-time axis: wall time minus break time before it.
  let b = 0
  let removed = 0
  const d: number[] = []
  const t: number[] = []
  for (const p of points) {
    while (b < breaks.length && breaks[b].endMs <= p.tMs) { removed += breaks[b].endMs - breaks[b].startMs; b++ }
    const inside = b < breaks.length && breaks[b].startMs < p.tMs ? p.tMs - breaks[b].startMs : 0
    const mt = p.tMs - removed - inside
    // Keep strictly increasing distance (equal distances add no information).
    if (d.length && p.distanceM <= d[d.length - 1]) { t[t.length - 1] = Math.min(t[t.length - 1], mt); continue }
    d.push(p.distanceM)
    t.push(mt)
  }
  const total = d[d.length - 1] - d[0]
  // Time at a distance along the run (linear between points).
  const timeAt = (dist: number, hint: number): [number, number] => {
    let k = hint
    while (k + 1 < d.length && d[k + 1] < dist) k++
    const f = d[k + 1] > d[k] ? (dist - d[k]) / (d[k + 1] - d[k]) : 0
    return [t[k] + f * (t[k + 1] - t[k]), k]
  }
  const out: BestEffort[] = []
  for (const target of BEST_EFFORT_DISTANCES) {
    if (total + 0.5 < target.meters) continue
    let best = Infinity
    let bestStart = 0
    let j = 0
    for (let i = 0; i < d.length; i++) {
      const endDist = d[i] + target.meters
      if (endDist > d[d.length - 1] + 0.5) break
      const [endT, k] = timeAt(Math.min(endDist, d[d.length - 1]), Math.max(j, i))
      j = k
      const dt = endT - t[i]
      if (dt > 0 && dt < best) { best = dt; bestStart = d[i] - d[0] }
    }
    if (Number.isFinite(best)) out.push({ id: target.id, label: target.label, meters: target.meters, timeMs: Math.round(best), startM: Math.round(bestStart) })
  }
  return out
}

/** Best effort times (ms) by distance id, as stored per run for PR comparisons. */
export type EffortTimes = Partial<Record<BestEffortId, number>>

export function effortTimes(efforts: readonly BestEffort[]): EffortTimes {
  const out: EffortTimes = {}
  for (const e of efforts) out[e.id] = e.timeMs
  return out
}

/** 1 = personal record, 2 = second best, 3 = third, else null — among this run and `others`. */
export function effortRank(id: BestEffortId, timeMs: number, others: readonly EffortTimes[]): 1 | 2 | 3 | null {
  const faster = others.filter(o => typeof o[id] === 'number' && (o[id] as number) < timeMs).length
  return faster === 0 ? 1 : faster === 1 ? 2 : faster === 2 ? 3 : null
}

/**
 * For each run, the labels of distances where it holds the personal record
 * among all runs in `index` (ties go to every holder). Used for history badges.
 */
export function personalRecords(index: Readonly<Record<string, EffortTimes>>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const d of BEST_EFFORT_DISTANCES) {
    let best = Infinity
    for (const t of Object.values(index)) { const v = t[d.id]; if (typeof v === 'number' && v < best) best = v }
    if (!Number.isFinite(best)) continue
    for (const [id, t] of Object.entries(index)) {
      if (t[d.id] === best) out.set(id, [...(out.get(id) ?? []), d.label])
    }
  }
  return out
}
