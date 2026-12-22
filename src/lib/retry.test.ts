import { describe, expect, it, vi } from 'vitest'
import {
  computeBackoffDelay, DEFAULT_RETRY, getErrorStatus, isAbortError,
  isNetworkError, isRetryableError, isTimeoutError, withRetry,
} from './retry'

function httpError(status: number): Error & { status: number } {
  return Object.assign(new Error(`HTTP ${status}`), { status })
}

function timeoutError(): Error {
  const err = new Error('Request timed out')
  err.name = 'TimeoutError'
  return err
}

function abortError(): Error {
  const err = new Error('Aborted')
  err.name = 'AbortError'
  return err
}

describe('error classification', () => {
  it('extracts HTTP statuses from direct and nested error shapes', () => {
    expect(getErrorStatus(httpError(503))).toBe(503)
    expect(getErrorStatus({ statusCode: 429 })).toBe(429)
    expect(getErrorStatus({ cause: { status: 502 } })).toBe(502)
    expect(getErrorStatus({ status: 200 })).toBeNull()
    expect(getErrorStatus(new Error('plain'))).toBeNull()
    expect(getErrorStatus(null)).toBeNull()
  })

  it('recognises timeout, network and abort errors', () => {
    expect(isTimeoutError(timeoutError())).toBe(true)
    expect(isTimeoutError(new Error('The operation timed out'))).toBe(true)
    expect(isTimeoutError(new Error('boom'))).toBe(false)

    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNetworkError({ code: 'ECONNRESET' })).toBe(true)
    expect(isNetworkError({ message: 'socket hang up' })).toBe(true)
    expect(isNetworkError({ name: 'AuthRetryableFetchError' })).toBe(true)
    expect(isNetworkError(new Error('column does not exist'))).toBe(false)

    expect(isAbortError(abortError())).toBe(true)
    expect(isAbortError({ code: 'ABORT_ERR' })).toBe(true)
    expect(isAbortError(new Error('nope'))).toBe(false)
  })

  it('retries transient HTTP statuses and never permanent ones', () => {
    for (const status of [408, 425, 429, 500, 502, 503, 504]) {
      expect(isRetryableError(httpError(status))).toBe(true)
    }
    for (const status of [400, 401, 403, 404, 409, 413, 422]) {
      expect(isRetryableError(httpError(status))).toBe(false)
    }
  })

  it('retries network and timeout errors but never aborts or validation errors', () => {
    expect(isRetryableError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isRetryableError(timeoutError())).toBe(true)
    expect(isRetryableError(abortError())).toBe(false)
    expect(isRetryableError(new Error('Recording is empty'))).toBe(false)
    expect(isRetryableError('some unknown string')).toBe(false)
  })

  it('only retries pre-commit rejections for non-idempotent writes', () => {
    expect(isRetryableError(httpError(429), { idempotent: false })).toBe(true)
    expect(isRetryableError(httpError(503), { idempotent: false })).toBe(true)
    expect(isRetryableError(httpError(500), { idempotent: false })).toBe(false)
    expect(isRetryableError(httpError(502), { idempotent: false })).toBe(false)
    expect(isRetryableError(httpError(504), { idempotent: false })).toBe(false)
    expect(isRetryableError(new TypeError('Failed to fetch'), { idempotent: false })).toBe(false)
    expect(isRetryableError(timeoutError(), { idempotent: false })).toBe(false)
  })
})

describe('computeBackoffDelay', () => {
  it('grows exponentially and applies deterministic positive jitter', () => {
    expect(computeBackoffDelay(1, { baseDelayMs: 100, jitter: 0, maxDelayMs: 1000, random: () => 0 })).toBe(100)
    expect(computeBackoffDelay(2, { baseDelayMs: 100, jitter: 0, maxDelayMs: 1000, random: () => 0 })).toBe(200)
    expect(computeBackoffDelay(3, { baseDelayMs: 100, jitter: 0, maxDelayMs: 1000, random: () => 0 })).toBe(400)
    expect(computeBackoffDelay(4, { baseDelayMs: 100, jitter: 0, maxDelayMs: 1000, random: () => 0 })).toBe(800)
    expect(computeBackoffDelay(5, { baseDelayMs: 100, jitter: 0, maxDelayMs: 1000, random: () => 0 })).toBe(1000)
  })

  it('adds up to jitter fraction and never exceeds maxDelayMs', () => {
    expect(computeBackoffDelay(1, { baseDelayMs: 100, jitter: 0.5, maxDelayMs: 1000, random: () => 1 })).toBe(150)
    expect(computeBackoffDelay(5, { baseDelayMs: 100, jitter: 0.5, maxDelayMs: 1000, random: () => 1 })).toBe(1000)
    expect(computeBackoffDelay(1, { baseDelayMs: 100, jitter: -1, maxDelayMs: 1000, random: () => 0.5 })).toBe(100)
    expect(computeBackoffDelay(1, { baseDelayMs: -50, jitter: 0, maxDelayMs: 10 })).toBe(0)
  })
})

describe('withRetry', () => {
  it('retries transient failures with backoff and returns the eventual result', async () => {
    const sleep = vi.fn(async (ms: number) => { void ms })
    const onRetry = vi.fn()
    const fn = vi.fn()
      .mockRejectedValueOnce(httpError(503))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce('ok')

    const result = await withRetry(fn, {
      attempts: 4, baseDelayMs: 100, jitter: 0, maxDelayMs: 1000,
      sleep, random: () => 0, onRetry,
    })

    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls.map(c => c[0])).toEqual([100, 200])
    expect(onRetry).toHaveBeenCalledTimes(2)
    expect(onRetry.mock.calls[0][0]).toMatchObject({ attempt: 1, nextAttempt: 2, delayMs: 100 })
    expect(onRetry.mock.calls[1][0]).toMatchObject({ attempt: 2, nextAttempt: 3, delayMs: 200 })
  })

  it('stops immediately on a permanent error without sleeping', async () => {
    const sleep = vi.fn(async () => {})
    const fn = vi.fn().mockRejectedValue(httpError(403))

    await expect(withRetry(fn, { attempts: 4, sleep })).rejects.toMatchObject({ status: 403 })
    expect(fn).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it('gives up after the configured attempt count and throws the last error', async () => {
    const sleep = vi.fn(async () => {})
    const fn = vi.fn()
      .mockRejectedValueOnce(httpError(500))
      .mockRejectedValueOnce(httpError(502))
      .mockRejectedValueOnce(httpError(503))

    await expect(withRetry(fn, { attempts: 3, baseDelayMs: 1, jitter: 0, sleep }))
      .rejects.toMatchObject({ status: 503 })
    expect(fn).toHaveBeenCalledTimes(3)
    expect(sleep).toHaveBeenCalledTimes(2)
  })

  it('runs at least once even when attempts is zero or negative', async () => {
    const fn = vi.fn().mockResolvedValue('done')
    await expect(withRetry(fn, { attempts: 0 })).resolves.toBe('done')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('honours a custom shouldRetry predicate', async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(new Error('retry-me'))
      .mockResolvedValueOnce('ok')
    const result = await withRetry(fn, {
      attempts: 3,
      sleep: async () => {},
      shouldRetry: (err) => err instanceof Error && err.message === 'retry-me',
    })
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('does not retry ambiguous failures for non-idempotent operations', async () => {
    const sleep = vi.fn(async () => {})
    const fn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(withRetry(fn, { attempts: 3, idempotent: false, sleep })).rejects.toThrow('Failed to fetch')
    expect(fn).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()

    fn.mockReset()
    fn.mockRejectedValueOnce(httpError(503)).mockResolvedValueOnce('saved')
    await expect(withRetry(fn, { attempts: 2, idempotent: false, sleep, baseDelayMs: 1, jitter: 0 }))
      .resolves.toBe('saved')
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('aborts without calling fn when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const fn = vi.fn().mockResolvedValue('ok')
    await expect(withRetry(fn, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(fn).not.toHaveBeenCalled()
  })

  it('stops waiting when the signal aborts during backoff', async () => {
    const controller = new AbortController()
    const fn = vi.fn().mockRejectedValue(httpError(500))
    let rejectSleep: ((reason?: unknown) => void) | undefined
    const sleep = () => new Promise<void>((_, reject) => { rejectSleep = reject })

    const promise = withRetry(fn, {
      attempts: 3, baseDelayMs: 1000, jitter: 0, sleep, signal: controller.signal,
    })
    // Wait for fn + sleep to start, then abort.
    await Promise.resolve()
    await Promise.resolve()
    controller.abort()
    if (rejectSleep) rejectSleep(new Error('aborted sleep'))
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('exposes sensible defaults', () => {
    expect(DEFAULT_RETRY.attempts).toBeGreaterThanOrEqual(3)
    expect(DEFAULT_RETRY.idempotent).toBe(true)
  })
})
