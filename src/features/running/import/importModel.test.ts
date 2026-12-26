import { describe, expect, it } from 'vitest'
import { duplicateNotice, formatName } from './importModel'
import { safeFileName } from '../../../lib/native/shareFile'

const run = { id: 'x', title: 'Morning Run', startedAt: '2026-12-26T19:30:00.000Z', distanceM: 5012, movingS: 1800 }

describe('duplicateNotice', () => {
  it('blocks saving the same file twice', () => {
    expect(duplicateNotice({ kind: 'same_file', run })).toEqual({ text: 'You’ve already imported this file as “Morning Run”.', blocksSave: true })
  })

  it('warns about a similar run but allows importing anyway', () => {
    const notice = duplicateNotice({ kind: 'similar', run }, 'Australia/Sydney')
    expect(notice?.blocksSave).toBe(false)
    expect(notice?.text).toContain('5.01 km, Sun 27 Dec 2026 · 6:30 am')
  })

  it('says nothing when there is no match', () => {
    expect(duplicateNotice(null)).toBeNull()
  })
})

describe('names', () => {
  it('formats the file type', () => {
    expect(formatName('fit')).toBe('FIT')
  })

  it('keeps file names safe on every file system', () => {
    expect(safeFileName('trakio-2026-12-27-0630-run.tcx')).toBe('trakio-2026-12-27-0630-run.tcx')
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd')
    expect(safeFileName('Café run: 5 km?.gpx')).toBe('Cafe-run-5-km-.gpx')
    expect(safeFileName('')).toBe('trakio-file')
  })
})
