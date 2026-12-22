import { describe, expect, it, vi } from 'vitest'
import { runDb } from './db'
import { isAppError } from './errors'

const noSleep = async () => {}

describe('runDb', () => {
  it('returns data when the query succeeds', async () => {
    const data = await runDb(async () => ({ data: { id: 1 }, error: null }), { fallback: 'failed' })
    expect(data).toEqual({ id: 1 })
  })

  it('retries transient query errors and returns the eventual data', async () => {
    const operation = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { status: 503, message: 'Service unavailable' } })
      .mockResolvedValueOnce({ data: null, error: new TypeError('Failed to fetch') })
      .mockResolvedValueOnce({ data: ['ok'], error: null })

    const data = await runDb(operation, {
      fallback: 'Could not load.',
      retry: { baseDelayMs: 1, jitter: 0, sleep: noSleep },
    })
    expect(data).toEqual(['ok'])
    expect(operation).toHaveBeenCalledTimes(3)
  })

  it('does not retry permanent query errors and maps them safely', async () => {
    const operation = vi.fn().mockResolvedValue({
      data: null,
      error: { code: '42P01', message: 'relation "workout_plans" does not exist' },
    })
    const error = await runDb(operation, {
      fallback: 'Could not load.',
      retry: { attempts: 4, baseDelayMs: 1, sleep: noSleep },
    }).catch((e: unknown) => e)

    expect(operation).toHaveBeenCalledTimes(1)
    expect(isAppError(error)).toBe(true)
    expect((error as Error).message).toBe('Could not load.')
  })

  it('maps exhausted network failures to a friendly network error', async () => {
    const operation = vi.fn().mockResolvedValue({ data: null, error: new TypeError('Failed to fetch') })
    const error = await runDb(operation, {
      fallback: 'Could not load.',
      retry: { attempts: 2, baseDelayMs: 1, jitter: 0, sleep: noSleep },
    }).catch((e: unknown) => e)

    expect(operation).toHaveBeenCalledTimes(2)
    expect((error as Error).message).toMatch(/Network error/i)
  })

  it('does not retry ambiguous network errors for non-idempotent inserts', async () => {
    const operation = vi.fn().mockResolvedValue({ data: null, error: new TypeError('Failed to fetch') })
    const error = await runDb(operation, {
      fallback: 'Could not save.',
      idempotent: false,
      retry: { attempts: 3, baseDelayMs: 1, jitter: 0, sleep: noSleep },
    }).catch((e: unknown) => e)

    expect(operation).toHaveBeenCalledTimes(1)
    expect(isAppError(error)).toBe(true)
  })

  it('still retries explicit 503/429 rejections for non-idempotent inserts', async () => {
    const operation = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { status: 503 } })
      .mockResolvedValueOnce({ data: { id: 9 }, error: null })

    const data = await runDb(operation, {
      fallback: 'Could not save.',
      idempotent: false,
      retry: { attempts: 2, baseDelayMs: 1, jitter: 0, sleep: noSleep },
    })
    expect(data).toEqual({ id: 9 })
    expect(operation).toHaveBeenCalledTimes(2)
  })

  it('handles operations that throw synchronously-rejected errors', async () => {
    const operation = vi.fn().mockRejectedValue({ status: 500, message: 'server error' })
    const error = await runDb(operation, {
      fallback: 'Could not load.',
      retry: { attempts: 2, baseDelayMs: 1, jitter: 0, sleep: noSleep },
    }).catch((e: unknown) => e)

    expect(operation).toHaveBeenCalledTimes(2)
    expect((error as Error).message).toBe('Could not load.')
  })
})
