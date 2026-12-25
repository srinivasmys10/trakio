import { describe, expect, it } from 'vitest'
import { checkInStorageKey, type GaugeStorage } from './model'
import {
  gaugePayload, replaceLocalCheckIns, sanitizeGaugePayload, scanLocalCheckIns,
  type GaugeCheckIns,
} from './gaugeState'

class MemoryStorage implements GaugeStorage {
  private map = new Map<string, string>()
  get length() { return this.map.size }
  key(index: number) { return [...this.map.keys()][index] ?? null }
  getItem(key: string) { return this.map.get(key) ?? null }
  setItem(key: string, value: string) { this.map.set(key, value) }
  removeItem(key: string) { this.map.delete(key) }
}

const checkIn = { date: '2026-12-25', sleep: 2 as const, energy: 2 as const, freshness: 3 as const }

describe('Gauge account payload', () => {
  it('sanitizes a versioned check-in map and drops malformed rows or dates', () => {
    const raw = {
      v: 1,
      checkIns: {
        '2026-12-25': { sleep: 2, energy: 2, freshness: 3 },
        '2026-02-30': { sleep: 2, energy: 2, freshness: 3 },
        '2026-12-26': { sleep: 9, energy: 2, freshness: 3 },
        'bad': { sleep: 2, energy: 2, freshness: 3 },
      },
    }
    expect(sanitizeGaugePayload(raw)).toEqual({ '2026-12-25': checkIn })
    expect(sanitizeGaugePayload({ v: 2, checkIns: {} })).toEqual({})
    expect(sanitizeGaugePayload([])).toEqual({})
    expect(sanitizeGaugePayload(null)).toEqual({})
  })

  it('round-trips through a compact payload with sorted dates', () => {
    const state: GaugeCheckIns = {
      '2026-12-26': { ...checkIn, date: '2026-12-26' },
      '2026-12-25': checkIn,
      'not-a-date': checkIn,
    }
    const payload = gaugePayload(state)
    expect(payload).toEqual({
      v: 1,
      checkIns: {
        '2026-12-25': { sleep: 2, energy: 2, freshness: 3 },
        '2026-12-26': { sleep: 2, energy: 2, freshness: 3 },
      },
    })
    expect(sanitizeGaugePayload(payload)).toEqual({
      '2026-12-25': checkIn,
      '2026-12-26': { ...checkIn, date: '2026-12-26' },
    })
  })

  it('scans and replaces only this user’s cached check-ins', () => {
    const storage = new MemoryStorage()
    storage.setItem(checkInStorageKey('user-1', '2026-12-24'), JSON.stringify({ ...checkIn, date: '2026-12-24' }))
    storage.setItem(checkInStorageKey('user-2', '2026-12-24'), JSON.stringify({ ...checkIn, date: '2026-12-24' }))
    storage.setItem('trakio_theme', 'dark')

    expect(Object.keys(scanLocalCheckIns(storage, 'user-1'))).toEqual(['2026-12-24'])
    expect(Object.keys(scanLocalCheckIns(storage, 'user-2'))).toEqual(['2026-12-24'])

    replaceLocalCheckIns(storage, 'user-1', { '2026-12-25': checkIn })
    expect(scanLocalCheckIns(storage, 'user-1')).toEqual({ '2026-12-25': checkIn })
    expect(Object.keys(scanLocalCheckIns(storage, 'user-2'))).toEqual(['2026-12-24'])
    expect(storage.getItem('trakio_theme')).toBe('dark')
  })
})
