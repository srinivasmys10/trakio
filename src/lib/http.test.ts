import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchWithTimeout } from './http'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function hangingFetch() {
  return vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => {
      const err = new Error('Aborted')
      err.name = 'AbortError'
      reject(err)
    })
  }))
}

describe('fetchWithTimeout', () => {
  it('resolves successful requests and passes the signal through', async () => {
    const response = new Response('ok', { status: 200 })
    const mockFetch = vi.fn().mockResolvedValue(response)
    vi.stubGlobal('fetch', mockFetch)

    const result = await fetchWithTimeout('https://example.test', { method: 'POST' }, 1000)
    expect(result).toBe(response)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [input, init] = mockFetch.mock.calls[0]
    expect(input).toBe('https://example.test')
    expect(init.method).toBe('POST')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('aborts a stalled request with a retryable TimeoutError', async () => {
    vi.useFakeTimers()
    const mockFetch = hangingFetch()
    vi.stubGlobal('fetch', mockFetch)

    const promise = fetchWithTimeout('https://example.test', {}, 500)
    const settled = promise.catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(500)
    const error = await settled
    expect(error).toMatchObject({ name: 'TimeoutError' })
    expect((error as Error).message).toMatch(/timed out/i)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('honours a caller-provided AbortSignal', async () => {
    vi.useFakeTimers()
    const mockFetch = hangingFetch()
    vi.stubGlobal('fetch', mockFetch)
    const controller = new AbortController()

    const promise = fetchWithTimeout('https://example.test', { signal: controller.signal }, 5000)
    const settled = promise.catch((e: unknown) => e)
    controller.abort()
    const error = await settled
    expect(error).toMatchObject({ name: 'AbortError' })
  })

  it('rejects immediately when the caller signal is already aborted', async () => {
    const mockFetch = vi.fn()
    vi.stubGlobal('fetch', mockFetch)
    const controller = new AbortController()
    controller.abort()

    await expect(fetchWithTimeout('https://example.test', { signal: controller.signal }, 1000))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rethrows ordinary network errors unchanged', async () => {
    const networkError = new TypeError('Failed to fetch')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(networkError))
    await expect(fetchWithTimeout('https://example.test', {}, 1000)).rejects.toBe(networkError)
  })

  it('does not start a timer when timeout is disabled', async () => {
    vi.useFakeTimers()
    const mockFetch = hangingFetch()
    vi.stubGlobal('fetch', mockFetch)
    const promise = fetchWithTimeout('https://example.test', {}, 0)
    await vi.advanceTimersByTimeAsync(60_000)
    // Still pending — no timeout fired.
    expect(mockFetch).toHaveBeenCalledTimes(1)
    let settled = false
    void promise.then(() => { settled = true }, () => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
  })
})
