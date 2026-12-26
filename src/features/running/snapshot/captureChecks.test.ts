import { describe, expect, it } from 'vitest'
import { hasContent, styleAttribution } from './captureChecks'

describe('map capture checks', () => {
  it('tells a drawn map from a blank canvas', () => {
    expect(hasContent(new Uint8ClampedArray(81 * 4).fill(0))).toBe(false)
    const drawn = new Uint8ClampedArray(81 * 4).fill(200)
    drawn[40] = 10
    expect(hasContent(drawn)).toBe(true)
    expect(hasContent(new Uint8ClampedArray(4))).toBe(false)
  })

  it('reads attribution from the style as plain text', () => {
    const map = { getStyle: () => ({ sources: {
      a: { attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="#">OpenMapTiles</a> Data from <a href="#">OpenStreetMap</a>' },
      b: { attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="#">OpenMapTiles</a> Data from <a href="#">OpenStreetMap</a>' },
      c: {},
    } }) }
    expect(styleAttribution(map)).toBe('OpenFreeMap © OpenMapTiles Data from OpenStreetMap')
  })

  it('falls back to the configured attribution', () => {
    expect(styleAttribution({ getStyle: () => ({ sources: {} }) })).toMatch(/OpenStreetMap/)
    expect(styleAttribution({ getStyle: () => { throw new Error('no style') } })).toMatch(/OpenStreetMap/)
  })
})
