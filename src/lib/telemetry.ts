// ─── Client error telemetry (privacy-scrubbed) ──────────────────────────────
// Crash/error reports are opt-in at deploy time via VITE_TELEMETRY_ENDPOINT.
// Reports never include route params, query strings, user ids, emails, tokens,
// free-text notes or route geometry: the payload is rebuilt from an allowlist
// and every string is scrubbed again as defence in depth.

export interface TelemetryContext {
  source?: string
  route?: string
  componentStack?: string
}

export interface TelemetryEvent {
  kind: 'error'
  source: string
  name: string
  message: string
  stack?: string
  componentStack?: string
  route: string
  appVersion: string
  timestamp: string
  online: boolean
}

const MAX_STRING = 1500
const DEDUPE_WINDOW_MS = 60_000
const MAX_DEDUPE_KEYS = 50

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g
const BEARER_RE = /\b(?:bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi
const TOKEN_PARAM_RE = /\b(?:access_token|refresh_token|token|code|id_token|apikey|api_key|password|secret)=([^&\s]+)/gi
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
const HOME_PATH_RE = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)([^/\\\s]+)/g
const LONG_NUMBER_RE = /\b(?:\+?\d[\d\s().-]{8,}\d)\b/g

export function scrubTelemetryString(input: unknown): string {
  if (typeof input !== 'string') return ''
  return input
    .replace(EMAIL_RE, '[email]')
    .replace(JWT_RE, '[token]')
    .replace(BEARER_RE, 'Bearer [token]')
    .replace(TOKEN_PARAM_RE, '[redacted]')
    .replace(UUID_RE, '[id]')
    .replace(HOME_PATH_RE, '/Users/[user]')
    .replace(LONG_NUMBER_RE, '[number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_STRING)
}

function safeRoute(route: string | undefined): string {
  const raw = route ?? (typeof location !== 'undefined' ? location.pathname : '/')
  try {
    const path = new URL(raw, 'https://app.local').pathname
    return scrubTelemetryString(path).slice(0, 200) || '/'
  } catch {
    return '/'
  }
}

function errorName(error: unknown): string {
  if (error && typeof error === 'object' && 'name' in error && typeof (error as { name?: unknown }).name === 'string') {
    return scrubTelemetryString((error as { name: string }).name)
  }
  return typeof error === 'string' ? 'Error' : 'UnknownError'
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return scrubTelemetryString(error.message) || 'Unknown error'
  if (typeof error === 'string') return scrubTelemetryString(error) || 'Unknown error'
  return scrubTelemetryString(String(error)) || 'Unknown error'
}

function errorStack(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'stack' in error && typeof (error as { stack?: unknown }).stack === 'string') {
    return scrubTelemetryString((error as { stack: string }).stack)
  }
  return undefined
}

export function buildTelemetryEvent(error: unknown, context: TelemetryContext = {}): TelemetryEvent {
  return {
    kind: 'error',
    source: scrubTelemetryString(context.source ?? 'unknown').slice(0, 80) || 'unknown',
    name: errorName(error),
    message: errorMessage(error),
    ...(errorStack(error) ? { stack: errorStack(error) } : {}),
    ...(context.componentStack ? { componentStack: scrubTelemetryString(context.componentStack) } : {}),
    route: safeRoute(context.route),
    appVersion: __APP_VERSION__,
    timestamp: new Date().toISOString(),
    online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  }
}

export interface ErrorReporterOptions {
  endpoint?: string
  send?: (endpoint: string, body: string) => void
  now?: () => number
  onDropped?: (event: TelemetryEvent) => void
}

export interface ErrorReporter {
  report(error: unknown, context?: TelemetryContext): TelemetryEvent | null
  reset(): void
}

export function createErrorReporter(options: ErrorReporterOptions = {}): ErrorReporter {
  const endpoint = options.endpoint?.trim()
  const now = options.now ?? Date.now
  const send = options.send ?? ((url: string, body: string) => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        if (navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }))) return
      }
      if (typeof fetch === 'function') {
        void fetch(url, {
          method: 'POST', mode: 'no-cors', keepalive: true,
          headers: { 'content-type': 'application/json' }, body,
        }).catch(() => undefined)
      }
    } catch {
      /* telemetry must never break the app */
    }
  })
  const recent = new Map<string, number>()

  return {
    report(error, context = {}) {
      const event = buildTelemetryEvent(error, context)
      if (!endpoint) {
        options.onDropped?.(event)
        return null
      }
      const key = `${event.name}:${event.message}:${event.route}`
      const at = now()
      const previous = recent.get(key)
      if (previous !== undefined && at - previous < DEDUPE_WINDOW_MS) return null
      recent.set(key, at)
      for (const [oldKey, oldAt] of recent) {
        if (recent.size <= MAX_DEDUPE_KEYS) break
        if (at - oldAt >= DEDUPE_WINDOW_MS) recent.delete(oldKey)
      }
      if (recent.size > MAX_DEDUPE_KEYS) {
        const oldest = recent.keys().next().value
        if (oldest !== undefined) recent.delete(oldest)
      }
      try {
        send(endpoint, JSON.stringify(event))
      } catch {
        /* ignore transport failures */
      }
      return event
    },
    reset() {
      recent.clear()
    },
  }
}

const defaultReporter = createErrorReporter({
  endpoint: typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_TELEMETRY_ENDPOINT
    : undefined,
})

/** Reports an error without ever throwing or blocking the caller. */
export function reportError(error: unknown, context: TelemetryContext = {}): TelemetryEvent | null {
  try {
    return defaultReporter.report(error, context)
  } catch {
    return null
  }
}

let installed = false

/** Installs global handlers for uncaught errors and unhandled rejections. */
export function initTelemetry(): () => void {
  if (installed || typeof window === 'undefined') return () => undefined
  installed = true
  const onError = (event: ErrorEvent) => {
    reportError(event.error ?? new Error(event.message), { source: 'window.error', route: location.pathname })
  }
  const onRejection = (event: PromiseRejectionEvent) => {
    reportError(event.reason, { source: 'unhandledrejection', route: location.pathname })
  }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
    installed = false
  }
}
