import { isAppError, toAppError } from './errors'
import { DEFAULT_RETRY, isNetworkError, isTimeoutError, withRetry, type RetryOptions } from './retry'

// ─── Supabase query runner with retries + error mapping ──────────────────────
// Every data-layer Supabase call goes through `runDb` so:
//   1. transient failures are retried with exponential backoff + jitter,
//   2. non-idempotent writes opt out of ambiguous retries,
//   3. raw Postgres/PostgREST errors never escape to the UI.

export interface DbResult<T> {
  data:  T | null
  error: unknown
}

export interface RunDbOptions {
  /** Safe user-facing message used when the error is not more specific. */
  fallback:    string
  /** Set false for INSERTs so ambiguous failures are not retried. */
  idempotent?: boolean
  retry?:      Partial<RetryOptions>
}

export async function runDb<T>(
  operation: () => PromiseLike<DbResult<T>>,
  options: RunDbOptions,
): Promise<T> {
  try {
    return await withRetry(async () => {
      const result = await operation()
      if (result.error) throw result.error
      return result.data as T
    }, {
      ...DEFAULT_RETRY,
      idempotent: options.idempotent ?? true,
      ...options.retry,
    })
  } catch (error) {
    const mapped = toAppError(error, options.fallback)
    // Preserve connectivity classification so offline-aware callers can queue
    // writes or fall back to cached reads while keeping the safe message.
    if (!isAppError(error)) {
      if (isTimeoutError(error)) mapped.code = 'timeout'
      else if (isNetworkError(error)) mapped.code = 'network'
    }
    throw mapped
  }
}
