import type { TrackPoint } from './trackTypes'
import { haversineM } from './geo'

// ─── Terrain elevation (M13): elevation gain from a digital elevation model ─
// For runs without a barometer, GPS altitude is noisy. This samples the route
// about every 50 m, looks the points up in a terrain model and measures gain
// with the same 3 m hysteresis as the engine. Display-only: a saved run's
// measured values never change. The lookup service is configurable
// (VITE_ELEVATION_API_URL, Open-Meteo-compatible); check its terms before
// release — Open-Meteo's free API is for non-commercial use.

export const TERRAIN_SPACING_M = 50
export const TERRAIN_MAX_POINTS = 1000
export const TERRAIN_BATCH = 100

/** Route positions about every `spacing` metres along the run (both ends included). */
export function terrainSamples(points: readonly Pick<TrackPoint, 'lat' | 'lon' | 'segment'>[], spacing = TERRAIN_SPACING_M, max = TERRAIN_MAX_POINTS): { lat: number; lon: number }[] {
  if (points.length < 2) return []
  let total = 0
  for (let i = 1; i < points.length; i++) if (points[i].segment === points[i - 1].segment) total += haversineM(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon)
  const step = Math.max(spacing, total / (max - 1))
  const out = [{ lat: points[0].lat, lon: points[0].lon }]
  let since = 0
  for (let i = 1; i < points.length; i++) {
    if (points[i].segment !== points[i - 1].segment) { out.push({ lat: points[i].lat, lon: points[i].lon }); since = 0; continue }
    since += haversineM(points[i - 1].lat, points[i - 1].lon, points[i].lat, points[i].lon)
    if (since >= step) { out.push({ lat: points[i].lat, lon: points[i].lon }); since = 0 }
  }
  const last = points[points.length - 1]
  if (out[out.length - 1].lat !== last.lat || out[out.length - 1].lon !== last.lon) out.push({ lat: last.lat, lon: last.lon })
  return out.slice(0, max)
}

/** Gain and loss with hysteresis: a change counts once it exceeds `threshold` from the last turning point. */
export function gainLoss(values: readonly number[], threshold = 3): { gainM: number; lossM: number } {
  let gain = 0
  let loss = 0
  let ref: number | null = null
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    if (ref === null) { ref = v; continue }
    if (v - ref >= threshold) { gain += v - ref; ref = v }
    else if (ref - v >= threshold) { loss += ref - v; ref = v }
  }
  return { gainM: Math.round(gain), lossM: Math.round(loss) }
}

export type FetchJson = (url: string) => Promise<unknown>

/** Looks up elevations in batches; throws when the service fails or answers oddly. */
export async function lookupElevations(samples: readonly { lat: number; lon: number }[], baseUrl: string, fetchJson: FetchJson): Promise<number[]> {
  const out: number[] = []
  for (let i = 0; i < samples.length; i += TERRAIN_BATCH) {
    const batch = samples.slice(i, i + TERRAIN_BATCH)
    const url = `${baseUrl}?latitude=${batch.map(p => p.lat.toFixed(5)).join(',')}&longitude=${batch.map(p => p.lon.toFixed(5)).join(',')}`
    const body = await fetchJson(url) as { elevation?: unknown }
    if (!Array.isArray(body?.elevation) || body.elevation.length !== batch.length) throw new Error('The elevation service gave an unexpected answer.')
    out.push(...body.elevation.map(Number))
  }
  return out
}

export const DEFAULT_ELEVATION_API = 'https://api.open-meteo.com/v1/elevation'
