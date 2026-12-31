import { EQUIPMENT_OPTIONS } from './exerciseMetadata'
import { GYM_PLACE_LIMITS, GYM_PLACE_UUID_PATTERN, cleanNumberList } from './gymPlaceConstants'
import type { GymPlace, GymPlaceInput } from '../types'

const EQUIPMENT_SET = new Set<string>(EQUIPMENT_OPTIONS)

// ─── Gym place model and validation (Phase 3C) ────────────────────────────────
// Lightweight constants, validation, sanitising and parsing shared by the
// initial-bundle filter layer, the offline mutation validator and the write
// layer without pulling network/offline write code into the initial bundle.

// ─── Gym places and equipment profiles (Phase 3C) ────────────────────────────
// Named, owner-only places describing available equipment, plates, bar and
// dumbbells. Reads are network-first with an offline cache; writes validate
// against the same limits as the database and queue when offline.

export function newGymPlaceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    /* fall through */
  }
  const hex = () => Math.floor(Math.random() * 16).toString(16)
  const block = (length: number) => Array.from({ length }, hex).join('')
  return `${block(8)}-${block(4)}-4${block(3)}-a${block(3)}-${block(12)}`
}

export function normalizeEquipment(values: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of values) {
    const value = raw.trim().toLowerCase()
    if (!value || seen.has(value) || !EQUIPMENT_SET.has(value)) continue
    seen.add(value)
    out.push(value)
    if (out.length >= GYM_PLACE_LIMITS.equipment) break
  }
  return out
}

/** Validates a gym place before writing, mirroring DB checks with friendly copy. */
export function validateGymPlaceInput(input: GymPlaceInput): string | null {
  if (!GYM_PLACE_UUID_PATTERN.test(input.id)) return 'That gym place id is invalid.'
  const name = input.name.trim()
  if (!name) return 'Give the gym place a name.'
  if (name.length > GYM_PLACE_LIMITS.name) return `Keep the name to ${GYM_PLACE_LIMITS.name} characters.`
  if (!Array.isArray(input.equipment) || input.equipment.length > GYM_PLACE_LIMITS.equipment) {
    return `Choose up to ${GYM_PLACE_LIMITS.equipment} equipment types.`
  }
  if (input.equipment.some(item => typeof item !== 'string' || !EQUIPMENT_SET.has(item))) {
    return 'Choose valid equipment types.'
  }
  if (!Array.isArray(input.plates) || input.plates.length > GYM_PLACE_LIMITS.plates) {
    return `Use up to ${GYM_PLACE_LIMITS.plates} plates.`
  }
  if (input.plates.some(value => !Number.isFinite(value) || value <= 0 || value > GYM_PLACE_LIMITS.value)) {
    return 'Plates must be between 0 and 500 kg.'
  }
  if (input.barKg !== null && (!Number.isFinite(input.barKg) || input.barKg < 0 || input.barKg > GYM_PLACE_LIMITS.value)) {
    return 'Bar weight must be between 0 and 500 kg.'
  }
  if (!Array.isArray(input.dumbbellsKg) || input.dumbbellsKg.length > GYM_PLACE_LIMITS.dumbbells) {
    return `Use up to ${GYM_PLACE_LIMITS.dumbbells} dumbbell weights.`
  }
  if (input.dumbbellsKg.some(value => !Number.isFinite(value) || value <= 0 || value > GYM_PLACE_LIMITS.value)) {
    return 'Dumbbell weights must be between 0 and 500 kg.'
  }
  return null
}

/** Cleans a validated input: trims name, dedupes and orders weights. */
export function sanitizeGymPlaceInput(input: GymPlaceInput): GymPlaceInput {
  const plates = cleanNumberList(input.plates)
  const dumbbells = cleanNumberList(input.dumbbellsKg).sort((a, b) => a - b)
  return {
    id: input.id,
    name: input.name.trim().replace(/\s+/g, ' '),
    equipment: normalizeEquipment(input.equipment),
    plates,
    barKg: input.barKg === null ? null : Math.round(input.barKg * 1000) / 1000,
    dumbbellsKg: dumbbells,
  }
}

// ─── Parsing form fields ──────────────────────────────────────────────────────

export type NumberListResult = { ok: true; values: number[] } | { ok: false; error: string }

/** Parses comma/space-separated weights typed by a user. */
export function parseGymNumberList(
  text: string,
  options: { label: string; maxItems: number; allowZero?: boolean },
): NumberListResult {
  const tokens = text.split(/[\s,;]+/).map(token => token.trim()).filter(Boolean)
  if (tokens.length > options.maxItems) {
    return { ok: false, error: `Use up to ${options.maxItems} ${options.label}.` }
  }
  const values: number[] = []
  for (const token of tokens) {
    if (!/^\d+(?:\.\d+)?$/.test(token)) {
      return { ok: false, error: `“${token}” is not a valid ${options.label.replace(/s$/, '')} weight.` }
    }
    const value = Number(token)
    const min = options.allowZero ? 0 : 0.0001
    if (!Number.isFinite(value) || value < min || value > GYM_PLACE_LIMITS.value) {
      return { ok: false, error: `Weights must be between ${options.allowZero ? 0 : '0'} and ${GYM_PLACE_LIMITS.value} kg.` }
    }
    values.push(value)
  }
  return { ok: true, values }
}

export function parseBarWeight(text: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = text.trim()
  if (!trimmed) return { ok: true, value: null }
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return { ok: false, error: 'Enter a bar weight in kg, or leave it empty.' }
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0 || value > GYM_PLACE_LIMITS.value) {
    return { ok: false, error: 'Bar weight must be between 0 and 500 kg.' }
  }
  return { ok: true, value }
}

export function formatGymNumberList(values: readonly number[]): string {
  return values.map(value => String(value)).join(', ')
}


export function placeEquipmentLabel(place: Pick<GymPlace, 'equipment'>): string {
  if (place.equipment.length === 0) return 'No equipment listed'
  return place.equipment.map(item => item.charAt(0).toUpperCase() + item.slice(1)).join(', ')
}
