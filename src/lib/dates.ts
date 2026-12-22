// ─── Local-time date helpers ──────────────────────────────────────────────────
// ALL conversions use local year/month/day — never `new Date("YYYY-MM-DD")`
// (which parses as UTC and can shift a week_start onto the wrong day).

export const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const

export const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

export const DOW_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
const DOW_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
const DOW_OFFSET: Record<string, number> = {
  Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4, Saturday: 5, Sunday: 6,
}

/** "YYYY-MM-DD" from local date parts. */
export function localISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Parse "YYYY-MM-DD" into a LOCAL midnight Date. */
export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Add `n` days to an ISO date string. */
export function addDays(iso: string, n: number): string {
  const d = parseISO(iso)
  d.setDate(d.getDate() + n)
  return localISO(d)
}

/** Add `n` weeks to an ISO date string. */
export function addWeeks(iso: string, n: number): string {
  return addDays(iso, n * 7)
}

/** True only for real calendar dates formatted "YYYY-MM-DD". */
export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = parseISO(value)
  return localISO(d) === value
}

/** Monday of the week containing `d`, at local midnight. */
export function mondayOf(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = copy.getDay() // 0 = Sun
  const diff = dow === 0 ? -6 : 1 - dow
  copy.setDate(copy.getDate() + diff)
  return copy
}

/** ISO date of the Monday of the current week (local time). */
export function currentMondayISO(now: Date = new Date()): string {
  return localISO(mondayOf(now))
}

/** Monday-anchored weekday index: Mon=0 … Sun=6. */
export function weekdayIndex(d: Date): number {
  return (d.getDay() + 6) % 7
}

/** Full weekday name for `d` (local time). */
export function weekdayName(d: Date): string {
  return DOW_FULL[weekdayIndex(d)]
}

/** Local ISO date for `weekday` within the week starting `weekStart`. */
export function weekdayToDate(weekStart: string, weekday: string): string {
  return addDays(weekStart, DOW_OFFSET[weekday] ?? 0)
}

/** Day of month + short month, e.g. "14 Sep". */
export function formatDayMonth(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS_SHORT[Number(m) - 1]}`
}

/** Long date, e.g. "Sun 4 Apr 2027". */
export function formatDateFull(iso: string): string {
  const d = parseISO(iso)
  const dow = DOW_LABELS[weekdayIndex(d)]
  return `${dow} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`
}

/** Short date with year, e.g. "14 Sep 2026". */
export function formatDateMedium(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS_SHORT[Number(m) - 1]} ${y}`
}

/** Whole days from today to `iso` (negative when in the past). */
export function daysUntil(iso: string, now: Date = new Date()): number {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const target = parseISO(iso)
  return Math.ceil((target.getTime() - start.getTime()) / 86400000)
}

/** "14 Sep – 20 Sep 2026" for the week starting `iso`. */
export function formatWeekRange(iso: string): string {
  const start = parseISO(iso)
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
  const sy = start.getFullYear(), ey = end.getFullYear()
  const sm = MONTHS_SHORT[start.getMonth()], em = MONTHS_SHORT[end.getMonth()]
  if (sy === ey && sm === em) {
    return `${start.getDate()} – ${end.getDate()} ${sm} ${sy}`
  }
  if (sy === ey) {
    return `${start.getDate()} ${sm} – ${end.getDate()} ${em} ${sy}`
  }
  return `${start.getDate()} ${sm} ${sy} – ${end.getDate()} ${em} ${ey}`
}
