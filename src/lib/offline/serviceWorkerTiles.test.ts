import { describe, expect, it } from 'vitest'
import { buildServiceWorkerSource } from './serviceWorkerSource'

// M11: map tiles, styles and fonts come from another origin and must never
// enter the app-shell cache (they're large, change, and the provider's terms
// govern caching). The worker returns before touching any cache for them.
describe('service worker and map tiles', () => {
  const source = buildServiceWorkerSource({ version: 'test', precache: ['/index.html'] })

  it('ignores every cross-origin request before any cache use', () => {
    const fetchHandler = source.slice(source.indexOf("addEventListener('fetch'"))
    const guard = fetchHandler.indexOf('url.origin !== self.location.origin')
    expect(guard).toBeGreaterThan(-1)
    const firstCache = fetchHandler.search(/caches\.|cache\.put|respondWith/)
    expect(firstCache === -1 || guard < firstCache).toBe(true)
  })

  it('doesn’t precache any tile host', () => {
    expect(source).not.toMatch(/openfreemap|tile\.openstreetmap|maptiler/i)
  })
})
