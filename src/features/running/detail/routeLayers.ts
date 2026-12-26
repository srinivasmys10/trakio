import type { Map as MapLibreMap } from 'maplibre-gl'

// ─── Route layers shared by the detail map and the snapshot capture ─────────
// GL layers, not DOM markers, so a canvas capture includes them.

export const START_COLOR = '#2bb24c'
export const FINISH_COLOR = '#e0402b'

export function addRouteLayers(map: MapLibreMap, lines: [number, number][][], options: { routeColor: string; dark: boolean; scale?: number }): void {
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
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': options.dark ? '#000000' : '#ffffff', 'line-width': 7 * k, 'line-opacity': 0.7 } })
  map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': options.routeColor, 'line-width': 4 * k } })
  map.addLayer({
    id: 'route-ends', type: 'circle', source: 'ends',
    paint: {
      'circle-radius': 6 * k,
      'circle-color': ['match', ['get', 'kind'], 'start', START_COLOR, FINISH_COLOR],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 2 * k,
    },
  })
}
