import type { FeatureCollection, LineString, Point } from 'geojson'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { ReplayProgress } from './routeReplay'

// ─── Route layers shared by the detail map and the snapshot capture ─────────
// GL layers, not DOM markers, so a canvas capture includes them.

export const START_COLOR = '#2bb24c'
export const FINISH_COLOR = '#e0402b'

const PROGRESS_SOURCE = 'route-progress'
const POSITION_SOURCE = 'replay-position'

export function addRouteLayers(map: MapLibreMap, lines: [number, number][][], options: { routeColor: string; dark: boolean; scale?: number; muted?: boolean; startColor?: string; finishColor?: string }): void {
  const coords = lines.flat()
  const k = options.scale ?? 1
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
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': options.dark ? '#000000' : '#ffffff', 'line-width': 7 * k, 'line-opacity': options.muted ? 0.4 : 0.7 } })
  map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': options.routeColor, 'line-width': 4 * k, 'line-opacity': options.muted ? 0.38 : 1 } })
  map.addLayer({
    id: 'route-ends', type: 'circle', source: 'ends',
    paint: {
      'circle-radius': 6 * k,
      'circle-color': ['match', ['get', 'kind'], 'start', options.startColor ?? START_COLOR, options.finishColor ?? FINISH_COLOR],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2 * k,
    },
  })
}

function emptyCollection(): FeatureCollection<LineString | Point> {
  return { type: 'FeatureCollection', features: [] }
}

function progressCollection(lines: [number, number][][]): FeatureCollection<LineString> {
  return {
    type: 'FeatureCollection',
    features: lines
      .filter(line => line.length >= 2)
      .map(line => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line } })),
  }
}

function positionCollection(position: [number, number] | null): FeatureCollection<Point | LineString> {
  if (!position) return emptyCollection()
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: position } }],
  }
}

/** Adds the travelled-route and marker layers used by the replay. */
export function addReplayLayers(map: MapLibreMap, options: { routeColor: string; dark: boolean; scale?: number }): void {
  const k = options.scale ?? 1
  map.addSource(PROGRESS_SOURCE, { type: 'geojson', data: progressCollection([]) })
  map.addSource(POSITION_SOURCE, { type: 'geojson', data: positionCollection(null) })
  map.addLayer({
    id: 'route-progress-casing', type: 'line', source: PROGRESS_SOURCE,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': options.dark ? '#000000' : '#ffffff', 'line-width': 7 * k, 'line-opacity': 0.7 },
  })
  map.addLayer({
    id: 'route-progress-line', type: 'line', source: PROGRESS_SOURCE,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': options.routeColor, 'line-width': 4.5 * k },
  })
  // Keep the start and finish dots above the travelled line, and the marker above both.
  map.moveLayer('route-ends')
  map.addLayer({
    id: 'replay-halo', type: 'circle', source: POSITION_SOURCE,
    paint: { 'circle-radius': 13 * k, 'circle-color': options.routeColor, 'circle-opacity': 0.22 },
  })
  map.addLayer({
    id: 'replay-dot', type: 'circle', source: POSITION_SOURCE,
    paint: {
      'circle-radius': 7 * k,
      'circle-color': options.routeColor,
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2.5 * k,
    },
  })
}

/** Updates the replay sources without recreating the map or layers. */
export function updateReplayLayers(map: MapLibreMap, progress: ReplayProgress | null): void {
  const linesSource = map.getSource(PROGRESS_SOURCE) as GeoJSONSource | undefined
  if (linesSource) void linesSource.setData(progressCollection(progress?.lines ?? []))
  const positionSource = map.getSource(POSITION_SOURCE) as GeoJSONSource | undefined
  if (positionSource) void positionSource.setData(positionCollection(progress?.position ?? null))
}
