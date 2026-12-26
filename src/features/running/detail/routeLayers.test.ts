import { describe, expect, it } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { addReplayLayers, addRouteLayers, FINISH_COLOR, START_COLOR, updateReplayLayers } from './routeLayers'

interface FakeSource {
  data: unknown
  setDataCalls: unknown[]
  setData(data: unknown): void
}

function fakeMap() {
  const sources = new Map<string, FakeSource>()
  const layers: string[] = []
  const map = {
    addSource(id: string, spec: { data: unknown }) {
      const source: FakeSource = {
        data: spec.data,
        setDataCalls: [],
        setData(data: unknown) {
          source.data = data
          source.setDataCalls.push(data)
        },
      }
      sources.set(id, source)
    },
    addLayer(layer: { id: string }) {
      layers.push(layer.id)
    },
    moveLayer(id: string) {
      const index = layers.indexOf(id)
      if (index >= 0) {
        layers.splice(index, 1)
        layers.push(id)
      }
    },
    getSource(id: string) {
      return sources.get(id)
    },
  }
  return { map: map as unknown as MapLibreMap, sources, layers }
}

describe('routeLayers', () => {
  it('draws the base route, start and finish layers without replay sources', () => {
    const { map, sources, layers } = fakeMap()
    addRouteLayers(map, [[[0, 1], [2, 3]], [[4, 5], [6, 7]]], { routeColor: '#b9f94f', dark: false })
    expect([...sources.keys()]).toEqual(['route', 'ends'])
    expect(layers).toEqual(['route-casing', 'route-line', 'route-ends'])
    const ends = sources.get('ends')?.data as { features: { properties: { kind: string }; geometry: { coordinates: number[] } }[] }
    expect(ends.features.map(f => f.properties.kind)).toEqual(['finish', 'start'])
    expect(ends.features[0].geometry.coordinates).toEqual([6, 7])
    expect(ends.features[1].geometry.coordinates).toEqual([0, 1])
    expect(START_COLOR).toBe('#2bb24c')
    expect(FINISH_COLOR).toBe('#e0402b')
  })

  it('adds replay layers above the route and below the marker', () => {
    const { map, sources, layers } = fakeMap()
    addRouteLayers(map, [[[0, 1], [2, 3]]], { routeColor: '#b9f94f', dark: false, muted: true })
    addReplayLayers(map, { routeColor: '#b9f94f', dark: false })
    expect(layers).toEqual([
      'route-casing', 'route-line', 'route-progress-casing', 'route-progress-line',
      'route-ends', 'replay-halo', 'replay-dot',
    ])
    expect(sources.get('route-progress')?.data).toEqual({ type: 'FeatureCollection', features: [] })
    expect(sources.get('replay-position')?.data).toEqual({ type: 'FeatureCollection', features: [] })
  })

  it('updates replay sources in place with travelled lines and marker position', () => {
    const { map, sources } = fakeMap()
    addRouteLayers(map, [[[0, 1], [2, 3]]], { routeColor: '#b9f94f', dark: false })
    addReplayLayers(map, { routeColor: '#b9f94f', dark: false })

    updateReplayLayers(map, {
      lines: [[[0, 1], [1, 2]], [[2, 3], [3, 4]]],
      position: [1.5, 1.5],
    })
    const progress = sources.get('route-progress')
    expect(progress?.setDataCalls).toHaveLength(1)
    expect(progress?.data).toEqual({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 1], [1, 2]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[2, 3], [3, 4]] } },
      ],
    })
    const position = sources.get('replay-position')
    expect(position?.setDataCalls).toHaveLength(1)
    expect(position?.data).toEqual({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [1.5, 1.5] } }],
    })

    updateReplayLayers(map, null)
    expect(sources.get('route-progress')?.setDataCalls).toHaveLength(2)
    expect(sources.get('route-progress')?.data).toEqual({ type: 'FeatureCollection', features: [] })
    expect(sources.get('replay-position')?.data).toEqual({ type: 'FeatureCollection', features: [] })
  })
})
