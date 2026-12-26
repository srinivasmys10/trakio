import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

// ─── MapLibre worker URL ─────────────────────────────────────────────────────
// MapLibre GL v6 derives the worker URL from its own module URL at runtime.
// Bundlers rewrite the library into a hashed/chunked file without copying that
// sibling worker, so the default URL 404s and the map never loads tiles. Vite's
// `?url` import emits the worker next to the hashed MapLibre chunk and gives us
// its real URL, which must be registered before constructing any Map instance.
// Kept separate from mapConfig.ts so importing config never pulls MapLibre into
// the initial shell bundle.

let configured = false

export function configureMapWorker(): void {
  if (configured) return
  configured = true
  setWorkerUrl(workerUrl)
}
