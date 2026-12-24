import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: {}, supabaseUrl: 'https://project.supabase.co' }))
vi.mock('./auth', () => ({ getAuthUserId: vi.fn() }))

import { formatPace, paceSecondsPerKm, validateRunLogInput } from './runLogs'

describe('run log validation', () => {
  it('converts km and minutes and keeps empty fields as null', () => {
    expect(validateRunLogInput({ distanceKm: '12.5', minutes: '62', notes: '  Felt good  ' })).toEqual({
      ok: true, value: { distanceM: 12500, durationS: 3720, notes: 'Felt good' },
    })
    expect(validateRunLogInput({ distanceKm: '', minutes: '', notes: '' })).toEqual({
      ok: true, value: { distanceM: null, durationS: null, notes: null },
    })
    expect(validateRunLogInput({ distanceKm: '10,2', minutes: '', notes: '' })).toMatchObject({ ok: true, value: { distanceM: 10200 } })
  })

  it('rejects out-of-range or non-numeric values', () => {
    expect(validateRunLogInput({ distanceKm: '250', minutes: '', notes: '' }).ok).toBe(false)
    expect(validateRunLogInput({ distanceKm: 'far', minutes: '', notes: '' }).ok).toBe(false)
    expect(validateRunLogInput({ distanceKm: '', minutes: '-5', notes: '' }).ok).toBe(false)
  })

  it('caps notes at 500 characters', () => {
    const result = validateRunLogInput({ distanceKm: '', minutes: '', notes: 'x'.repeat(600) })
    expect(result.ok && result.value.notes?.length).toBe(500)
  })

  it('computes and formats pace', () => {
    expect(paceSecondsPerKm({ distanceM: 10000, durationS: 3000 })).toBe(300)
    expect(formatPace(300)).toBe('5:00/km')
    expect(formatPace(paceSecondsPerKm({ distanceM: 0, durationS: 100 }))).toBe('')
  })
})
