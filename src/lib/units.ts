// ─── Distance units (M13): kilometres or miles, a device preference ─────────
// Read by the shared run formatters (detail, record screen, images). Metric
// is the default; stored values stay metric everywhere.

export type Units = 'metric' | 'imperial'

export const METERS_PER_MILE = 1609.344
export const FEET_PER_METER = 3.28084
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
