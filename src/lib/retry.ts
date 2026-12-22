// ─── Retry with exponential backoff + jitter ─────────────────────────────────
// Pure, dependency-free helpers so retry policy can be unit tested without a
// live Supabase project. Callers decide what is retryable; by default only
// transient network/timeout/rate-limit/5xx failures are retried.
//
// Non-idempotent operations (INSERTs) opt out of retrying ambiguous failures
// (e.g. a socket reset after the server may already have committed) so a
// retry can never create duplicate rows. They only retry explicit pre-commit
// rejections (429, 503).

export interface RetryInfo {
  attempt:     number   // 1-based attempt that just failed
  nextAttempt: number
  delayMs:     number
  error:       unknown
}

export interface RetryOptions {
  /** Total attempts including the initial one. Values < 1 are treated as 1. */
  attempts?:    number
  baseDelayMs?: number
  maxDelayMs?:  number
  /** Fractional random spread added to delays, e.g. 0.2 = 0–20% longer. */
  jitter?:      number
  /**
   * True for reads/updates/upserts/deletes. False for inserts where a retry
   * after an ambiguous network failure could duplicate the write.
   */
  idempotent?:  boolean
  /** Override the retry predicate completely. */
  shouldRetry?: (error: unknown, attempt: number) => boolean
  onRetry?:     (info: RetryInfo) => void
  signal?:      AbortSignal
  /** Injectable for deterministic tests. */
  sleep?:       (ms: number) => Promise<void>
  random?:      () => number
}

export const DEFAULT_RETRY: Required<Pick<RetryOptions,
  'attempts' | 'baseDelayMs' | 'maxDelayMs' | 'jitter' | 'idempotent'>> = {
  attempts:    3,
  baseDelayMs: 250,
  maxDelayMs:  4000,
  jitter:      0.2,
  idempotent:  true,
}

const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504])
// Pre-commit rejections that are safe to retry even for non-idempotent writes.
const PRE_COMMIT_STATUSES = new Set([429, 503])

const NETWORK_CODES = new Set([
  'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'ENOTFOUND',
  'EAI_AGAIN', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT',
])

const NETWORK_MESSAGE_RE = new RegExp([
  'failed to fetch', 'fetch failed', 'networkerror', 'network error',
  'network request failed', 'load failed', 'connection reset',
  'connection refused', 'socket hang up', 'econnreset', 'econnrefused',
  'enotfound', 'eai_again', 'etimedout', 'timed out', 'timeout',
].join('|'), 'i')

/** Extract an HTTP-like status from Supabase / fetch errors, if present. */
export function getErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null
  const e = error as Record<string, unknown>
  for (const key of ['status', 'statusCode'] as const) {
    const value = e[key]
    if (typeof value === 'number' && value >= 400 && value <= 599) return value
  }
  // Some wrappers keep the original response/cause one level down.
  if (e.cause && e.cause !== error) {
    const nested = getErrorStatus(e.cause)
    if (nested !== null) return nested
  }
  return null
}

function errorName(error: unknown): string {
  if (!error || typeof error !== 'object') return ''
  const name = (error as { name?: unknown }).name
  return typeof name === 'string' ? name : ''
}

function errorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return ''
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : ''
}

function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error
  if (!error || typeof error !== 'object') return ''
  const message = (error as { message?: unknown }).message
  return typeof message === 'string' ? message : ''
}

/** Our fetch timeout helper throws errors with this name. */
export function isTimeoutError(error: unknown): boolean {
  if (errorName(error) === 'TimeoutError') return true
  return /timed out|timeout/i.test(errorMessage(error))
}

/** An intentional abort is not a transient failure and must never be retried. */
export function isAbortError(error: unknown): boolean {
  const name = errorName(error)
  return name === 'AbortError' || errorCode(error) === 'ABORT_ERR'
}

/** Network/connectivity failures where the request never got a response. */
export function isNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return typeof error === 'string' && NETWORK_MESSAGE_RE.test(error)
  }
  const name = errorName(error)
  if (name === 'AuthRetryableFetchError') return true
  const code = errorCode(error)
  if (NETWORK_CODES.has(code)) return true
  if (name === 'TypeError' && /fetch|network|load/i.test(errorMessage(error))) return true
  const message = errorMessage(error)
  // PostgREST reports browser fetch failures as a generic object/Error.
  if (message && NETWORK_MESSAGE_RE.test(message)) return true
  const cause = (error as { cause?: unknown }).cause
  return cause !== undefined && cause !== error && isNetworkError(cause)
}

/**
 * True when an error is safe to retry. With `idempotent: false`, only
 * explicit pre-commit rejections (429/503) qualify.
 */
export function isRetryableError(
  error: unknown,
  options: Pick<RetryOptions, 'idempotent'> = {},
): boolean {
  if (isAbortError(error)) return false
  const idempotent = options.idempotent ?? true
  const status = getErrorStatus(error)

  if (status !== null) {
    if (idempotent) return RETRYABLE_STATUSES.has(status)
    return PRE_COMMIT_STATUSES.has(status)
  }

  if (!idempotent) return false
  return isTimeoutError(error) || isNetworkError(error)
}

/** Exponential backoff with optional positive jitter, clamped to maxDelayMs. */
export function computeBackoffDelay(
  attempt: number,
  options: Pick<RetryOptions, 'baseDelayMs' | 'maxDelayMs' | 'jitter' | 'random'> = {},
): number {
  const base = Math.max(0, options.baseDelayMs ?? DEFAULT_RETRY.baseDelayMs)
  const max = Math.max(base, options.maxDelayMs ?? DEFAULT_RETRY.maxDelayMs)
  const jitter = Math.min(1, Math.max(0, options.jitter ?? DEFAULT_RETRY.jitter))
  const random = options.random ?? Math.random
  const exponent = Math.max(0, attempt - 1)
  const raw = Math.min(max, base * 2 ** exponent)
  const spread = raw * jitter * Math.min(1, Math.max(0, random()))
  return Math.round(Math.min(max, raw + spread))
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function abortError(signal?: AbortSignal): Error {
  const reason = signal?.reason
  if (reason instanceof Error) return reason
  const err = new Error('The operation was aborted.')
  err.name = 'AbortError'
  return err
}

/**
 * Runs `fn` and retries transient failures with exponential backoff + jitter.
 * The final error is rethrown unchanged so callers can map it for users.
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const attempts = Math.max(1, Math.floor(options.attempts ?? DEFAULT_RETRY.attempts))
  const idempotent = options.idempotent ?? DEFAULT_RETRY.idempotent
  const sleep = options.sleep ?? wait
  const shouldRetry = options.shouldRetry
    ?? ((error: unknown) => isRetryableError(error, { idempotent }))

  for (let attempt = 1; ; attempt += 1) {
    if (options.signal?.aborted) throw abortError(options.signal)
    try {
      return await fn(attempt)
    } catch (error) {
      if (attempt >= attempts || !shouldRetry(error, attempt)) throw error

      const delayMs = computeBackoffDelay(attempt, options)
      options.onRetry?.({ attempt, nextAttempt: attempt + 1, delayMs, error })

      if (options.signal) {
        if (options.signal.aborted) throw abortError(options.signal)
        let onAbort: (() => void) | undefined
        await Promise.race([
          sleep(delayMs),
          new Promise<never>((_, reject) => {
            onAbort = () => reject(abortError(options.signal))
            options.signal?.addEventListener('abort', onAbort, { once: true })
          }),
        ]).finally(() => {
          if (onAbort) options.signal?.removeEventListener('abort', onAbort)
        })
      } else {
        await sleep(delayMs)
      }
    }
  }
}
