# Observability

Trakio has no always-on backend of its own. Observability is split between
opt-in privacy-scrubbed client error reporting and the Supabase/host/CI signals
listed below.

## 1. Client error telemetry

Implementation: `src/lib/telemetry.ts`; wired in `src/main.tsx` (global
`error` and `unhandledrejection` handlers) and `src/components/ErrorBoundary.tsx`
(render errors with component stack). Tests: `src/lib/telemetry.test.ts`.

### Configuration

Set at build time:

```env
VITE_TELEMETRY_ENDPOINT=https://your-collector.example/errors
```

When the variable is unset or blank, `reportError` builds the scrubbed event
but sends nothing; it is safe to leave telemetry off in development and E2E.

### Event contract

```ts
interface TelemetryEvent {
  kind: 'error'
  source: string          // 'window.error' | 'unhandledrejection' | 'error-boundary' | ...
  name: string            // Error.name (scrubbed)
  message: string         // Error.message (scrubbed, max 1500 chars)
  stack?: string          // optional, scrubbed, max 1500 chars
  componentStack?: string // optional, scrubbed, max 1500 chars
  route: string           // pathname only (no query string or params)
  appVersion: string      // __APP_VERSION__ from package.json
  timestamp: string       // ISO timestamp
  online: boolean
}
```

### Privacy guarantees

- Payload fields are rebuilt from an allowlist; no arbitrary error object,
  user id, email, session token or note field is serialized.
- `route` is reduced to pathname and scrubbed; query strings and hashes are
  dropped.
- String fields are scrubbed for emails, JWTs, `Bearer` tokens, common token
  query parameters, UUIDs, home directory paths and long phone-like numbers.
- Identical `(name, message, route)` reports are deduplicated for 60 seconds
  (bounded map, capped at 50 keys) to avoid beacon storms.
- Sending never throws or blocks the app; `navigator.sendBeacon` is used when
  available, with `fetch(..., keepalive)` fallback.
- No analytics, session replay, advertising identifiers or route geometry are
  collected.

### Recommended collector alerts

- New `name` or `source` values after a deploy.
- Spike in `kind=error` rate per `appVersion` or `route` (for example > 2× the
  previous hour).
- Increase in `online=false` errors (possible offline/sync regression).

## 2. Supabase and platform signals

Configure these in the Supabase dashboard (manual step) and the static host:

| Signal | Where | Suggested alert |
|---|---|---|
| Project availability / paused project | Supabase organization notifications | any downtime/paused event |
| Database CPU, memory, disk, connections | Supabase project metrics | sustained high utilization or connection saturation |
| Auth error rate / sign-in failures | Supabase Auth logs/metrics | sudden spike or provider outage |
| Postgres/PostgREST 5xx and slow queries | Supabase logs | error spike or slow-query threshold |
| Backup failures | Supabase backups | any failure; verify restore quarterly |
| Failed deploys / 5xx / TLS expiry | Static host | any failed production deploy |
| Rate-limit rejections (`42901` from feature requests/exercise library) | DB logs + client errors | sustained spike from one account (abuse check) |

`docs/runbook.md` §6 covers the operational checklist and §5 the incident
response.

## 3. CI and regression gates

`.github/workflows/ci.yml` runs on push to `main` and pull requests:

- `npm run lint`, `npx tsc -b`
- `npm test` (unit + offline replay + component tests)
- `npm run test:db` (34 migrations against PGlite, RLS/triggers/RPC tests)
- `npm run test:restore` (export/restore dry run)
- `npm run build`, `node scripts/check-built-headers.mjs` (CSP hash sync) and
  `npm run check:pwa` (manifest and service-worker precache)
- `npm run check:docs` and `npm run check:secrets` (documentation drift and
  local secret hygiene)
- `npm run test:e2e` (mocked Playwright desktop + mobile Chromium/WebKit:
  shell, feature-request pagination, signed-out gate, small-viewport layout)
- `npm run test:e2e:pwa` (production-build manifest, service-worker precache
  and offline launch)
- live `integration` job against a fresh local Supabase stack: `npm run
  test:integration` (RLS, RPC concurrency/validation, restore) and `npm run
  test:e2e:real` (UI signup/sign-in/sign-out, offline queue replay, replace
  restore, account deletion)
- `npm audit --omit=dev --audit-level=high`
- gitleaks secret scan

Deployment and native delivery are manual-dispatch workflows with protected
`production` environments: `deploy-web.yml` (post-deploy header/SPA/manifest/
service-worker smoke), `rollback-web.yml` (known-good tag redeploy + smoke),
`deploy-db.yml` (pre-migration backup checkpoint, dry-run, apply, migration
verification, optional staging smoke) and `native.yml` (Android/iOS builds and
signing verification). Their external verification checklist is in
`docs/runbook.md` §8 and `docs/release-checklist.md` §2.

Local equivalents for the operational load check: `npm run test:load` seeds
thousands of exercises/slots/runs/feature requests in PGlite and enforces a
time budget (`LOAD_BUDGET_MS`, default 5000 ms).
