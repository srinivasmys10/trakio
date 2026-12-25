// ─── Geodesy and small numeric helpers (pure) ─────────────────────────────────

/** Mean Earth radius (IUGG), metres. */
export const EARTH_RADIUS_M = 6_371_008.8

const DEG_TO_RAD = Math.PI / 180

/** Great-circle distance in metres. Accurate to well under 0.5% at running scales. */
export function haversineM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const dLat = (bLat - aLat) * DEG_TO_RAD
  const dLon = (bLon - aLon) * DEG_TO_RAD
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(aLat * DEG_TO_RAD) * Math.cos(bLat * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** Moves a point by metres north/east (small offsets only; used by tests and fixtures). */
export function offsetLatLon(lat: number, lon: number, northM: number, eastM: number): [number, number] {
  const dLat = northM / (EARTH_RADIUS_M * DEG_TO_RAD)
  const dLon = eastM / (EARTH_RADIUS_M * DEG_TO_RAD * Math.cos(lat * DEG_TO_RAD))
  return [lat + dLat, lon + dLon]
}

export function isValidLatLon(lat: unknown, lon: unknown): boolean {
  return typeof lat === 'number' && typeof lon === 'number'
    && Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
    && !(lat === 0 && lon === 0)
}

/** Type guard for a finite number (rejects NaN, ±Infinity, null and non-numbers). */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Linear-interpolated quantile (0–1); null for an empty list. */
export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/** Rounds to `digits` decimals (for storage boundaries only). */
export function roundTo(value: number, digits: number): number {
  const f = 10 ** digits
  return Math.round(value * f) / f
}
