import type { BodyMeasurement, BodyMetric, BodyMetricUnit, BodySide } from '../types'
import { displayLength, displayWeight, lengthUnit, toCm, toKg, weightUnit, type Units } from './units'

// ─── Body measurement definitions and conversion helpers (Phase 1D) ──────────
// Values are stored canonically: kg for bodyweight, cm for lengths, % for body
// fat. Display conversion happens only at the edge via the shared units module.

export interface BodyMetricDefinition {
  id: BodyMetric
  label: string
  shortLabel: string
  unit: BodyMetricUnit
  min: number
  max: number
  step: number
  placeholder: string
  /** 'weight' and 'length' convert for imperial display; others never do. */
  kind: 'weight' | 'length' | 'percent' | 'pressure' | 'rate'
  /** Supports left/right side values. */
  sided: boolean
}

export const BODY_METRIC_DEFINITIONS: readonly BodyMetricDefinition[] = [
  { id: 'bodyweight',     label: 'Bodyweight',      shortLabel: 'Weight',       unit: 'kg',   min: 20,  max: 500, step: 0.1, placeholder: 'e.g. 72.5', kind: 'weight',   sided: false },
  { id: 'neck',           label: 'Neck',            shortLabel: 'Neck',         unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 38',   kind: 'length',   sided: false },
  { id: 'shoulders',      label: 'Shoulders',       shortLabel: 'Shoulders',    unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 120',  kind: 'length',   sided: false },
  { id: 'chest',          label: 'Chest',           shortLabel: 'Chest',        unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 102',  kind: 'length',   sided: false },
  { id: 'upper_arm',      label: 'Upper arm',       shortLabel: 'Upper arm',    unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 36',   kind: 'length',   sided: true  },
  { id: 'forearm',        label: 'Forearm',         shortLabel: 'Forearm',      unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 29',   kind: 'length',   sided: true  },
  { id: 'waist',          label: 'Waist',           shortLabel: 'Waist',        unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 82',   kind: 'length',   sided: false },
  { id: 'hips',           label: 'Hips',            shortLabel: 'Hips',         unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 96',   kind: 'length',   sided: false },
  { id: 'thigh',          label: 'Thigh',           shortLabel: 'Thigh',        unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 58',   kind: 'length',   sided: true  },
  { id: 'calf',           label: 'Calf',            shortLabel: 'Calf',         unit: 'cm',   min: 5,   max: 300, step: 0.1, placeholder: 'e.g. 38',   kind: 'length',   sided: true  },
  { id: 'body_fat',       label: 'Body fat',        shortLabel: 'Body fat',     unit: '%',    min: 1,   max: 75,  step: 0.1, placeholder: 'e.g. 18',   kind: 'percent',  sided: false },
  { id: 'blood_pressure', label: 'Blood pressure',  shortLabel: 'Blood pressure', unit: 'mmHg', min: 60, max: 260, step: 1, placeholder: 'e.g. 120', kind: 'pressure', sided: false },
  { id: 'resting_pulse',  label: 'Resting pulse',   shortLabel: 'Pulse',        unit: 'bpm',  min: 20,  max: 250, step: 1, placeholder: 'e.g. 64',   kind: 'rate',     sided: false },
]

export const BODY_METRICS: readonly BodyMetric[] = BODY_METRIC_DEFINITIONS.map(metric => metric.id)
export const MAX_BODY_NOTE_LENGTH = 500

export function isBodyMetric(value: unknown): value is BodyMetric {
  return typeof value === 'string' && BODY_METRIC_DEFINITIONS.some(definition => definition.id === value)
}

export function isBodyMetricUnit(value: unknown): value is BodyMetricUnit {
  return value === 'kg' || value === 'cm' || value === '%' || value === 'mmHg' || value === 'bpm'
}

export function isBodySide(value: unknown): value is BodySide {
  return value === 'left' || value === 'right'
}

export function bodyMetricDefinition(metric: BodyMetric): BodyMetricDefinition {
  return BODY_METRIC_DEFINITIONS.find(definition => definition.id === metric) ?? BODY_METRIC_DEFINITIONS[0]
}

export function metricCanonicalUnit(metric: BodyMetric): BodyMetricUnit {
  return bodyMetricDefinition(metric).unit
}

/** Unit shown for a metric under the current display preference. */
export function bodyMetricDisplayUnit(metric: BodyMetric, units: Units): string {
  const definition = bodyMetricDefinition(metric)
  if (definition.kind === 'weight') return weightUnit(units)
  if (definition.kind === 'length') return lengthUnit(units)
  if (definition.kind === 'pressure') return 'mmHg'
  if (definition.kind === 'rate') return 'bpm'
  return '%'
}

/** Canonical stored value → display-unit value (unrounded). */
export function bodyValueToDisplay(metric: BodyMetric, canonicalValue: number, units: Units): number {
  const kind = bodyMetricDefinition(metric).kind
  if (kind === 'weight') return displayWeight(canonicalValue, units)
  if (kind === 'length') return displayLength(canonicalValue, units)
  return canonicalValue
}

/** User-entered display-unit value → canonical stored value (unrounded). */
export function bodyValueFromDisplay(metric: BodyMetric, displayValue: number, units: Units): number {
  const kind = bodyMetricDefinition(metric).kind
  if (kind === 'weight') return toKg(displayValue, units)
  if (kind === 'length') return toCm(displayValue, units)
  return displayValue
}

function trimNumber(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '—'
  const rounded = Math.round(value * 10 ** decimals) / 10 ** decimals
  return Number.isInteger(rounded) ? String(rounded) : String(rounded)
}

export function formatBodyValue(
  metric: BodyMetric,
  canonicalValue: number,
  units: Units,
  decimals = 1,
  secondaryValue: number | null = null,
): string {
  const value = bodyValueToDisplay(metric, canonicalValue, units)
  const unit = bodyMetricDisplayUnit(metric, units)
  if (metric === 'blood_pressure' && secondaryValue !== null) {
    return `${trimNumber(value, 0)}/${trimNumber(secondaryValue, 0)} ${unit}`
  }
  if (unit === '%') return `${trimNumber(value, decimals)}%`
  return `${trimNumber(value, decimals)} ${unit}`
}

/** Validates a canonical measurement value against its metric range. */
export function validateBodyValue(metric: BodyMetric, canonicalValue: number): string | null {
  if (typeof canonicalValue !== 'number' || !Number.isFinite(canonicalValue)) {
    return 'Enter a number.'
  }
  const definition = bodyMetricDefinition(metric)
  if (canonicalValue < definition.min || canonicalValue > definition.max) {
    return `${definition.label} must be between ${definition.min} and ${definition.max} ${definition.unit}.`
  }
  return null
}

export interface BodyMeasurementDraftInput {
  metric: BodyMetric
  measured_on: string
  value: number
  unit: BodyMetricUnit
  secondary_value?: number | null
  side?: BodySide | null
  note?: string | null
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (year < 1900 || year > 2100) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
}

/** Client/server validation for a new or edited body measurement. */
export function validateBodyMeasurementInput(input: BodyMeasurementDraftInput): string | null {
  if (!isBodyMetric(input.metric)) return 'Choose a valid measurement type.'
  const expectedUnit = metricCanonicalUnit(input.metric)
  if (input.unit !== expectedUnit) return `Use ${expectedUnit} for ${bodyMetricDefinition(input.metric).label}.`
  if (!isValidIsoDate(input.measured_on)) return 'Choose a valid date.'
  const valueError = validateBodyValue(input.metric, input.value)
  if (valueError) return valueError
  if (input.metric === 'blood_pressure') {
    if (typeof input.secondary_value !== 'number' || !Number.isFinite(input.secondary_value)
      || input.secondary_value < 30 || input.secondary_value > 180) {
      return 'Enter a diastolic value between 30 and 180 mmHg.'
    }
  } else if (input.secondary_value !== undefined && input.secondary_value !== null) {
    if (typeof input.secondary_value !== 'number' || !Number.isFinite(input.secondary_value)
      || input.secondary_value <= 0 || input.secondary_value > 500) {
      return 'Secondary value is out of range.'
    }
  }
  if (input.side !== undefined && input.side !== null && !isBodySide(input.side)) {
    return 'Choose a valid side.'
  }
  if (input.note !== undefined && input.note !== null && input.note.length > MAX_BODY_NOTE_LENGTH) {
    return `Keep notes under ${MAX_BODY_NOTE_LENGTH} characters.`
  }
  return null
}

export function normalizeBodyNote(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, MAX_BODY_NOTE_LENGTH) : null
}

/** Newest first, stable for same-day entries (latest created wins). */
export function sortBodyMeasurements<T extends Pick<BodyMeasurement, 'measured_on' | 'created_at' | 'id'>>(items: readonly T[]): T[] {
  return [...items].sort((a, b) =>
    b.measured_on.localeCompare(a.measured_on)
    || b.created_at.localeCompare(a.created_at)
    || a.id.localeCompare(b.id))
}

export function measurementsForMetric(
  measurements: readonly BodyMeasurement[],
  metric: BodyMetric,
): BodyMeasurement[] {
  return sortBodyMeasurements(measurements.filter(item => item.metric === metric))
}

export interface MetricTrend {
  latest: BodyMeasurement | null
  previous: BodyMeasurement | null
  delta: number | null
  /** Chronological series (oldest first) for charting. */
  series: BodyMeasurement[]
}

export function metricTrend(measurements: readonly BodyMeasurement[], metric: BodyMetric): MetricTrend {
  const sorted = measurementsForMetric(measurements, metric)
  const latest = sorted[0] ?? null
  const previous = sorted[1] ?? null
  return {
    latest,
    previous,
    delta: latest && previous ? latest.value - previous.value : null,
    series: [...sorted].reverse(),
  }
}
