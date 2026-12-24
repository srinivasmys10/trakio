import {
  SESSION_META, type MarathonDay, type MarathonPlanDefinition, type SessionType,
} from '../data/marathonPlan'

// ─── Marathon plan helpers for the modes (pure) ──────────────────────────────

export interface ModeRunSession {
  date: string
  weekNum: number
  /** 1 = Monday … 7 = Sunday */
  dayOfWeek: number
  type: SessionType
  typeLabel: string
  title: string
  km: number | null
  pace: string | null
  duration: string | null
  description: string
  structure: string[]
  isRest: boolean
  isLong: boolean
  isRace: boolean
  phase: string
  phaseNum: number
}

export interface ModePhase {
  num: number
  name: string
  firstWeek: number
  lastWeek: number
  done: number
  total: number
  complete: boolean
}

function toSession(day: MarathonDay, phase: string, phaseNum: number): ModeRunSession {
  const s = day.session
  return {
    date: day.date,
    weekNum: day.weekNum,
    dayOfWeek: day.dayIndex + 1,
    type: s.type,
    typeLabel: SESSION_META[s.type]?.label ?? s.type,
    title: s.title,
    km: typeof s.km === 'number' ? s.km : null,
    pace: s.pace ?? null,
    duration: s.duration ?? null,
    description: s.description,
    structure: s.structure ?? [],
    isRest: s.type === 'rest',
    isLong: s.type === 'long',
    isRace: s.type === 'race',
    phase,
    phaseNum,
  }
}

/** Every session in the plan, in date order. */
export function planSessions(plan: MarathonPlanDefinition): ModeRunSession[] {
  return plan.weeks.flatMap(week => week.days.map(day => toSession(day, week.phase, week.phaseNum)))
}

/** The plan week containing `today`, clamped to the first and last week. */
export function currentPlanWeek(plan: MarathonPlanDefinition, today: string): number {
  const weeks = plan.weeks
  if (weeks.length === 0) return 1
  if (today < weeks[0].startDate) return weeks[0].weekNum
  for (let i = weeks.length - 1; i >= 0; i--) {
    if (today >= weeks[i].startDate) return weeks[i].weekNum
  }
  return weeks[weeks.length - 1].weekNum
}

/** Sessions that count as training (rest days excluded). */
export function countable(sessions: readonly ModeRunSession[]): ModeRunSession[] {
  return sessions.filter(session => !session.isRest)
}

export function phaseSummary(sessions: readonly ModeRunSession[], done: ReadonlySet<string>): ModePhase[] {
  const byPhase = new Map<number, ModePhase>()
  for (const session of sessions) {
    let phase = byPhase.get(session.phaseNum)
    if (!phase) {
      phase = { num: session.phaseNum, name: session.phase, firstWeek: session.weekNum, lastWeek: session.weekNum, done: 0, total: 0, complete: false }
      byPhase.set(session.phaseNum, phase)
    }
    phase.firstWeek = Math.min(phase.firstWeek, session.weekNum)
    phase.lastWeek = Math.max(phase.lastWeek, session.weekNum)
    if (session.isRest) continue
    phase.total += 1
    if (done.has(session.date)) phase.done += 1
  }
  const out = [...byPhase.values()].sort((a, b) => a.num - b.num)
  for (const phase of out) phase.complete = phase.total > 0 && phase.done === phase.total
  return out
}

/** The next training session on or after `today` that is not done yet. */
export function nextSession(sessions: readonly ModeRunSession[], done: ReadonlySet<string>, today: string): ModeRunSession | null {
  return sessions.find(session => !session.isRest && session.date >= today && !done.has(session.date)) ?? null
}

/** Whole days from `today` to `target` (negative once it has passed). */
export function daysBetween(today: string, target: string): number {
  const [ay, am, ad] = today.split('-').map(Number)
  const [by, bm, bd] = target.split('-').map(Number)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000)
}

export function sessionTargets(session: ModeRunSession): string {
  return [
    session.isRest ? null : session.typeLabel,
    session.km ? `${session.km} km` : null,
    session.duration,
    session.pace,
  ].filter(Boolean).join(' · ')
}
