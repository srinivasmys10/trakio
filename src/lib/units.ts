// ─── Distance units (M13): kilometres or miles, a device preference ─────────
// Read by the shared run formatters (detail, record screen, images). Metric
// is the default; stored values stay metric everywhere.

export type Units = 'metric' | 'imperial'

export const METERS_PER_MILE = 1609.344
export const FEET_PER_METER = 3.28084
export const KG_PER_LB = 0.45359237
export const CM_PER_INCH = 2.54
const KEY = 'trakio:units'
export const UNITS_EVENT = 'trakio:units-changed'

function read(): Units {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'imperial' ? 'imperial' : 'metric'
  } catch {
    return 'metric'
  }
}

let current: Units = read()

export function getUnits(): Units {
  return current
}

export function setUnits(units: Units): void {
  current = units
  try { localStorage.setItem(KEY, units) } catch { /* private mode: this session only */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(UNITS_EVENT))
}

/** Tests: set without storage or events. */
export function setUnitsForTest(units: Units): void {
  current = units
}


/** "km" / "mi". */
export const distanceUnit = (u: Units = current) => (u === 'imperial' ? 'mi' : 'km')
/** Split length in metres for the current units. */
export const splitMeters = (u: Units = current) => (u === 'imperial' ? METERS_PER_MILE : 1000)

// ─── Mass and length units (strength / body measurements) ────────────────────
// Stored values are always canonical: kilograms for mass, centimetres for
// length. Display preferences only convert at the edge.

export function kgToLb(kg: number): number {
  return kg / KG_PER_LB
}

export function lbToKg(lb: number): number {
  return lb * KG_PER_LB
}

export function cmToIn(cm: number): number {
  return cm / CM_PER_INCH
}

export function inToCm(inches: number): number {
  return inches * CM_PER_INCH
}

export const weightUnit = (u: Units = current) => (u === 'imperial' ? 'lb' : 'kg')
export const lengthUnit = (u: Units = current) => (u === 'imperial' ? 'in' : 'cm')

/** Canonical kg → the display unit's value (unrounded). */
export function displayWeight(kg: number, u: Units = current): number {
  return u === 'imperial' ? kgToLb(kg) : kg
}

/** Display-unit weight → canonical kg. */
export function toKg(value: number, u: Units = current): number {
  return u === 'imperial' ? lbToKg(value) : value
}

/** Canonical cm → the display unit's value (unrounded). */
export function displayLength(cm: number, u: Units = current): number {
  return u === 'imperial' ? cmToIn(cm) : cm
}

/** Display-unit length → canonical cm. */
export function toCm(value: number, u: Units = current): number {
  return u === 'imperial' ? inToCm(value) : value
}
