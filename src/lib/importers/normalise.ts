// ─── Workout import normalisation (Phase 3A) ─────────────────────────────────
// Pure parsing helpers shared by the CSV importers. No database or network
// access lives here: untrusted files become bounded, validated rows that the
// UI previews before anything is written.

import type { StrengthSetKind } from '../../types'
import { STRENGTH_LIMITS } from '../strengthModel'
export { STRENGTH_LIMITS }

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024
export const MAX_IMPORT_ROWS = 50_000
export const MAX_IMPORT_SESSIONS = 2_000
export const MAX_IMPORT_COLUMNS = 80
export const MAX_IMPORT_CELL_LENGTH = 4_000

export type ImportFormat = 'trakio-json' | 'hevy-csv' | 'strong-csv'

export const IMPORT_FORMAT_LABELS: Record<ImportFormat, string> = {
  'trakio-json': 'Trakio export',
  'hevy-csv': 'Hevy CSV',
  'strong-csv': 'Strong CSV',
}

export interface ImportedSet {
  position: number
  reps: number | null
  weightKg: number | null
  setKind: StrengthSetKind
  rpe: number | null
  durationSec: number | null
  distanceM: number | null
  note: string | null
}

export interface ImportedExercise {
  sourceName: string
  position: number
  notes: string | null
  sets: ImportedSet[]
}

export interface ImportedSession {
  sourceKey: string
  name: string
  notes: string | null
  startedAt: string
  endedAt: string
  durationSec: number
  timezone: string
  localDate: string
  exercises: ImportedExercise[]
}

export type ImportParseResult<T = ImportedSession> =
  | {
      ok: true
      format: ImportFormat
      sessions: T[]
      warnings: string[]
      skippedRows: number
      totalRows: number
      fileHash: string
    }
  | { ok: false; error: string }

export type ImportError = { ok: false; error: string }

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function isUnsafeKey(key: string): boolean {
  return UNSAFE_KEYS.has(key)
}

/** Rejects prototype-polluting keys anywhere in a parsed JSON value. */
export function hasUnsafeKeys(value: unknown, depth = 0): boolean {
  if (depth > 20) return true
  if (Array.isArray(value)) return value.some(item => hasUnsafeKeys(item, depth + 1))
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (isUnsafeKey(key)) return true
      if (hasUnsafeKeys((value as Record<string, unknown>)[key], depth + 1)) return true
    }
  }
  return false
}

export function byteLength(text: string): number {
  try {
    return new TextEncoder().encode(text).length
  } catch {
    return text.length * 2
  }
}

/** Rejects an oversized file before parsing it. */
export function checkImportSize(text: string, maxBytes = MAX_IMPORT_BYTES): string | null {
  if (typeof text !== 'string' || text.trim() === '') return 'That file is empty.'
  if (byteLength(text) > maxBytes) {
    return `That file is larger than ${Math.floor(maxBytes / (1024 * 1024))} MB.`
  }
  return null
}

/** Deterministic 64-bit-ish FNV-1a (two independent 32-bit lanes) as 16 hex chars. */
export function stableHash(value: string): string {
  let a = 0x811c9dc5
  let b = 0x9e3779b9
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    a ^= code
    a = Math.imul(a, 0x01000193) >>> 0
    b ^= code + i
    b = Math.imul(b, 0x85ebca6b) >>> 0
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`
}

export function normalizeNameKey(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function slugForUid(value: string): string {
  const slug = normalizeNameKey(value).replace(/\s+/g, '-').slice(0, 40)
  return slug || 'workout'
}

// ─── CSV parsing ──────────────────────────────────────────────────────────────

export interface CsvTable {
  headers: string[]
  keys: string[]
  rows: string[][]
}

/**
 * RFC 4180-ish CSV reader: quoted fields, doubled quotes, embedded newlines
 * and BOM are supported. Rows are bounded; oversized input fails clearly.
 */
export function parseCsv(text: string, options: { maxRows?: number; maxColumns?: number } = {}): CsvTable | ImportError {
  const maxRows = options.maxRows ?? MAX_IMPORT_ROWS
  const maxColumns = options.maxColumns ?? MAX_IMPORT_COLUMNS
  const source = text.replace(/^\ufeff/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  let cellStarted = false
  let i = 0

  const pushCell = () => {
    if (cell.length > MAX_IMPORT_CELL_LENGTH) throw new Error('That file contains a cell that is too long.')
    row.push(cell)
    if (row.length > maxColumns) throw new Error(`That file has more than ${maxColumns} columns.`)
    cell = ''
    cellStarted = false
  }
  const pushRow = () => {
    pushCell()
    rows.push(row)
    if (rows.length > maxRows + 1) throw new Error(`That file has more than ${maxRows} rows.`)
    row = []
  }

  try {
    while (i < source.length) {
      const ch = source[i]
      if (inQuotes) {
        if (ch === '"') {
          if (source[i + 1] === '"') {
            cell += '"'
            i += 2
            continue
          }
          inQuotes = false
          i += 1
          continue
        }
        cell += ch
        i += 1
        continue
      }
      if (ch === '"' && !cellStarted) {
        inQuotes = true
        cellStarted = true
        i += 1
        continue
      }
      if (ch === ',') {
        pushCell()
        i += 1
        continue
      }
      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && source[i + 1] === '\n') i += 1
        if (cell.length > 0 || row.length > 0) pushRow()
        i += 1
        continue
      }
      cell += ch
      cellStarted = true
      i += 1
    }
    if (inQuotes) return { ok: false, error: 'That CSV file has an unclosed quote.' }
    if (cell.length > 0 || row.length > 0) pushRow()
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'That CSV file could not be read.' }
  }

  if (rows.length === 0) return { ok: false, error: 'That file has no rows.' }
  const headerRow = rows[0].map(h => h.trim())
  if (headerRow.every(h => h === '')) return { ok: false, error: 'That file has no header row.' }
  const keys = headerRow.map(headerKey)
  if (headerRow.some((_, index) => isUnsafeKey(keys[index]))) {
    return { ok: false, error: 'That file contains an unsupported header name.' }
  }
  const dataRows = rows.slice(1).filter(r => r.some(cellValue => cellValue.trim() !== ''))
  return { headers: headerRow, keys, rows: dataRows }
}

export function headerKey(value: string): string {
  return value
    .replace(/^\ufeff/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

/** Builds a row getter from the header keys without ever reading inherited properties. */
export function makeRowReader(keys: readonly string[], row: readonly string[]): (name: string) => string {
  const index = new Map<string, number>()
  keys.forEach((key, i) => {
    if (!index.has(key)) index.set(key, i)
  })
  const map = new Map<string, string>()
  keys.forEach((key, i) => {
    if (!map.has(key)) map.set(key, (row[i] ?? '').trim())
  })
  return (name: string) => (index.has(name) ? (row[index.get(name) as number] ?? '').trim() : '')
}

// ─── Field parsing ────────────────────────────────────────────────────────────

const ISO_DATE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?)?$/i

export interface ParsedDate {
  /** ISO timestamp with an explicit offset (or UTC-style local conversion). */
  iso: string
  /** Calendar date in the file's own wall-clock day. */
  localDate: string
}

export function isValidDateParts(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): boolean {
  if (year < 1900 || year > 2100) return false
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function parseImportDate(raw: string): ParsedDate | null {
  const text = raw.trim()
  if (!text) return null
  // Full ISO strings with timezone: keep as-is after strict validation.
  const direct = Date.parse(text)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) && Number.isFinite(direct)) {
    const local = text.slice(0, 10)
    if (!isValidDateParts(Number(local.slice(0, 4)), Number(local.slice(5, 7)), Number(local.slice(8, 10)))) return null
    return { iso: new Date(direct).toISOString(), localDate: local }
  }
  const match = ISO_DATE.exec(text)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4] ?? 0)
  const minute = Number(match[5] ?? 0)
  const second = Number(match[6] ?? 0)
  if (!isValidDateParts(year, month, day, hour, minute, second)) return null
  const localDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  if (match[7]) {
    const offset = match[7].toUpperCase() === 'Z' ? 'Z' : match[7].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')
    const iso = new Date(`${localDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}${offset}`)
    if (Number.isNaN(iso.getTime())) return null
    return { iso: iso.toISOString(), localDate }
  }
  const local = new Date(year, month - 1, day, hour, minute, second)
  if (Number.isNaN(local.getTime())) return null
  return { iso: local.toISOString(), localDate }
}

/** Accepts a finite number with optional whitespace; returns null for blank or invalid. */
export function parseImportNumber(raw: string, options: { integer?: boolean; min?: number; max?: number } = {}): number | null {
  const text = raw.trim().replace(',', '.')
  if (!text) return null
  // Reject anything that is not a plain decimal number (no units, hex, exponents abuse).
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null
  const value = Number(text)
  if (!Number.isFinite(value)) return null
  if (options.integer && !Number.isInteger(value)) return null
  if (options.min !== undefined && value < options.min) return null
  if (options.max !== undefined && value > options.max) return null
  return value
}

export function parseDurationSeconds(raw: string): number | null {
  const text = raw.trim().toLowerCase()
  if (!text) return null
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const seconds = Math.round(Number(text))
    return seconds >= 0 && seconds <= STRENGTH_LIMITS.maxDurationSec ? seconds : null
  }
  // 1:23:45 or 45:30
  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(text)
  if (clock) {
    const hours = Number(clock[1] ?? 0)
    const minutes = Number(clock[2])
    const seconds = Number(clock[3])
    if (minutes > 59 || seconds > 59) return null
    const total = hours * 3600 + minutes * 60 + seconds
    return total <= STRENGTH_LIMITS.maxDurationSec ? total : null
  }
  // 1h 23m 45s or 45m
  if (/^(?:\d+\s*h)?\s*(?:\d+\s*m)?\s*(?:\d+\s*s)?$/.test(text)) {
    const h = /(\d+)\s*h/.exec(text)
    const m = /(\d+)\s*m/.exec(text)
    const s = /(\d+)\s*s/.exec(text)
    const total = Number(h?.[1] ?? 0) * 3600 + Number(m?.[1] ?? 0) * 60 + Number(s?.[1] ?? 0)
    return total <= STRENGTH_LIMITS.maxDurationSec ? total : null
  }
  return null
}

export function parseSetKind(raw: string): StrengthSetKind {
  const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, '')
  if (key === 'warmup' || key === 'w') return 'warmup'
  if (key === 'dropset' || key === 'drop') return 'drop'
  if (key === 'failure' || key === 'amrap' || key === 'f') return 'failure'
  return 'working'
}

export function clampWeightKg(value: number | null): number | null {
  if (value === null) return null
  if (!Number.isFinite(value) || value < 0 || value > STRENGTH_LIMITS.maxWeightKg) return null
  return Math.round(value * 1000) / 1000
}

export function cleanImportText(value: string | null | undefined, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, max)
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
