import { DEFAULT_TRACK_CONFIG, type TrackEngineConfig } from './accuracyConstants'
import { evaluateFieldTrace, ROUTE_KINDS, type FieldTraceEntry, type FieldTraceResult, type RouteKind } from './fieldTrace'

// ─── Threshold sweep over field traces (pure; PLAN M6 T7) ────────────────────
// Runs every field trace through the engine under each candidate setting and
// summarises the error per route kind, so a threshold change is judged on all
// the evidence (docs/m6-field-testing.md §8): accepted only when no kind gets
// worse by more than 0.3 percentage points and at least one improves.
// Stationary traces are scored by drift in metres, the others by absolute
// distance error in percent.

export interface SweepCase {
  entry: FieldTraceEntry
  text: string
}

export type Grid = Partial<Record<keyof TrackEngineConfig, readonly (number | boolean)[]>>

export interface KindScore {
  n: number
  /** Mean absolute distance error (%) or, for stationary, mean drift (m). */
  mean: number
  max: number
  failures: number
}

export interface SweepRow {
  label: string
  settings: Partial<TrackEngineConfig>
  byKind: Partial<Record<RouteKind, KindScore>>
  failures: number
  /** Set by `judge`: no kind worse by more than the margin and at least one better than the baseline. */
  acceptable?: boolean
}

export const WORSE_MARGIN = 0.3
export const STATIONARY_MARGIN_M = 1
const MAX_COMBINATIONS = 500

/** Every combination of the grid's values (the baseline, `{}`, is not included). */
export function expandGrid(grid: Grid): Partial<TrackEngineConfig>[] {
  const keys = Object.keys(grid) as (keyof TrackEngineConfig)[]
  let combos: Partial<TrackEngineConfig>[] = [{}]
  for (const key of keys) {
    const values = grid[key] ?? []
    const next: Partial<TrackEngineConfig>[] = []
    for (const c of combos) for (const v of values) next.push({ ...c, [key]: v })
    combos = next
    if (combos.length > MAX_COMBINATIONS) throw new Error(`grid has more than ${MAX_COMBINATIONS} combinations; narrow it`)
  }
  return keys.length ? combos : []
}

export function settingsLabel(settings: Partial<TrackEngineConfig>): string {
  const entries = Object.entries(settings)
  return entries.length ? entries.map(([k, v]) => `${k}=${String(v)}`).join(' ') : 'current defaults'
}

function score(results: readonly FieldTraceResult[]): SweepRow['byKind'] {
  const byKind: SweepRow['byKind'] = {}
  for (const kind of ROUTE_KINDS) {
    const values: number[] = []
    let failures = 0
    for (const r of results) {
      if (r.kind !== kind) continue
      failures += r.failures.length > 0 ? 1 : 0
      if (kind === 'stationary') values.push(r.distanceM)
      else if (r.errorPct !== null) values.push(Math.abs(r.errorPct))
    }
    if (values.length === 0 && failures === 0) continue
    byKind[kind] = {
      n: values.length,
      mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0,
      max: values.length ? Math.max(...values) : 0,
      failures,
    }
  }
  return byKind
}

/** Row 0 is always the current defaults; then one row per grid combination. */
export function sweep(cases: readonly SweepCase[], candidates: readonly Partial<TrackEngineConfig>[]): SweepRow[] {
  return [{}, ...candidates].map((settings) => {
    const results = cases.map(c => evaluateFieldTrace(c.text, c.entry, settings))
    return {
      label: settingsLabel(settings),
      settings,
      byKind: score(results),
      failures: results.filter(r => r.failures.length > 0).length,
    }
  })
}

/** Marks each candidate acceptable or not against row 0 (§8 rule). */
export function judge(rows: SweepRow[], margin = WORSE_MARGIN): SweepRow[] {
  const base = rows[0]
  return rows.map((row, i) => {
    if (i === 0) return row
    let worse = false
    let better = false
    for (const [kind, b] of Object.entries(base.byKind) as [RouteKind, KindScore][]) {
      const c = row.byKind[kind]
      if (!c) continue
      // Stationary drift is in metres: allow 1 m of noise there instead of 0.3 pp.
      const allowed = kind === 'stationary' ? STATIONARY_MARGIN_M : margin
      if (c.mean > b.mean + allowed) worse = true
      if (c.mean < b.mean - 1e-9) better = true
    }
    if (row.failures > base.failures) worse = true
    return { ...row, acceptable: !worse && better }
  })
}

const f2 = (v: number) => v.toFixed(2)

/** A Markdown table for PLAN §10: one row per setting, one column per route kind present. */
export function formatSweepTable(rows: readonly SweepRow[]): string {
  const kinds = ROUTE_KINDS.filter(k => rows.some(r => r.byKind[k]))
  const head = `| Setting | ${kinds.map(k => (k === 'stationary' ? 'stationary drift m (mean/max)' : `${k} |err| % (mean/max)`)).join(' | ')} | Failing traces | Acceptable |`
  const sep = `|---|${kinds.map(() => '---').join('|')}|---|---|`
  const body = rows.map((r, i) => {
    const cells = kinds.map((k) => {
      const s = r.byKind[k]
      return s ? `${f2(s.mean)} / ${f2(s.max)} (n=${s.n})` : '—'
    })
    const ok = i === 0 ? 'baseline' : r.acceptable === undefined ? '' : r.acceptable ? '✅' : '—'
    return `| ${r.label} | ${cells.join(' | ')} | ${r.failures} | ${ok} |`
  })
  return [head, sep, ...body].join('\n')
}

/** One trace through the production engine, as a short report (single-trace mode of `npm run tune`). */
export function traceReport(text: string, options: { file: string; platform: 'android' | 'web'; referenceKm?: number; kind?: RouteKind }): string {
  const entry: FieldTraceEntry = {
    file: options.file,
    kind: options.kind ?? (options.referenceKm ? 'road' : 'other'),
    device: '',
    platform: options.platform,
    referenceM: options.referenceKm ? options.referenceKm * 1000 : null,
  }
  const r = evaluateFieldTrace(text, entry)
  const lines = [
    `${r.file} (${options.platform}, engine defaults, gap ${DEFAULT_TRACK_CONFIG.gapMs / 1000} s)`,
    `Distance ${(r.distanceM / 1000).toFixed(3)} km${r.referenceM ? ` · reference ${(r.referenceM / 1000).toFixed(3)} km · error ${r.errorPct?.toFixed(2)}%` : ''}`,
    `Coverage ${(r.coverage * 100).toFixed(1)}% · median accuracy ${r.medianAccuracyM ?? '—'} m · rejected fixes ${r.rejected} · gaps ${r.gapCount}`,
    `Elevation gain ${r.elevationGainM ?? '—'} m`,
    r.failures.length ? `FAIL: ${r.failures.join('; ')}` : r.referenceM ? 'PASS' : 'No reference distance: nothing to pass or fail',
  ]
  return lines.join('\n')
}

/** The default sweep: the thresholds docs/m6-field-testing.md §8 lists first. */
export const DEFAULT_GRID: Grid = {
  movingChordAccuracyFactor: [1, 1.25, 1.5, 2],
  stationaryAccuracyFactor: [1, 1.5, 2],
  smoothingWindow: [1, 3, 5],
}
