import { MAP_ATTRIBUTION } from '../detail/mapConfig'

// ─── Checks on a captured map (pure) ──────────────────────────────────────────

/** Attribution text from the style's sources (HTML stripped), else the configured default. */
export function styleAttribution(map: { getStyle: () => { sources?: Record<string, unknown> } | undefined }): string {
  try {
    const sources = Object.values(map.getStyle()?.sources ?? {}) as { attribution?: unknown }[]
    const parts = sources
      .map(s => (typeof s.attribution === 'string' ? s.attribution : ''))
      .map(html => html.replace(/<[^>]*>/g, ' ').replace(/&copy;/g, '©').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
    const unique = [...new Set(parts)]
    return unique.length ? unique.join(' ') : MAP_ATTRIBUTION
  } catch {
    return MAP_ATTRIBUTION
  }
}

/** False for a canvas whose sampled pixels are all the same colour (nothing drawn). */
export function hasContent(data: Uint8ClampedArray): boolean {
  if (data.length < 8) return false
  for (let i = 4; i < data.length; i += 4) {
    if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2] || data[i + 3] !== data[3]) return true
  }
  return false
}

