import { MONTHS_SHORT, addDays, formatDayMonth, localISO, mondayOf, parseISO } from '../../lib/dates'
import type { ActivityType } from '../../lib/running/activityRecord'
import { runDetailPath, type RunEntry } from './history'

// ─── Running stats (pure) ─────────────────────────────────────────────────────
// Built from the merged run history, so free runs and logged plan sessions count
// the same. Distance and time only come from what was logged: a plan session
// that was ticked without details counts as a run but adds no distance.

/** Runs shorter than this are ignored for "best pace", so a 200 m jog cannot win. */
export const MIN_PACE_DISTANCE_M = 1000

/** Chart ranges offered in the picker, in weeks. */
export const STATS_RANGES = [4, 12, 52] as const
export type StatsRange = (typeof STATS_RANGES)[number]
export const DEFAULT_STATS_RANGE: StatsRange = 12

/** Reads a stored or URL value; anything unknown falls back to 12 weeks. */
export function parseStatsRange(value: unknown): StatsRange {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN
  return (STATS_RANGES as readonly number[]).includes(n) ? (n as StatsRange) : DEFAULT_STATS_RANGE
}

export function rangeLabel(range: StatsRange): string {
  return range === 52 ? '1 year' : `${range} weeks`
}

/** Which activities the stats and charts include. */
export const STATS_ACTIVITIES = ['all', 'run', 'walk'] as const
export type StatsActivity = (typeof STATS_ACTIVITIES)[number]
export const DEFAULT_STATS_ACTIVITY: StatsActivity = 'all'

export function parseStatsActivity(value: unknown): StatsActivity {
  return typeof value === 'string' && (STATS_ACTIVITIES as readonly string[]).includes(value)
    ? (value as StatsActivity)
    : DEFAULT_STATS_ACTIVITY
}

export function statsActivityLabel(activity: StatsActivity, count?: number): string {
  if (activity === 'run') return count === undefined ? 'runs' : `run${count === 1 ? '' : 's'}`
  if (activity === 'walk') return count === undefined ? 'walks' : `walk${count === 1 ? '' : 's'}`
  if (count === undefined) return 'activities'
  return count === 1 ? 'activity' : 'activities'
}

export interface RangeTotals {
  runs: number
  distanceM: number
  durationS: number
  paceSPerKm: number | null
  /** Weeks in the range with at least one run. */
  activeWeeks: number
}

export interface WeekStat {
  /** Monday of the week (YYYY-MM-DD). */
  weekStart: string
  /** All activities in the week (runs and walks). */
  runs: number
  distanceM: number
  durationS: number
  runRuns: number
  walkRuns: number
  runDistanceM: number
  walkDistanceM: number
  /** Average pace over activities with both distance and time, in s/km; null when there are none. */
  paceSPerKm: number | null
}

export interface BestRun {
  date: string
  title: string
  distanceM: number
  durationS: number | null
}

export interface RunningStats {
  weeks: WeekStat[]
  /** Totals over `weeks` (the chart range, including this week so far). */
  range: RangeTotals
  /** Totals over the same number of weeks just before the range. */
  previousRange: RangeTotals
  totals: {
    runs: number
    distanceM: number
    durationS: number
    paceSPerKm: number | null
  }
  thisWeek: WeekStat
  lastWeek: WeekStat
  /** Change in distance from last week to this week, in metres. */
  weekChangeM: number
  /** Mean weekly distance over the four completed weeks before this one. */
  fourWeekAvgM: number
  /** Consecutive weeks with at least one run, counting back from this week (or last week if this week has none yet). */
  weekStreak: number
  longest: BestRun | null
  fastest: (BestRun & { paceSPerKm: number }) | null
  biggestWeek: WeekStat | null
}

function mondayISO(iso: string): string {
  return localISO(mondayOf(parseISO(iso)))
}

function pace(distanceM: number, durationS: number): number | null {
  return distanceM > 0 && durationS > 0 ? Math.round(durationS / (distanceM / 1000)) : null
}

interface Bucket {
  runs: number; distanceM: number; durationS: number; paceDistanceM: number; paceDurationS: number
  runRuns: number; walkRuns: number; runDistanceM: number; walkDistanceM: number
}

function emptyBucket(): Bucket {
  return {
    runs: 0, distanceM: 0, durationS: 0, paceDistanceM: 0, paceDurationS: 0,
    runRuns: 0, walkRuns: 0, runDistanceM: 0, walkDistanceM: 0,
  }
}

function add(bucket: Bucket, entry: Pick<RunEntry, 'distanceM' | 'durationS' | 'activityType'>): void {
  bucket.runs += 1
  bucket.distanceM += entry.distanceM ?? 0
  bucket.durationS += entry.durationS ?? 0
  if (entry.activityType === 'walk') {
    bucket.walkRuns += 1
    bucket.walkDistanceM += entry.distanceM ?? 0
  } else {
    bucket.runRuns += 1
    bucket.runDistanceM += entry.distanceM ?? 0
  }
  // Pace only uses activities with both measures, so a time-only entry does not skew it.
  if (entry.distanceM && entry.durationS) {
    bucket.paceDistanceM += entry.distanceM
    bucket.paceDurationS += entry.durationS
  }
}

function rangeTotals(starts: readonly string[], byWeek: ReadonlyMap<string, Bucket>): RangeTotals {
  const sum = emptyBucket()
  let activeWeeks = 0
  for (const start of starts) {
    const bucket = byWeek.get(start)
    if (!bucket) continue
    if (bucket.runs > 0) activeWeeks++
    sum.runs += bucket.runs
    sum.distanceM += bucket.distanceM
    sum.durationS += bucket.durationS
    sum.paceDistanceM += bucket.paceDistanceM
    sum.paceDurationS += bucket.paceDurationS
  }
  return {
    runs: sum.runs, distanceM: sum.distanceM, durationS: sum.durationS,
    paceSPerKm: pace(sum.paceDistanceM, sum.paceDurationS), activeWeeks,
  }
}

function toWeek(weekStart: string, bucket: Bucket): WeekStat {
  return {
    weekStart,
    runs: bucket.runs,
    distanceM: bucket.distanceM,
    durationS: bucket.durationS,
    runRuns: bucket.runRuns,
    walkRuns: bucket.walkRuns,
    runDistanceM: bucket.runDistanceM,
    walkDistanceM: bucket.walkDistanceM,
    paceSPerKm: pace(bucket.paceDistanceM, bucket.paceDurationS),
  }
}

/**
 * Stats for the `weeksBack` weeks ending with the week containing `today`
 * (oldest first), plus all-time totals and bests. Entries after today are ignored.
 */
export function runningStats(
  history: readonly RunEntry[],
  today: string,
  weeksBack = 12,
  activity: StatsActivity = 'all',
): RunningStats {
  const currentMonday = mondayISO(today)
  const byWeek = new Map<string, Bucket>()
  const all = emptyBucket()
  let longest: BestRun | null = null
  let fastest: RunningStats['fastest'] = null

  for (const entry of history) {
    if (entry.date > today) continue
    if (activity !== 'all' && entry.activityType !== activity) continue
    add(all, entry)
    const key = mondayISO(entry.date)
    const bucket = byWeek.get(key) ?? emptyBucket()
    add(bucket, entry)
    byWeek.set(key, bucket)

    const distanceM = entry.distanceM ?? 0
    if (distanceM > 0 && (!longest || distanceM > longest.distanceM)) {
      longest = { date: entry.date, title: entry.title, distanceM, durationS: entry.durationS }
    }
    const runPace = entry.activityType === 'run' && distanceM >= MIN_PACE_DISTANCE_M && entry.durationS ? pace(distanceM, entry.durationS) : null
    if (runPace !== null && (!fastest || runPace < fastest.paceSPerKm)) {
      fastest = { date: entry.date, title: entry.title, distanceM, durationS: entry.durationS, paceSPerKm: runPace }
    }
  }

  const starts: string[] = []
  const previousStarts: string[] = []
  for (let i = weeksBack - 1; i >= 0; i--) {
    starts.push(addDays(currentMonday, -7 * i))
    previousStarts.push(addDays(currentMonday, -7 * (i + weeksBack)))
  }
  const weeks: WeekStat[] = starts.map(start => toWeek(start, byWeek.get(start) ?? emptyBucket()))

  const thisWeek = toWeek(currentMonday, byWeek.get(currentMonday) ?? emptyBucket())
  const lastMonday = addDays(currentMonday, -7)
  const lastWeek = toWeek(lastMonday, byWeek.get(lastMonday) ?? emptyBucket())

  let fourWeekTotal = 0
  for (let i = 1; i <= 4; i++) fourWeekTotal += byWeek.get(addDays(currentMonday, -7 * i))?.distanceM ?? 0

  // A week in progress with no run yet does not break the streak.
  let streak = 0
  let cursor = thisWeek.runs > 0 ? currentMonday : lastMonday
  while ((byWeek.get(cursor)?.runs ?? 0) > 0) {
    streak++
    cursor = addDays(cursor, -7)
  }

  let biggestWeek: WeekStat | null = null
  for (const [start, bucket] of byWeek) {
    if (start > currentMonday || bucket.distanceM <= 0) continue
    if (!biggestWeek || bucket.distanceM > biggestWeek.distanceM) biggestWeek = toWeek(start, bucket)
  }

  return {
    weeks,
    range: rangeTotals(starts, byWeek),
    previousRange: rangeTotals(previousStarts, byWeek),
    totals: { runs: all.runs, distanceM: all.distanceM, durationS: all.durationS, paceSPerKm: pace(all.paceDistanceM, all.paceDurationS) },
    thisWeek,
    lastWeek,
    weekChangeM: thisWeek.distanceM - lastWeek.distanceM,
    fourWeekAvgM: Math.round(fourWeekTotal / 4),
    weekStreak: streak,
    longest,
    fastest,
    biggestWeek,
  }
}

// ─── Week detail dialog ──────────────────────────────────────────────────────

export interface WeekActivity {
  key: string
  date: string
  title: string
  activityType: ActivityType
  distanceM: number | null
  durationS: number | null
  paceSPerKm: number | null
  notes: string | null
  detailPath: string | null
}

export interface ActivityTotals {
  activities: number
  distanceM: number
  durationS: number
  paceSPerKm: number | null
}

export interface WeekDetail {
  weekStart: string
  weekEnd: string
  isCurrentWeek: boolean
  entries: WeekActivity[]
  totals: ActivityTotals
  byActivity: Record<ActivityType, ActivityTotals>
  activeDays: number
  previousWeekM: number
  weekChangeM: number
  rangeAvgM: number
  longest: WeekActivity | null
}

function activityTotals(entries: readonly WeekActivity[]): ActivityTotals {
  let distanceM = 0
  let durationS = 0
  let paceDistanceM = 0
  let paceDurationS = 0
  for (const entry of entries) {
    distanceM += entry.distanceM ?? 0
    durationS += entry.durationS ?? 0
    if (entry.distanceM && entry.durationS) {
      paceDistanceM += entry.distanceM
      paceDurationS += entry.durationS
    }
  }
  return {
    activities: entries.length,
    distanceM,
    durationS,
    paceSPerKm: pace(paceDistanceM, paceDurationS),
  }
}

function toWeekActivity(entry: RunEntry): WeekActivity {
  return {
    key: entry.key,
    date: entry.date,
    title: entry.title,
    activityType: entry.activityType,
    distanceM: entry.distanceM,
    durationS: entry.durationS,
    paceSPerKm: entry.distanceM && entry.durationS ? pace(entry.distanceM, entry.durationS) : null,
    notes: entry.notes,
    detailPath: runDetailPath(entry),
  }
}

/** Everything the Week detail dialog shows for one Monday-anchored week. */
export function weekDetail(
  history: readonly RunEntry[],
  today: string,
  weekStart: string,
  weeksBack: number,
  activity: StatsActivity = 'all',
): WeekDetail {
  const weekEnd = addDays(weekStart, 6)
  const previousStart = addDays(weekStart, -7)
  const currentMonday = mondayISO(today)
  const rangeStart = addDays(currentMonday, -7 * (weeksBack - 1))
  const entries: WeekActivity[] = []
  let previousWeekM = 0
  let rangeDistanceM = 0

  for (const entry of history) {
    if (entry.date > today) continue
    if (activity !== 'all' && entry.activityType !== activity) continue
    if (entry.date >= rangeStart && entry.date <= today) rangeDistanceM += entry.distanceM ?? 0
    if (entry.date >= previousStart && entry.date < weekStart) previousWeekM += entry.distanceM ?? 0
    if (entry.date >= weekStart && entry.date <= weekEnd) entries.push(toWeekActivity(entry))
  }
  entries.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key))

  const totals = activityTotals(entries)
  const runs = entries.filter(entry => entry.activityType === 'run')
  const walks = entries.filter(entry => entry.activityType === 'walk')
  const longest = entries.reduce<WeekActivity | null>((best, entry) => {
    if (!entry.distanceM || entry.distanceM <= 0) return best
    return !best || entry.distanceM > (best.distanceM ?? 0) ? entry : best
  }, null)

  return {
    weekStart,
    weekEnd,
    isCurrentWeek: weekStart === currentMonday,
    entries,
    totals,
    byActivity: { run: activityTotals(runs), walk: activityTotals(walks) },
    activeDays: new Set(entries.map(entry => entry.date)).size,
    previousWeekM,
    weekChangeM: totals.distanceM - previousWeekM,
    rangeAvgM: Math.round(rangeDistanceM / weeksBack),
    longest,
  }
}

// ─── Formatting ───────────────────────────────────────────────────────────────

/** "12.4 km" (one decimal, trailing .0 dropped). */
export function formatKm(distanceM: number): string {
  return `${Math.round(distanceM / 100) / 10} km`
}

/** "45 min" under an hour, otherwise "3 h 05 min". */
export function formatDuration(durationS: number): string {
  const minutes = Math.round(durationS / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}

/** "5:23/km", or "—" when there is no pace. */
export function formatPaceShort(paceSPerKm: number | null): string {
  if (paceSPerKm === null) return '—'
  return `${Math.floor(paceSPerKm / 60)}:${String(paceSPerKm % 60).padStart(2, '0')}/km`
}

/** Percentage change from `previous` to `current`, rounded; null when there is nothing to compare. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

// ─── Chart axis labels ────────────────────────────────────────────────────────

/**
 * One label per week ('' = none), sized for the range so labels never collide:
 * up to 6 weeks every week, up to 16 weeks every third week counting back from
 * this one, longer ranges the month name on the first week of every other month.
 * The last week is always "This wk"; labels too close to it are dropped.
 */
export function axisLabels(weekStarts: readonly string[]): string[] {
  const n = weekStarts.length
  const labels = weekStarts.map((start, i) => {
    if (i === n - 1) return 'This wk'
    if (n <= 6) return formatDayMonth(start)
    if (n <= 16) return (n - 1 - i) % 3 === 0 ? formatDayMonth(start) : ''
    const date = parseISO(start)
    const latestMonth = parseISO(weekStarts[n - 1]).getMonth()
    const firstWeekOfMonth = date.getDate() <= 7
    const everyOther = (latestMonth - date.getMonth() + 12) % 2 === 0
    return firstWeekOfMonth && everyOther ? MONTHS_SHORT[date.getMonth()] : ''
  })
  // Keep clear of "This wk", which is right-aligned and wider than one slot.
  const gap = n <= 6 ? 1 : n <= 16 ? 3 : 5
  for (let i = Math.max(0, n - gap); i < n - 1; i++) labels[i] = ''
  return labels
}

// ─── Chart scales ─────────────────────────────────────────────────────────────

/** A rounded axis maximum in km (1, 2, 5, 10, 20, 25, 50…) at or above the largest week. */
export function niceKmMax(weeks: readonly Pick<WeekStat, 'distanceM'>[]): number {
  const maxKm = Math.max(0, ...weeks.map(week => week.distanceM / 1000))
  if (maxKm <= 0) return 10
  const magnitude = 10 ** Math.floor(Math.log10(maxKm))
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * magnitude >= maxKm) return step * magnitude
  }
  return 10 * magnitude
}

/** Pace axis bounds in s/km, padded and snapped to 15 s. Faster (smaller) is drawn higher. */
export function paceRange(weeks: readonly Pick<WeekStat, 'paceSPerKm'>[]): { fast: number; slow: number } | null {
  const paces = weeks.map(week => week.paceSPerKm).filter((value): value is number => value !== null)
  if (paces.length === 0) return null
  const fast = Math.floor((Math.min(...paces) - 10) / 15) * 15
  const slow = Math.ceil((Math.max(...paces) + 10) / 15) * 15
  return { fast: Math.max(0, fast), slow: Math.max(slow, fast + 30) }
}
