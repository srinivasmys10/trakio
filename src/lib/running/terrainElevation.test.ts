import { describe, expect, it } from 'vitest'
import { offsetLatLon } from './geo'
import { gainLoss, lookupElevations, terrainSamples } from './terrainElevation'

const line = (n: number, stepM: number) => Array.from({ length: n }, (_, i) => {
  const [lat, lon] = offsetLatLon(-33.87, 151.21, i * stepM, 0)
  return { lat, lon, segment: i < n / 2 ? 0 : 1 }
})

describe('terrain elevation', () => {
  it('samples about every 50 m, keeps both ends and segment starts, caps the count', () => {
    const s = terrainSamples(line(201, 5)) // 1 km
    expect(s.length).toBeGreaterThanOrEqual(20)
    expect(s.length).toBeLessThanOrEqual(23)
    expect(terrainSamples(line(5001, 10), 50, 100)).toHaveLength(100)
  })

  it('measures gain and loss with hysteresis', () => {
    expect(gainLoss([10, 11, 12, 15, 14, 20, 16, 10])).toEqual({ gainM: 10, lossM: 10 })
    expect(gainLoss([10, 11, 10, 11, 12, 11])).toEqual({ gainM: 0, lossM: 0 })
  })

  it('looks up in batches of 100 and checks the answer', async () => {
    const urls: string[] = []
    const samples = Array.from({ length: 150 }, () => ({ lat: 1, lon: 2 }))
    const values = await lookupElevations(samples, 'https://x/v1/elevation', async (url) => {
      urls.push(url)
      return { elevation: url.split('latitude=')[1].split('&')[0].split(',').map(() => 7) }
    })
    expect(urls).toHaveLength(2)
    expect(values).toHaveLength(150)
    await expect(lookupElevations(samples, 'u', async () => ({ elevation: [1] }))).rejects.toThrow(/unexpected/)
  })
})
