import { useEffect, useRef } from 'react'
import { LngLatBounds, Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_LOAD_TIMEOUT_MS, MAP_STYLE_URL, MAP_STYLE_URL_DARK, hasWebGL } from './mapConfig'
import { configureMapWorker } from './mapWorker'
import { FINISH_COLOR, START_COLOR, addReplayLayers, addRouteLayers, updateReplayLayers } from './routeLayers'
import type { ReplayProgress } from './routeReplay'

// ─── Route map (MapLibre GL, lazy chunk) ──────────────────────────────────────
// Loaded only on the run detail page. Draws the route as GL layers (so a later
// snapshot capture includes them; DOM markers would not be captured) over a
// free vector-tile style. Reports `onReady` once tiles are drawn and `onFail`
// when WebGL, the style or the tiles are unavailable, so the page keeps the
// route diagram instead. While replaying, the travelled route and marker are
// updated on their own GeoJSON sources so the map is never rebuilt per frame.

export interface RouteMapProps {
  /** [lon, lat] lines, one per track segment. */
  lines: [number, number][][]
  dark: boolean
  /** The route has a replay timeline; the static line stays muted behind the replay overlay. */
  replayEnabled?: boolean
  /** Current travelled route and marker, during replay. */
  progress?: ReplayProgress | null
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

export default function RouteMap({ lines, dark, replayEnabled = false, progress = null, onReady, onFail }: RouteMapProps) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const readyRef = useRef(false)
  const progressRef = useRef<ReplayProgress | null>(progress)
  const callbacks = useRef({ onReady, onFail })
  useEffect(() => { callbacks.current = { onReady, onFail } }, [onReady, onFail])
  useEffect(() => { progressRef.current = progress }, [progress])

  useEffect(() => {
    const element = container.current
    if (!element) return
    const coords = lines.flat()
    if (coords.length < 2) {
      callbacks.current.onFail()
      return
    }
    let settled = false
    const fail = () => { if (!settled) { settled = true; readyRef.current = false; callbacks.current.onFail() } }
    if (!hasWebGL()) {
      fail()
      return
    }

    const bounds = coords.reduce((b, c) => b.extend(c), new LngLatBounds(coords[0], coords[0]))
    let map: MapLibreMap
    try {
      configureMapWorker()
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
    mapRef.current = map
    readyRef.current = false
    const timer = setTimeout(fail, MAP_LOAD_TIMEOUT_MS)
    // The fixed-overlay fullscreen fallback resizes the container without a
    // window resize, so keep MapLibre's canvas in step with the hero size.
    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        try { map.resize() } catch { /* map is being removed */ }
      })
      resizeObserver.observe(element)
    }

    map.on('load', () => {
      const routeColor = cssColor('--route', cssColor('--green', '#7890FF'))
      const startColor = cssColor('--route-start', START_COLOR)
      const finishColor = cssColor('--route-finish', FINISH_COLOR)
      addRouteLayers(map, lines, { routeColor, dark, muted: replayEnabled, startColor, finishColor })
      if (replayEnabled) addReplayLayers(map, { routeColor, dark })
      map.once('idle', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        readyRef.current = true
        // Apply the latest replay frame once, before exposing the map. Updating
        // replay sources earlier would keep marking the map dirty and could stop
        // `idle` from firing (or trip the load timeout) during playback.
        if (replayEnabled) updateReplayLayers(map, progressRef.current)
        callbacks.current.onReady()
      })
    })

    return () => {
      settled = true
      readyRef.current = false
      clearTimeout(timer)
      resizeObserver?.disconnect()
      if (mapRef.current === map) mapRef.current = null
      map.remove()
    }
  }, [lines, dark, replayEnabled])

  // Update the replay sources in place as the animation clock advances.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !readyRef.current || !replayEnabled) return
    updateReplayLayers(map, progress)
  }, [progress, replayEnabled])

  return <div ref={container} className="rd-map__canvas" aria-hidden="true" />
}
