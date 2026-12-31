import { addDays, isValidISODate, parseISO, weekdayIndex, weekdayToDate } from './dates'
import type { StrengthDraft } from './offline/strengthDraftStore'
import { WEEKDAYS, type StrengthSession, type Weekday } from '../types'

// ─── Strength entries on planner days ────────────────────────────────────────
// Saved sessions live on their local date. An in-progress draft lives on the
// planned day it was launched from when it has an origin, otherwise on the
// date it started. These pure helpers bucket both into one week for the hub.

export function strengthWeekdayForDate(localDate: string): Weekday | null {
  if (!isValidISODate(localDate)) return null
  return WEEKDAYS[weekdayIndex(parseISO(localDate))]
}

/** Planner date an in-progress draft belongs to, or null when it is invalid. */
export function strengthDraftTargetDate(draft: StrengthDraft): string | null {
  if (draft.originWeekStart && draft.originWeekday && isValidISODate(draft.originWeekStart)) {
    return weekdayToDate(draft.originWeekStart, draft.originWeekday)
  }
  return isValidISODate(draft.localDate) ? draft.localDate : null
}

export interface WeekStrengthBuckets {
  sessionsByDay: Record<Weekday, StrengthSession[]>
  draftDay: Weekday | null
}

export function groupStrengthForWeek(
  weekStart: string,
  sessions: readonly StrengthSession[],
  draft: StrengthDraft | null,
): WeekStrengthBuckets {
  const sessionsByDay = Object.fromEntries(
    WEEKDAYS.map(day => [day, [] as StrengthSession[]]),
  ) as Record<Weekday, StrengthSession[]>
  const weekEnd = addDays(weekStart, 6)

  for (const session of sessions) {
    if (session.localDate < weekStart || session.localDate > weekEnd) continue
    const day = strengthWeekdayForDate(session.localDate)
    if (day) sessionsByDay[day].push(session)
  }
  for (const day of WEEKDAYS) {
    sessionsByDay[day].sort((a, b) => b.startedAt.localeCompare(a.startedAt) || a.id.localeCompare(b.id))
  }

  let draftDay: Weekday | null = null
  if (draft) {
    const target = strengthDraftTargetDate(draft)
    if (target && target >= weekStart && target <= weekEnd) {
      draftDay = strengthWeekdayForDate(target)
    }
  }
  return { sessionsByDay, draftDay }
}
