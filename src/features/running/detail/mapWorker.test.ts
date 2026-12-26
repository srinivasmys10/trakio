import { describe, expect, it, vi } from 'vitest'

const setWorkerUrl = vi.fn()
vi.mock('maplibre-gl', () => ({ setWorkerUrl }))

describe('configureMapWorker', () => {
  it('registers the bundled MapLibre worker URL once', async () => {
    vi.resetModules()
    const { configureMapWorker } = await import('./mapWorker')
    configureMapWorker()
    configureMapWorker()
    expect(setWorkerUrl).toHaveBeenCalledTimes(1)
    const url = setWorkerUrl.mock.calls[0]?.[0]
    expect(typeof url).toBe('string')
    expect(url).toMatch(/maplibre-gl-worker/)
  })
})
