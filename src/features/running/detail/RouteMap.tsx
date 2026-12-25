import { useEffect, useRef } from 'react'
import { LngLatBounds, Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_LOAD_TIMEOUT_MS, MAP_STYLE_URL, MAP_STYLE_URL_DARK, hasWebGL } from './mapConfig'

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
    const coords = lines.flat()
    if (!element || coords.length < 2) return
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
      const routeColor = cssColor('--green', '#b9f94f')
      const casingColor = dark ? '#000000' : '#ffffff'
      map.addSource('route', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } },
      })
      map.addSource('ends', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [
            { type: 'Feature', properties: { kind: 'finish' }, geometry: { type: 'Point', coordinates: coords[coords.length - 1] } },
            { type: 'Feature', properties: { kind: 'start' }, geometry: { type: 'Point', coordinates: coords[0] } },
          ],
        },
      })
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': casingColor, 'line-width': 7, 'line-opacity': 0.7 } })
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': routeColor, 'line-width': 4 } })
      map.addLayer({
        id: 'route-ends', type: 'circle', source: 'ends',
        paint: {
          'circle-radius': 6,
          'circle-color': ['match', ['get', 'kind'], 'start', '#2bb24c', '#e0402b'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      })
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
