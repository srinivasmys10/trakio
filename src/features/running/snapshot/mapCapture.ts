import { LngLatBounds, Map as MapLibreMap } from 'maplibre-gl'
import { MAP_STYLE_URL, MAP_STYLE_URL_DARK, hasWebGL } from '../detail/mapConfig'
import { configureMapWorker } from '../detail/mapWorker'
import { addRouteLayers } from '../detail/routeLayers'
import { hasContent, styleAttribution } from './captureChecks'

// ─── Map picture for the snapshot (browser only, lazy chunk; PLAN §3.11) ─────
// Renders the route on an off-screen MapLibre map at the snapshot's map size
// and pixel ratio, waits until tiles are drawn, and copies the WebGL canvas
// (kept with preserveDrawingBuffer). Returns null instead of throwing when
// WebGL, the network, the style or the tiles fail, when the copy would taint
// the canvas (a provider without CORS), or when the result is blank, so the
// caller falls back to the route-only diagram.

export interface MapCapture {
  image: HTMLCanvasElement
  attribution: string
  /** Viewport bounds of the north-up capture, for projecting points onto the image. */
  bounds?: { west: number; south: number; east: number; north: number }
}

export interface MapCaptureOptions {
  lines: [number, number][][]
  /** CSS pixels. */
  width: number
  height: number
  pixelRatio: number
  dark: boolean
  routeColor: string
  /** Line/dot scale on the map; 1.5 fits the 1080-wide snapshot. */
  routeScale?: number
  timeoutMs?: number
}

export async function captureRouteMap(options: MapCaptureOptions): Promise<MapCapture | null> {
  const coords = options.lines.flat()
  if (coords.length < 2 || !hasWebGL() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return null
  const container = document.createElement('div')
  // In the layout (MapLibre needs a size) but off screen and hidden from assistive tech.
  Object.assign(container.style, {
    position: 'fixed', left: '-10000px', top: '0', width: `${options.width}px`, height: `${options.height}px`, pointerEvents: 'none',
  })
  container.setAttribute('aria-hidden', 'true')
  document.body.appendChild(container)
  let map: MapLibreMap | null = null
  try {
    configureMapWorker()
    const bounds = coords.reduce((b, c) => b.extend(c), new LngLatBounds(coords[0], coords[0]))
    map = new MapLibreMap({
      container,
      style: options.dark ? MAP_STYLE_URL_DARK : MAP_STYLE_URL,
      bounds,
      fitBoundsOptions: { padding: Math.round(Math.min(options.width, options.height) * 0.1), maxZoom: 16 },
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      pixelRatio: options.pixelRatio,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    })
    const m = map
    const ready = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), options.timeoutMs ?? 12_000)
      m.once('error', () => { clearTimeout(timer); resolve(false) })
      m.on('load', () => {
        addRouteLayers(m, options.lines, { routeColor: options.routeColor, dark: options.dark, scale: options.routeScale ?? 1.5 })
        m.once('idle', () => { clearTimeout(timer); resolve(true) })
      })
    })
    if (!ready) return null
    const source = m.getCanvas()
    const image = document.createElement('canvas')
    image.width = source.width
    image.height = source.height
    const ctx = image.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(source, 0, 0)
    // getImageData throws a SecurityError when the tiles tainted the canvas.
    // A 9×9 grid of pixels is enough to tell a drawn map from a blank one.
    const sample = new Uint8ClampedArray(81 * 4)
    for (let gy = 0; gy < 9; gy++) {
      for (let gx = 0; gx < 9; gx++) {
        const px = ctx.getImageData(Math.floor(((gx + 0.5) * image.width) / 9), Math.floor(((gy + 0.5) * image.height) / 9), 1, 1).data
        sample.set(px, (gy * 9 + gx) * 4)
      }
    }
    if (!hasContent(sample)) return null
    let captureBounds: MapCapture['bounds']
    try {
      const b = m.getBounds()
      captureBounds = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }
    } catch {
      captureBounds = undefined
    }
    return { image, attribution: styleAttribution(m), bounds: captureBounds }
  } catch {
    return null
  } finally {
    map?.remove()
    container.remove()
  }
}
