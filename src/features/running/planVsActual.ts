import type { MarathonPlanDefinition } from '../../data/marathonPlan'
import type { WeekStat } from './stats'

// ─── Plan vs actual (pure) ────────────────────────────────────────────────────
// "Planned" is the sum of the plan's session distances for each week; "due" is
// the part of it scheduled on or before today, so the current week is judged
// fairly mid-week. "Actual" is every run in the week, with or without the plan.

export interface PlanWeek {
  /** Monday of the week (YYYY-MM-DD). */
  weekStart: string
  plannedM: number
  /** Planned distance scheduled on or before today. */
  dueM: number
}

export interface PlanComparison {
  /** One entry per chart week; null where the week is outside the plan. */
  weeks: (PlanWeek | null)[]
  /** Totals over chart weeks that are in the plan. */
  plannedM: number
  dueM: number
  actualM: number
  /** Actual as a share of due, rounded %; null when nothing is due yet. */
  pctOfDue: number | null
  /** Plan weeks in the range that are finished and reached at least 90% of plan. */
  weeksOnTarget: number
  /** Finished plan weeks in the range. */
  weeksFinished: number
  thisWeek: PlanWeek | null
}

/** Share of plan that counts as "on target" for a finished week. */
export const ON_TARGET_SHARE = 0.9

/** Planned and due distance per plan week, keyed by the week's Monday. */
export function plannedByWeek(plan: MarathonPlanDefinition, today: string): Map<string, PlanWeek> {
  const byWeek = new Map<string, PlanWeek>()
  for (const week of plan.weeks) {
    let plannedM = 0
    let dueM = 0
    for (const day of week.days) {
      if (day.session.type === 'rest' || !day.session.km) continue
      const metres = Math.round(day.session.km * 1000)
      plannedM += metres
      if (day.date <= today) dueM += metres
    }
    const weekStart = week.days[0].date
    byWeek.set(weekStart, { weekStart, plannedM, dueM })
  }
  return byWeek
}

/** Lines the plan up with the chart weeks. Returns null when no chart week is in the plan. */
export function comparePlan(
  weeks: readonly WeekStat[],
  plan: MarathonPlanDefinition | null,
  today: string,
): PlanComparison | null {
  if (!plan) return null
  const planned = plannedByWeek(plan, today)
  const aligned = weeks.map(week => planned.get(week.weekStart) ?? null)
  if (aligned.every(entry => entry === null || entry.plannedM === 0)) return null

  let plannedM = 0
  let dueM = 0
  let actualM = 0
  let weeksOnTarget = 0
  let weeksFinished = 0
  weeks.forEach((week, i) => {
    const entry = aligned[i]
    if (!entry) return
    plannedM += entry.plannedM
    dueM += entry.dueM
    actualM += week.distanceM
    const finished = i < weeks.length - 1
    if (finished && entry.plannedM > 0) {
      weeksFinished++
      if (week.distanceM >= entry.plannedM * ON_TARGET_SHARE) weeksOnTarget++
    }
  })

  return {
    weeks: aligned,
    plannedM,
    dueM,
    actualM,
    pctOfDue: dueM > 0 ? Math.round((actualM / dueM) * 100) : null,
    weeksOnTarget,
    weeksFinished,
    thisWeek: aligned[aligned.length - 1] ?? null,
  }
}
