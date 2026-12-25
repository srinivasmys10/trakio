// ─── Map configuration ────────────────────────────────────────────────────────
// Vector tiles come from a free provider (PLAN.md §3.9). The style URLs are
// configurable at build time so the provider can change without code changes:
//   VITE_MAP_STYLE_URL       light style (default: OpenFreeMap "liberty")
//   VITE_MAP_STYLE_URL_DARK  dark style (defaults to the light style)
//   VITE_MAPS=off            never load tiles; the route diagram is always used
// Confirm the provider's usage terms and CORS/canvas-capture behaviour in M0 S4
// before release. Raw tile.openstreetmap.org servers must not be used.

const env = import.meta.env

function envString(name: string): string | null {
  const value: unknown = env[name]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

export const MAP_STYLE_URL = envString('VITE_MAP_STYLE_URL') ?? 'https://tiles.openfreemap.org/styles/liberty'
export const MAP_STYLE_URL_DARK = envString('VITE_MAP_STYLE_URL_DARK') ?? MAP_STYLE_URL
export const MAPS_ENABLED = envString('VITE_MAPS') !== 'off'

/** Give up on tiles (and keep the route diagram) if the map is not ready by then. */
export const MAP_LOAD_TIMEOUT_MS = 15_000

/** True when this device can draw a WebGL map. */
export function hasWebGL(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}
