import { describe, expect, it } from 'vitest'
import {
  addDays, addWeeks, currentMondayISO, formatWeekRange, isValidISODate,
  localISO, mondayOf, parseISO, weekdayIndex, weekdayName, weekdayToDate,
} from './dates'

describe('dates', () => {
  it('round-trips ISO dates in local time', () => {
    const d = parseISO('2026-03-08')
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 2, 8])
    expect(localISO(d)).toBe('2026-03-08')
  })

  it('adds days and weeks across month/year and DST boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09')
    expect(addWeeks('2026-10-05', 3)).toBe('2026-10-26')
  })

  it('validates real calendar dates', () => {
    expect(isValidISODate('2026-02-28')).toBe(true)
    expect(isValidISODate('2026-02-30')).toBe(false)
    expect(isValidISODate('2026-13-01')).toBe(false)
    expect(isValidISODate('5 Oct 2026')).toBe(false)
    expect(isValidISODate('2026-2-3')).toBe(false)
  })

  it('computes Monday-based weeks', () => {
    expect(localISO(mondayOf(parseISO('2026-10-08')))).toBe('2026-10-05')
    expect(localISO(mondayOf(parseISO('2026-10-05')))).toBe('2026-10-05')
    expect(localISO(mondayOf(parseISO('2026-10-11')))).toBe('2026-10-05')
    expect(weekdayIndex(parseISO('2026-10-05'))).toBe(0)
    expect(weekdayIndex(parseISO('2026-10-11'))).toBe(6)
    expect(weekdayName(parseISO('2026-10-08'))).toBe('Thursday')
    expect(currentMondayISO(new Date(2026, 9, 8))).toBe('2026-10-05')
  })

  it('maps weekdays onto a week start', () => {
    expect(weekdayToDate('2026-10-05', 'Monday')).toBe('2026-10-05')
    expect(weekdayToDate('2026-10-05', 'Sunday')).toBe('2026-10-11')
    expect(weekdayToDate('2026-10-05', 'Thursday')).toBe('2026-10-08')
  })

  it('formats week ranges across months and years', () => {
    expect(formatWeekRange('2026-10-05')).toBe('5 – 11 Oct 2026')
    expect(formatWeekRange('2026-10-26')).toBe('26 Oct – 1 Nov 2026')
    expect(formatWeekRange('2026-12-28')).toBe('28 Dec 2026 – 3 Jan 2027')
  })
})
