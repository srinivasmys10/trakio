/** Extract a safe, human-readable message from an unknown thrown value. */
export function toErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) return e.message
  if (typeof e === 'string' && e) return e
  return fallback
}

export interface AppError extends Error {
  code: string
}

export function appError(code: string, message: string): AppError {
  const err = new Error(message) as AppError
  err.code = code
  return err
}
