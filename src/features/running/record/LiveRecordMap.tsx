import { useEffect, useMemo, useRef, useState } from 'react'
import { Map as MapLibreMap, Marker, type GeoJSONSource } from 'maplibre-gl'
import type { Feature } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { TrackPoint } from '../../../lib/running/trackTypes'
import { routeGeometry } from '../detail/runDetailModel'
import { MAP_LOAD_TIMEOUT_MS, MAP_STYLE_URL, MAP_STYLE_URL_DARK, MAPS_ENABLED, hasWebGL } from '../detail/mapConfig'
import { configureMapWorker } from '../detail/mapWorker'

// ─── Live recorder map ───────────────────────────────────────────────────────
// Full-bleed MapLibre map for the recorder: follows the latest fix while
// warming up and during a run, draws the live route without joining GPS gaps,
// and lets the user drag around before tapping Recenter to follow again.
// Lazy-loaded by RecordView so the recorder shell and Start button render
// before MapLibre's chunk and tiles arrive.

export interface LiveRecordMapProps {
  position: { lat: number; lon: number } | null
  points: readonly TrackPoint[]
  dark: boolean
  onReady?: () => void
  onFail?: () => void
}

const ROUTE_SOURCE = 'live-route'
const ROUTE_CASING_LAYER = 'live-route-casing'
const ROUTE_LINE_LAYER = 'live-route-line'
const FOLLOW_ZOOM = 16

function cssColor(element: Element | null, name: string, fallback: string): string {
  if (!element) return fallback
  try {
    const value = getComputedStyle(element).getPropertyValue(name).trim()
    return value || fallback
  } catch {
    return fallback
  }
}

function routeFeature(lines: [number, number][][]): Feature {
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiLineString', coordinates: lines },
  }
}

export default function LiveRecordMap({ position, points, dark, onReady, onFail }: LiveRecordMapProps) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markerRef = useRef<Marker | null>(null)
  const following = useRef(true)
  const positionRef = useRef(position)
  const lat = position?.lat
  const lon = position?.lon
  const lines = useMemo(() => routeGeometry(points, 600, 24, 800)?.lines ?? [], [points])
  const linesRef = useRef(lines)
  const callbacks = useRef({ onReady, onFail })
  const [ready, setReady] = useState(false)
  const [followingState, setFollowingState] = useState(true)

  useEffect(() => { callbacks.current = { onReady, onFail } }, [onReady, onFail])
  useEffect(() => { positionRef.current = position }, [position])
  useEffect(() => { linesRef.current = lines }, [lines])

  // Create the map once per style mode; keep it alive across fixes and edits.
  useEffect(() => {
    const element = container.current
    if (!element) return
    let cancelled = false
    let settled = false
    let loaded = false
    const fail = () => {
      if (cancelled || settled) return
      settled = true
      callbacks.current.onFail?.()
    }
    if (!MAPS_ENABLED || !hasWebGL()) {
      fail()
      return
    }
    let map: MapLibreMap
    try {
      configureMapWorker()
      map = new MapLibreMap({
        container: element,
        style: dark ? MAP_STYLE_URL_DARK : MAP_STYLE_URL,
        center: [0, 0],
        zoom: 1,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        cooperativeGestures: false,
        fadeDuration: 0,
      })
    } catch {
      fail()
      return
    }
    mapRef.current = map
    const timer = setTimeout(() => { if (!loaded) fail() }, MAP_LOAD_TIMEOUT_MS)

    map.on('error', () => { if (!loaded) fail() })
    map.on('dragstart', () => {
      following.current = false
      setFollowingState(false)
    })

    map.on('load', () => {
      if (cancelled || settled) return
      loaded = true
      clearTimeout(timer)
      const routeColor = cssColor(element, '--route', cssColor(element, '--green', '#7890FF'))
      const casingColor = cssColor(element, '--bg', dark ? '#000000' : '#ffffff')
      map.addSource(ROUTE_SOURCE, {
        type: 'geojson',
        data: routeFeature(linesRef.current),
      })
      map.addLayer({
        id: ROUTE_CASING_LAYER,
        type: 'line',
        source: ROUTE_SOURCE,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': casingColor, 'line-width': 8, 'line-opacity': 0.75 },
      })
      map.addLayer({
        id: ROUTE_LINE_LAYER,
        type: 'line',
        source: ROUTE_SOURCE,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': routeColor, 'line-width': 5 },
      })
      setReady(true)
      callbacks.current.onReady?.()
    })

    return () => {
      cancelled = true
      clearTimeout(timer)
      markerRef.current?.remove()
      markerRef.current = null
      mapRef.current = null
      map.remove()
    }
  }, [dark])

  // Keep the live route source in sync without recreating the map.
  useEffect(() => {
    if (!ready) return
    const source = mapRef.current?.getSource(ROUTE_SOURCE) as GeoJSONSource | undefined
    if (source) void source.setData(routeFeature(lines))
  }, [lines, ready])

  // Position marker + follow camera.
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map || lat === undefined || lon === undefined) return
    const lngLat: [number, number] = [lon, lat]
    let marker = markerRef.current
    if (!marker) {
      const el = document.createElement('div')
      el.className = 'rec-map__dot'
      el.setAttribute('aria-hidden', 'true')
      el.innerHTML = '<span class="rec-map__dot-core"></span>'
      marker = new Marker({ element: el, anchor: 'center' }).setLngLat(lngLat).addTo(map)
      markerRef.current = marker
    } else {
      marker.setLngLat(lngLat)
    }
    if (following.current) {
      map.jumpTo({ center: lngLat, zoom: Math.max(map.getZoom(), FOLLOW_ZOOM) })
    }
  }, [lat, lon, ready])

  const recenter = () => {
    following.current = true
    setFollowingState(true)
    const current = positionRef.current
    const map = mapRef.current
    if (current && map) {
      map.jumpTo({ center: [current.lon, current.lat], zoom: Math.max(map.getZoom(), FOLLOW_ZOOM) })
    }
  }

  return (
    <div className="rec-map">
      <div ref={container} className={`rec-map__canvas${ready ? ' is-ready' : ''}`} aria-hidden="true" />
      <button
        type="button"
        className={`rec-map__recenter${followingState ? ' is-following' : ''}`}
        onClick={recenter}
        aria-label={followingState ? 'Map follows your location' : 'Recenter map on your location'}
        title="Recenter on your location"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M12 2v4M12 18v4M2 12h4M18 12h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  )
}
