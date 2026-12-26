import type { MarathonPlanDefinition } from '../../data/marathonPlan'
import { formatPace, paceSecondsPerKm, type RunLog } from '../../lib/runLogs'
import type { FreeRun } from '../../lib/running'
import { activityTypeLabel, type ActivityType } from '../../lib/running/activityRecord'

/** A run in the history list: a free run, or a ticked plan session (with its log if any). */
export interface RunEntry {
  key: string
  date: string
  title: string
  activityType: ActivityType
  distanceM: number | null
  durationS: number | null
  notes: string | null
  /** Set for free runs (editable and deletable). */
  freeRun: FreeRun | null
  /** Set when the run was GPS-recorded or imported: it has a detail page at `/runs/:activityId`. */
  activityId?: string
}

/** What history needs to know about a rich run (see lib/runActivities). */
export interface RichRunInfo {
  activityType: ActivityType
  title: string
}

/**
 * Newest first. Pure, so the standard page and every mode list runs the same way.
 * `richRuns` (keyed by activity id = free run ref) marks recorded/imported runs
 * and gives them their own title; callers that omit it get plain entries.
 */
export function runHistory(
  freeRuns: readonly FreeRun[],
  plan: MarathonPlanDefinition | null,
  done: ReadonlySet<string>,
  logs: ReadonlyMap<string, RunLog>,
  richRuns?: ReadonlyMap<string, RichRunInfo>,
): RunEntry[] {
  const entries: RunEntry[] = freeRuns.map((run) => {
    const rich = richRuns?.get(run.ref)
    const activityType = rich?.activityType ?? run.activityType ?? 'run'
    const entry: RunEntry = {
      key: `f:${run.ref}`, date: run.date, title: rich?.title ?? activityTypeLabel(activityType),
      activityType, distanceM: run.distanceM, durationS: run.durationS, notes: run.notes, freeRun: run,
    }
    if (rich) entry.activityId = run.ref
    return entry
  })
  for (const week of plan?.weeks ?? []) {
    for (const day of week.days) {
      if (day.session.type === 'rest' || !done.has(day.date)) continue
      const log = logs.get(day.date)
      entries.push({
        key: `p:${day.date}`, date: day.date, title: day.session.title, activityType: 'run',
        distanceM: log?.distanceM ?? null, durationS: log?.durationS ?? null, notes: log?.notes ?? null, freeRun: null,
      })
    }
  }
  return entries.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key))
}

/** Total logged distance in km, to one decimal. */
export function totalKm(entries: readonly Pick<RunEntry, 'distanceM'>[]): number {
  return Math.round(entries.reduce((sum, entry) => sum + (entry.distanceM ?? 0), 0) / 100) / 10
}

/** "5.2 km · 28 min · 5:23/km", or an empty string when nothing was measured. */
export function logSummary(log: Pick<RunLog, 'distanceM' | 'durationS' | 'notes'>): string {
  return [
    log.distanceM ? `${Math.round(log.distanceM / 100) / 10} km` : null,
    log.durationS ? `${Math.round(log.durationS / 60)} min` : null,
    formatPace(paceSecondsPerKm(log)) || null,
  ].filter(Boolean).join(' · ')
}

/** Link target for a history entry's detail page, or null for plain logs. */
export function runDetailPath(entry: Pick<RunEntry, 'activityId'>): string | null {
  return entry.activityId ? `/runs/${encodeURIComponent(entry.activityId)}` : null
}
