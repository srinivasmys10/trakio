import { useEffect, useRef } from 'react'
import { LngLatBounds, Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_LOAD_TIMEOUT_MS, MAP_STYLE_URL, MAP_STYLE_URL_DARK, hasWebGL } from './mapConfig'
import { addRouteLayers } from './routeLayers'

// ─── Route map (MapLibre GL, lazy chunk) ──────────────────────────────────────
// Loaded only on the run detail page. Draws the route as GL layers (so a later
// snapshot capture includes them; DOM markers would not be captured) over a
// free vector-tile style. Reports `onReady` once tiles are drawn and `onFail`
// when WebGL, the style or the tiles are unavailable, so the page keeps the
// route diagram instead.

export interface RouteMapProps {
  /** [lon, lat] lines, one per track segment. */
  lines: [number, number][][]
  dark: boolean
  onReady: () => void
  onFail: () => void
}

function cssColor(name: string, fallback: string): string {
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    return value || fallback
  } catch {
    return fallback
  }
}

export default function RouteMap({ lines, dark, onReady, onFail }: RouteMapProps) {
  const container = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ onReady, onFail })
  useEffect(() => { callbacks.current = { onReady, onFail } }, [onReady, onFail])

  useEffect(() => {
    const element = container.current
    if (!element) return
    const coords = lines.flat()
    if (coords.length < 2) {
      callbacks.current.onFail()
      return
    }
    let settled = false
    const fail = () => { if (!settled) { settled = true; callbacks.current.onFail() } }
    if (!hasWebGL()) {
      fail()
      return
    }

    const bounds = coords.reduce((b, c) => b.extend(c), new LngLatBounds(coords[0], coords[0]))
    let map: MapLibreMap
    try {
      map = new MapLibreMap({
        container: element,
        style: dark ? MAP_STYLE_URL_DARK : MAP_STYLE_URL,
        bounds,
        fitBoundsOptions: { padding: 32, maxZoom: 16 },
        attributionControl: { compact: true },
        cooperativeGestures: true,
        dragRotate: false,
        pitchWithRotate: false,
        // Kept so a later snapshot (M8) can read the canvas.
        canvasContextAttributes: { preserveDrawingBuffer: true },
      })
    } catch {
      fail()
      return
    }
    const timer = setTimeout(fail, MAP_LOAD_TIMEOUT_MS)

    map.on('load', () => {
      addRouteLayers(map, lines, { routeColor: cssColor('--green', '#b9f94f'), dark })
      map.once('idle', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        callbacks.current.onReady()
      })
    })

    return () => {
      settled = true
      clearTimeout(timer)
      map.remove()
    }
  }, [lines, dark])

  return <div ref={container} className="rd-map__canvas" aria-hidden="true" />
}
