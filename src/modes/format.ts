import { addDays, localISO, mondayOf, parseISO } from '../lib/dates'

export { addDays }

export function fmt(iso: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }): string {
  return parseISO(iso).toLocaleDateString(undefined, options)
}

export function weekdayLong(iso: string): string {
  return fmt(iso, { weekday: 'long' })
}

export function weekStartOf(iso: string): string {
  return localISO(mondayOf(parseISO(iso)))
}

export const DOW_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

export function ordinal(value: number): string {
  const mod100 = value % 100
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`
  const suffix = value % 10 === 1 ? 'st' : value % 10 === 2 ? 'nd' : value % 10 === 3 ? 'rd' : 'th'
  return `${value}${suffix}`
}

/** 1-based day of the year for an ISO date. */
export function dayOfYear(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1
}

export function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`
}

export function stamp(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}`
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}
