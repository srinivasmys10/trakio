// ─── Fetch with timeout ──────────────────────────────────────────────────────
// Supabase requests have no built-in browser timeout, so a stalled network can
// hang a page forever. This wrapper aborts after `timeoutMs` and turns the
// abort into a clear, retryable TimeoutError. Caller-provided AbortSignals are
// honoured and passed through.

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000

function timeoutError(timeoutMs: number): Error {
  const err = new Error(`Request timed out after ${timeoutMs}ms`)
  err.name = 'TimeoutError'
  return err
}

function abortError(): Error {
  const err = new Error('The operation was aborted.')
  err.name = 'AbortError'
  return err
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const external = init.signal

  if (external?.aborted) throw abortError()

  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const onExternalAbort = () => controller.abort()
  if (external) external.addEventListener('abort', onExternalAbort, { once: true })

  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
  }

  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } catch (error) {
    if (timedOut) throw timeoutError(timeoutMs)
    if (external?.aborted) throw abortError()
    throw error
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    if (external) external.removeEventListener('abort', onExternalAbort)
  }
}
