// ─── Arcade Quest rules (pure) ───────────────────────────────────────────────
// XP is paid once per real achievement and stored in an append-only ledger
// (`arcade_xp_events`). The values below must match the database check
// constraint in migration 20261224000000.

export const ARCADE_XP = {
  strength_slot: 25,
  strength_day: 50,
  run_session: 80,
  long_run: 40,
  phase_cleared: 150,
  race_finished: 500,
} as const

export type ArcadeKind = keyof typeof ARCADE_XP

export const ARCADE_KIND_LABELS: Record<ArcadeKind, string> = {
  strength_slot: 'Exercise cleared',
  strength_day: 'Stage cleared',
  run_session: 'Boss run logged',
  long_run: 'Long-run bonus',
  phase_cleared: 'Phase cleared',
  race_finished: 'Race day conquered',
}

export function isArcadeKind(value: string): value is ArcadeKind {
  return value in ARCADE_XP
}

export interface PendingAward {
  kind: ArcadeKind
  refKey: string
  xp: number
  earnedOn: string
}

export interface XpSlotInput {
  week_start: string
  weekday: string
  exercise_id: number
  /** Local ISO date the slot is scheduled on. */
  date: string
  /** Local ISO date it was completed, or null when not done. */
  completedOn: string | null
}

export interface XpRunInput {
  planId: string
  sessions: ReadonlyArray<{ date: string; isRest: boolean; isLong: boolean; isRace: boolean; phaseNum: number }>
  done: ReadonlySet<string>
}

export interface XpFreeRunInput {
  /** Stable id of the free run (kept across delete + Undo). */
  ref: string
  date: string
}

/** Every reward the user has earned from real training. Pure and deterministic. */
export function computeAwards(
  slots: readonly XpSlotInput[],
  runs: XpRunInput | null,
  today: string,
  freeRuns: readonly XpFreeRunInput[] = [],
): PendingAward[] {
  const awards: PendingAward[] = []
  const clamp = (date: string) => (date > today ? today : date)

  const days = new Map<string, { total: number; done: number; latest: string; date: string }>()
  for (const slot of slots) {
    const key = `${slot.week_start}:${slot.weekday}`
    const day = days.get(key) ?? { total: 0, done: 0, latest: slot.date, date: slot.date }
    day.total += 1
    if (slot.completedOn) {
      day.done += 1
      const earned = clamp(slot.completedOn)
      if (earned > day.latest) day.latest = earned
      awards.push({
        kind: 'strength_slot',
        refKey: `s:${slot.week_start}:${slot.weekday}:${slot.exercise_id}`,
        xp: ARCADE_XP.strength_slot,
        earnedOn: earned,
      })
    }
    days.set(key, day)
  }
  for (const [key, day] of days) {
    if (day.total > 0 && day.done === day.total) {
      awards.push({ kind: 'strength_day', refKey: `d:${key}`, xp: ARCADE_XP.strength_day, earnedOn: clamp(day.latest) })
    }
  }

  if (runs) {
    const phases = new Map<number, { total: number; done: number; latest: string }>()
    for (const session of runs.sessions) {
      if (session.isRest) continue
      const phase = phases.get(session.phaseNum) ?? { total: 0, done: 0, latest: '' }
      phase.total += 1
      if (runs.done.has(session.date)) {
        phase.done += 1
        const earned = clamp(session.date)
        if (earned > phase.latest) phase.latest = earned
        awards.push({ kind: 'run_session', refKey: `r:${runs.planId}:${session.date}`, xp: ARCADE_XP.run_session, earnedOn: earned })
        if (session.isLong) {
          awards.push({ kind: 'long_run', refKey: `l:${runs.planId}:${session.date}`, xp: ARCADE_XP.long_run, earnedOn: earned })
        }
        if (session.isRace) {
          awards.push({ kind: 'race_finished', refKey: `race:${runs.planId}`, xp: ARCADE_XP.race_finished, earnedOn: earned })
        }
      }
      phases.set(session.phaseNum, phase)
    }
    for (const [num, phase] of phases) {
      if (phase.total > 0 && phase.done === phase.total) {
        awards.push({ kind: 'phase_cleared', refKey: `p:${runs.planId}:${num}`, xp: ARCADE_XP.phase_cleared, earnedOn: phase.latest })
      }
    }
  }
  // A logged run without a plan counts like a plan session.
  for (const run of freeRuns) {
    awards.push({ kind: 'run_session', refKey: `f:${run.ref}`, xp: ARCADE_XP.run_session, earnedOn: clamp(run.date) })
  }
  return awards
}

// ─── Levels ──────────────────────────────────────────────────────────────────

export const ARCADE_MAX_LEVEL = 99

/** Total XP needed to reach a level: 150 for level 2, 450 for 3, 900 for 4… */
export function xpForLevel(level: number): number {
  const safe = Math.max(1, Math.floor(level))
  return 75 * (safe - 1) * safe
}

export function levelTitle(level: number): string {
  if (level >= 20) return 'Living Legend'
  if (level >= 12) return 'Campaigner'
  if (level >= 7) return 'Iron Runner'
  if (level >= 4) return 'Contender'
  if (level >= 2) return 'Squire'
  return 'Rookie'
}

export interface LevelInfo {
  level: number
  title: string
  xpIntoLevel: number
  xpForNext: number
  pct: number
  nextLevelAt: number
}

export function levelFor(xp: number): LevelInfo {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0))
  let level = 1
  while (level < ARCADE_MAX_LEVEL && xpForLevel(level + 1) <= safeXp) level += 1
  const base = xpForLevel(level)
  const next = xpForLevel(level + 1)
  const span = Math.max(1, next - base)
  const into = Math.max(0, Math.min(span, safeXp - base))
  return { level, title: levelTitle(level), xpIntoLevel: into, xpForNext: span, pct: Math.round((into / span) * 100), nextLevelAt: next }
}

// ─── Streaks ─────────────────────────────────────────────────────────────────

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

/** Current streak (today may still be a rest day) and the longest run of active days. */
export function computeStreaks(activeDates: Iterable<string>, today: string): { current: number; longest: number } {
  const days = [...new Set(activeDates)].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).map(dayNumber).sort((a, b) => a - b)
  let longest = 0
  let run = 0
  let previous: number | null = null
  for (const day of days) {
    run = previous !== null && day - previous === 1 ? run + 1 : 1
    if (run > longest) longest = run
    previous = day
  }
  const present = new Set(days)
  let cursor = dayNumber(today)
  if (!present.has(cursor)) cursor -= 1
  let current = 0
  while (present.has(cursor)) {
    current += 1
    cursor -= 1
  }
  return { current, longest }
}

// ─── Badges and summary ──────────────────────────────────────────────────────

export interface ArcadeTotals {
  exercises: number
  days: number
  runs: number
  longRuns: number
  phases: number
  raceFinished: boolean
  activeDays: number
}

export const ARCADE_BADGES = [
  { id: 'first-step', label: 'First Step', description: 'Clear your first exercise.', tone: 'lime' },
  { id: 'stage-clearer', label: 'Stage Clearer', description: 'Complete every exercise on a day.', tone: 'yellow' },
  { id: 'titan-slayer', label: 'Titan Slayer', description: 'Log your first run.', tone: 'pink' },
  { id: 'week-warrior', label: 'Week Warrior', description: 'Reach a 7-day streak.', tone: 'cyan' },
  { id: 'iron-habit', label: 'Iron Habit', description: 'Clear 25 exercises.', tone: 'yellow' },
  { id: 'road-regular', label: 'Road Regular', description: 'Log 10 runs.', tone: 'pink' },
  { id: 'long-hauler', label: 'Long Hauler', description: 'Finish 5 long runs.', tone: 'cyan' },
  { id: 'phase-breaker', label: 'Phase Breaker', description: 'Clear a whole phase of a running plan.', tone: 'lime' },
  { id: 'campaigner', label: 'Campaigner', description: 'Train on 30 different days.', tone: 'cyan' },
  { id: 'finisher', label: 'Finisher', description: 'Conquer a plan’s race day.', tone: 'yellow' },
] as const

export type BadgeTone = (typeof ARCADE_BADGES)[number]['tone']

export interface ArcadeBadge {
  id: string
  label: string
  description: string
  tone: BadgeTone
  earned: boolean
}

export function badgesFor(totals: ArcadeTotals, streak: { current: number; longest: number }): ArcadeBadge[] {
  const earned: Record<string, boolean> = {
    'first-step': totals.exercises >= 1,
    'stage-clearer': totals.days >= 1,
    'titan-slayer': totals.runs >= 1,
    'week-warrior': Math.max(streak.current, streak.longest) >= 7,
    'iron-habit': totals.exercises >= 25,
    'road-regular': totals.runs >= 10,
    'long-hauler': totals.longRuns >= 5,
    'phase-breaker': totals.phases >= 1,
    campaigner: totals.activeDays >= 30,
    finisher: totals.raceFinished,
  }
  return ARCADE_BADGES.map(badge => ({ ...badge, earned: Boolean(earned[badge.id]) }))
}

export interface LedgerRow {
  ref_key: string
  kind: string
  xp: number
  earned_on: string
  created_at: string
}

export interface ArcadeEvent {
  refKey: string
  kind: ArcadeKind
  xp: number
  earnedOn: string
  label: string
}

export interface ArcadeSummary {
  xp: number
  level: LevelInfo
  totals: ArcadeTotals
  streak: { current: number; longest: number }
  badges: ArcadeBadge[]
  recent: ArcadeEvent[]
}

export function summarise(rows: readonly LedgerRow[], today: string): ArcadeSummary {
  const sorted = [...rows].sort((a, b) => b.earned_on.localeCompare(a.earned_on) || b.created_at.localeCompare(a.created_at))
  const totals: ArcadeTotals = { exercises: 0, days: 0, runs: 0, longRuns: 0, phases: 0, raceFinished: false, activeDays: 0 }
  const active = new Set<string>()
  const recent: ArcadeEvent[] = []
  let xp = 0
  for (const row of sorted) {
    if (!isArcadeKind(row.kind)) continue
    xp += row.xp
    active.add(row.earned_on)
    if (row.kind === 'strength_slot') totals.exercises += 1
    else if (row.kind === 'strength_day') totals.days += 1
    else if (row.kind === 'run_session') totals.runs += 1
    else if (row.kind === 'long_run') totals.longRuns += 1
    else if (row.kind === 'phase_cleared') totals.phases += 1
    else if (row.kind === 'race_finished') totals.raceFinished = true
    if (recent.length < 8) {
      recent.push({ refKey: row.ref_key, kind: row.kind, xp: row.xp, earnedOn: row.earned_on, label: ARCADE_KIND_LABELS[row.kind] })
    }
  }
  totals.activeDays = active.size
  const streak = computeStreaks(active, today)
  return { xp, level: levelFor(xp), totals, streak, badges: badgesFor(totals, streak), recent }
}
