import { getErrorStatus, isNetworkError, isTimeoutError } from './retry'

export interface AppError extends Error {
  code: string
}

export function appError(code: string, message: string): AppError {
  const err = new Error(message) as AppError
  err.code = code
  return err
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof Error && typeof (e as Partial<AppError>).code === 'string'
}

/** True when an error represents a connectivity failure (offline/network/timeout). */
export function isConnectivityError(e: unknown): boolean {
  if (isTimeoutError(e) || isNetworkError(e)) return true
  if (!isAppError(e)) return false
  return e.code === 'network' || e.code === 'timeout' || e.code === 'offline'
}

/** True when a write should be queued for later sync instead of failing. */
export function isQueueableError(e: unknown): boolean {
  return isBrowserOfflineSafe() || isConnectivityError(e)
}

// Kept local so errors.ts stays free of browser storage imports.
function isBrowserOfflineSafe(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

const NETWORK_MESSAGE = 'Network error. Please check your connection and try again.'
const TIMEOUT_MESSAGE = 'The request timed out. Please try again.'
const RATE_LIMIT_MESSAGE = 'Too many requests. Please wait a moment and try again.'
const SESSION_MESSAGE = 'Your session has expired. Please sign in again.'

// Postgres/PostgREST messages that must never be shown to users.
const UNSAFE_MESSAGE_RE = new RegExp([
  'relation ', 'column ', 'schema ', 'violates ', 'constraint',
  'syntax error', 'permission denied', 'row-level security', 'jwt',
  'pgrst', 'duplicate key', 'invalid input syntax', 'numeric field overflow',
  'value too long', 'does not exist', 'must be owner', 'insufficient privilege',
].join('|'), 'i')

function isUnsafeErrorMessage(error: unknown, message: string): boolean {
  if (!error || typeof error !== 'object') return UNSAFE_MESSAGE_RE.test(message)
  const e = error as Record<string, unknown>
  // Supabase/PostgREST error objects carry schema-level metadata.
  if (typeof e.code === 'string' && e.code && !/^(ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ABORT_ERR)$/.test(e.code)) {
    return true
  }
  if (typeof e.details === 'string' || typeof e.hint === 'string') return true
  return UNSAFE_MESSAGE_RE.test(message)
}

/**
 * Extract a safe, human-readable message from an unknown thrown value.
 * Known AppErrors pass through; transient network/timeout/rate-limit/auth
 * failures get friendly messages; raw database errors fall back safely so
 * schema details are never leaked to the UI.
 */
export function toErrorMessage(e: unknown, fallback: string): string {
  if (isAppError(e)) return e.message
  if (isTimeoutError(e)) return TIMEOUT_MESSAGE
  if (isNetworkError(e)) return NETWORK_MESSAGE
  if (getErrorStatus(e) === 429) return RATE_LIMIT_MESSAGE
  if (getErrorStatus(e) === 401) return SESSION_MESSAGE
  if (e instanceof Error && e.message && !isUnsafeErrorMessage(e, e.message)) return e.message
  if (typeof e === 'string' && e && !UNSAFE_MESSAGE_RE.test(e)) return e
  return fallback
}

/** Wrap an unknown failure as a safe, code-tagged AppError for the data layer. */
export function toAppError(e: unknown, fallback: string, code = 'data'): AppError {
  if (isAppError(e)) return e
  return appError(code, toErrorMessage(e, fallback))
}
