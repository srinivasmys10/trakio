import { displayWeight, toKg, weightUnit, type Units } from './units'

function trim(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '—'
  const rounded = Math.round(value * 10 ** decimals) / 10 ** decimals
  return String(rounded)
}

/** Canonical kg formatted in the chosen display unit (e.g. "60 kg" / "132.3 lb"). */
export function formatWeightKg(kg: number | null, units: Units, decimals = 1): string {
  if (kg === null || !Number.isFinite(kg)) return 'Bodyweight'
  return `${trim(displayWeight(kg, units), decimals)} ${weightUnit(units)}`
}

/** Canonical kg number in the display unit, rounded for compact summaries. */
export function formatWeightValue(kg: number | null, units: Units, decimals = 0): string {
  if (kg === null || !Number.isFinite(kg)) return ''
  return trim(displayWeight(kg, units), decimals)
}

export function formatVolumeKg(volumeKg: number, units: Units): string {
  const value = displayWeight(volumeKg, units)
  if (value >= 10000) return `${trim(value / 1000, 1)}k ${weightUnit(units)}`
  return `${trim(value, 0)} ${weightUnit(units)}`
}

export function formatSetSummary(set: {
  reps: number | null
  weightKg: number | null
  durationSec?: number | null
  distanceM?: number | null
}, units: Units): string {
  const parts: string[] = []
  if (set.reps !== null) parts.push(`${set.reps} reps`)
  if (set.weightKg !== null) parts.push(formatWeightKg(set.weightKg, units))
  if (set.durationSec !== null && set.durationSec !== undefined) parts.push(`${set.durationSec}s`)
  if (set.distanceM !== null && set.distanceM !== undefined) parts.push(`${set.distanceM} m`)
  return parts.join(' · ') || 'Not logged'
}

/** Rounds and clamps a user-entered display weight into canonical kg. */
export function parseWeightInput(value: string, units: Units): number | null {
  const trimmed = value.trim().replace(',', '.')
  if (!trimmed) return null
  const numeric = Number(trimmed)
  if (!Number.isFinite(numeric)) return null
  const kg = toKg(numeric, units)
  return Math.round(kg * 1000) / 1000
}

export function weightInputFromKg(kg: number | null, units: Units): string {
  if (kg === null || !Number.isFinite(kg)) return ''
  const value = displayWeight(kg, units)
  return String(Math.round(value * 100) / 100)
}
