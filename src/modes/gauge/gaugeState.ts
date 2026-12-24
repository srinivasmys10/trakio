import { isValidISODate } from '../../lib/dates'
import type { Json } from '../../types/supabase'
import { readCheckIn, type GaugeCheckIn, type GaugeStorage } from './model'

// ─── Gauge account payload + local cache helpers ─────────────────────────────
// The server row stores all dated check-ins in one small object:
//   { "v": 1, "checkIns": { "2026-12-25": { sleep, energy, freshness } } }
// Local per-date keys remain the offline cache for the same data.

export type GaugeCheckIns = Record<string, GaugeCheckIn>

interface StorageWithKeys extends GaugeStorage {
  readonly length: number
  key(index: number): string | null
}

function hasKeys(storage: GaugeStorage | null): storage is StorageWithKeys {
  if (!storage) return false
  const candidate = storage as Partial<StorageWithKeys>
  return typeof candidate.key === 'function' && typeof candidate.length === 'number'
}

export function localGaugeKeyPrefix(userId: string | null): string {
  return `trakio:gauge:checkin:${userId ?? 'guest'}:`
}

function isLevel(value: unknown): value is 1 | 2 | 3 {
  return value === 1 || value === 2 || value === 3
}

/** Validates a server payload into dated check-ins, dropping anything malformed. */
export function sanitizeGaugePayload(raw: unknown): GaugeCheckIns {
  const out: GaugeCheckIns = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const source = raw as Record<string, unknown>
  if (source.v !== 1) return out
  if (!source.checkIns || typeof source.checkIns !== 'object' || Array.isArray(source.checkIns)) return out
  for (const [date, value] of Object.entries(source.checkIns as Record<string, unknown>)) {
    if (!isValidISODate(date) || !value || typeof value !== 'object' || Array.isArray(value)) continue
    const row = value as Record<string, unknown>
    if (!isLevel(row.sleep) || !isLevel(row.energy) || !isLevel(row.freshness)) continue
    out[date] = { date, sleep: row.sleep, energy: row.energy, freshness: row.freshness }
  }
  return out
}

/** Small stable JSON payload; keeps the newest 365 dates to stay well under the DB limit. */
export function gaugePayload(checkIns: GaugeCheckIns): Json {
  const dates = Object.keys(checkIns).filter(isValidISODate).sort().slice(-365)
  const clean: Record<string, { sleep: number; energy: number; freshness: number }> = {}
  for (const date of dates) {
    const entry = checkIns[date]
    if (!entry) continue
    clean[date] = { sleep: entry.sleep, energy: entry.energy, freshness: entry.freshness }
  }
  return { v: 1, checkIns: clean }
}

/** Reads every cached check-in for this user from per-date local keys. */
export function scanLocalCheckIns(storage: GaugeStorage | null, userId: string | null): GaugeCheckIns {
  if (!hasKeys(storage)) return {}
  const prefix = localGaugeKeyPrefix(userId)
  const dates: string[] = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (key?.startsWith(prefix)) dates.push(key.slice(prefix.length))
  }
  const out: GaugeCheckIns = {}
  for (const date of dates) {
    const checkIn = readCheckIn(storage, userId, date)
    if (checkIn) out[date] = checkIn
  }
  return out
}

/** Replaces the user's cached check-ins with a server snapshot. */
export function replaceLocalCheckIns(storage: GaugeStorage | null, userId: string | null, checkIns: GaugeCheckIns): void {
  if (!hasKeys(storage)) return
  const prefix = localGaugeKeyPrefix(userId)
  const stale: string[] = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (key?.startsWith(prefix)) stale.push(key)
  }
  try {
    for (const key of stale) storage.removeItem(key)
    for (const [date, entry] of Object.entries(checkIns)) {
      storage.setItem(`${prefix}${date}`, JSON.stringify(entry))
    }
  } catch {
    /* storage can be blocked; the in-memory state still works */
  }
}
