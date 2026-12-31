# Operations runbook

This is the operational companion to `ARCHITECTURE.md` and
`docs/decoupling.md`. It covers backups, restore, incident response,
observability/alerting, account deletion and recovery objectives. Supabase
project settings, alert destinations, host secrets and protected GitHub
Environments still require project-owner configuration in the external
consoles; this repository now provides the deploy/rollback workflows,
pre-migration backup checkpoint, post-deploy smoke tests and native CI
pipelines that exercise them. Production configuration itself remains an
external verification item (U-01/U-02/U-03/U-07).

## 1. Service shape

- **Web app:** static SPA (`dist/`) on a static host (Netlify-style `_redirects`
  and `_headers`, or equivalent host config). No app server or edge functions
  are deployed.
- **Backend:** Supabase Postgres + Auth + RLS/PostgREST. All app data is in
  `public`; Auth identities live in `auth.users`. No Storage bucket is used.
- **Client persistence:** localStorage/IndexedDB per browser profile, scoped by
  user id and cleared on sign-out and account deletion. Offline mutations can
  be queued while the app is open and replay on reconnect; there is no
  background sync.
- **Optional telemetry:** scrub-before-send client error beacon to
  `VITE_TELEMETRY_ENDPOINT` (off when unset). See `docs/observability.md`.

## 2. Recovery objectives

| Asset | Target RPO | Target RTO | Notes |
|---|---|---|---|
| Supabase Postgres (`public` + `auth`) | ≤ 24 h on free/Pro daily backups; ≤ 5 min with PITR enabled | ≤ 4 h for restore into a fresh project; ≤ 1 h for a bad migration roll-forward | RPO/RTO are targets, not guarantees; verify the project's backup tier and PITR add-on before launch. |
| Web static build | 0 (rebuild from git tag) | ≤ 15 min | Redeploy previous build; service worker updates on next load. |
| Client offline queue | Best effort | N/A | Queue lives only on the device until replayed; a lost device loses unsynced edits. |

If PITR is not enabled, record the daily backup window and accept up to 24 h
RPO in the release sign-off. For paid plans where 5-minute RPO matters, enable
PITR and confirm it in the dashboard.

## 3. Backups

### Supabase managed backups

1. In **Project Settings → Database → Backups**, confirm daily backups are
   enabled and note the retention window.
2. On a plan that supports it, enable **Point-in-Time Recovery (PITR)** and
   record the retention period.
3. Before every production migration or risky admin operation, take a manual
   backup if the dashboard offers one.

### Manual logical backup (run before migrations)

Use the Supabase connection string (keep it in a password manager; never commit
it). Dump app-owned data and the `public` schema, and dump Auth separately if
identities must be preserved:

```bash
pg_dump "$SUPABASE_DB_URL" \
  --schema=public --format=custom --no-owner --file="trakio-public-$(date +%F).dump"

pg_dump "$SUPABASE_DB_URL" \
  --schema=auth --schema-only --no-owner --file="trakio-auth-schema-$(date +%F).sql"
```

Store dumps encrypted outside the developer machine. The automated
`npm run test:restore` only proves the data export/restore contract on PGlite;
it does not back up the production project.

## 4. Restore and migration rollback

1. **Declare the incident** and freeze deployments/migrations.
2. **Choose the restore point:** PITR timestamp or the latest good logical
   dump. Restore into a fresh Supabase project/branch first when possible.
3. **Apply migrations in filename order** on a fresh database. The committed
   schema has 34 ordered migrations; tests assert the list in
   `tests/db/migrations.test.ts`, and `npm run check:docs` fails if documentation
   drifts from the migration/table counts.
4. **Restore data in FK order.** The reference procedure is in
   `docs/decoupling.md` §5 and exercised by `scripts/db/export-restore-dry-run.mjs`.
   For Supabase-managed restores prefer the dashboard/CLI PITR restore; for a
   manual restore preserve `auth.users` UUIDs.
5. **Recreate role grants and Auth settings:** `anon`/`authenticated`/
   `service_role` grants, Auth providers, Site URL and redirect URLs. RLS
   policies use `auth.uid()`.
6. **Verify:** run the two-user RLS checks, sign-in/sign-out, account deletion
   on a disposable account, feature-request pagination, offline replay and a
   production smoke test. Check `npm run test:restore` output matches 21 rows
   across 25 public tables when validating the schema locally.
7. **Bad migration rollback:** migrations are forward-only by convention. If a
   migration has not been applied to production, fix it locally. If it has,
   write and test a new forward migration (or restore to the pre-migration
   backup if data was damaged); never edit already-applied migration files.

## 5. Incident response

| Scenario | Immediate actions | Verification / follow-up |
|---|---|---|
| Suspected data exposure or broken RLS | Rotate any exposed keys/secrets in Supabase; disable the affected Auth provider if needed; capture request logs; deploy a forward migration tightening policies | Confirm with two-user RLS tests and `tests/db`; notify affected users per legal guidance; record timeline. |
| Account takeover / abuse | Revoke sessions in Supabase Auth; use service-role moderation (`moderate_delete_feature_request`) only from a trusted server/admin session; check rate-limit errors (`42901`) | Confirm no service-role key is in client env; review Auth logs and telemetry volume. |
| Data loss / corruption | Freeze writes if possible; restore from PITR or backup into a fresh project; run migration + restore verification before switching traffic | Reconcile rows, verify UUIDs and RLS; document data loss window against RPO. |
| Migration failure | Stop rollout, inspect Supabase migration logs; restore from pre-migration backup or write a forward fix | Never re-run partial destructive migrations blindly; re-run `npm test`, `npm run test:db`, `npm run test:restore`, `npm run build`, `npm run test:e2e`. |
| Site outage / broken deploy | Redeploy previous known-good build from git tag; confirm `_headers` and `_redirects` were uploaded | Check CSP console errors; service worker cache replaces on activation; verify auth callback URL. |
| Client sync corruption / duplicate writes | Ask affected users to keep the app open to drain queues; inspect offline queue errors from telemetry; if needed ship a forward fix | Reproduce with `src/lib/offline/*.test.ts`; unique `client_mutation_id` indexes make retries idempotent. |
| Account deletion request / bug | In-app **Settings → Delete account** calls `delete_my_account()`; for support requests verify the account in Auth and use Supabase admin tooling only with audit trail | Confirm `auth.users` row and cascaded rows are gone; client wipes local caches/session. |

Always record: start time, detection source, affected project/env, actions,
restore point, verification evidence and follow-up owner.

## 6. Observability and alerting

Details of the client payload are in `docs/observability.md`. Operational checks
to configure manually in Supabase and the host:

- **Supabase alerts:** enable email/slack notifications for project
  availability, database CPU/memory/disk, connection saturation, Auth error
  spikes, and backup failures (where the plan provides them). Confirm the alert
  recipient is a monitored team inbox.
- **Host alerts:** failed deploys, 5xx rate and certificate expiry if the host
  provides them.
- **CI:** `.github/workflows/ci.yml` blocks merges on lint, type-check, unit and
  DB tests, docs drift, local secret hygiene, backup/restore dry run, production
  build, built-header/PWA checks, mocked desktop+mobile E2E, production PWA
  offline E2E, production dependency audit (`--audit-level=high`) and secret
  scan (gitleaks). Its `integration` job starts a fresh local Supabase stack
  and runs both the live PostgREST/RLS integration suite and the real-backend
  browser E2E suite (auth, offline replay, JSON restore, account deletion).
- **Client telemetry:** set `VITE_TELEMETRY_ENDPOINT` to a collector that
  stores allowlisted fields only. Alert on new error names/routes or a spike in
  uncaught errors, not on individual user identifiers (none are sent).
- **Health checks:** synthetic monitor for the deployed `/` (should render the
  auth gate when signed out) and a periodic signed-in smoke check if available.

## 7. Account deletion and privacy operations

- The client deletes local data + session in `finally`-style cleanup after
  `delete_my_account()` succeeds (`src/lib/deleteAccount.ts`); the server RPC
  deletes only `auth.uid()` and relies on `ON DELETE CASCADE` / `SET NULL`.
- Shared `exercise_library` rows created by the deleted user are retained for
  other users (ownership is cleared), not deleted.
- Feature requests submitted by the deleted user cascade-delete with the account.
- Backups retained under the provider's backup window may still contain deleted
  account data until the window expires; note this in the privacy policy and
  avoid restoring deleted accounts into production.
- No error telemetry is sent unless `VITE_TELEMETRY_ENDPOINT` is configured;
  payloads are rebuilt from an allowlist and scrubbed (no route params, query
  strings, user ids, emails, tokens, notes or route geometry).

## 8. Deployment, rollback and release automation

### Web deployment and rollback

- `.github/workflows/deploy-web.yml` is a manual `workflow_dispatch` that runs
  inside the protected GitHub `production` environment (configure required
  reviewers/branch restrictions in repository settings). It runs lint,
  type-check, unit, docs, build, built-header and built-PWA checks, deploys
  `dist/` via `scripts/ci/deploy-web.mjs` (Netlify CLI; `NETLIFY_AUTH_TOKEN`
  and `NETLIFY_SITE_ID` are environment secrets), then runs
  `scripts/ci/smoke-web.mjs` against the `production` environment variable
  `PRODUCTION_URL`.
- The smoke test verifies HTTP 200, CSP/HSTS/X-Frame-Options/nosniff/Referrer-
  Policy headers, SPA fallback for `/workout`, `/manifest.webmanifest` content
  and `/sw.js` precache contents.
- Rollback is `.github/workflows/rollback-web.yml` with a known-good git tag
  and incident reference. It rebuilds that exact tag, redeploys through the
  same protected environment and runs the same post-deploy smoke test. The
  service worker picks up the previous shell on the next load.

### Database migration deployment

- `.github/workflows/deploy-db.yml` requires explicit confirmation and the
  protected `production` environment. It runs unit/DB/restore checks, writes a
  pre-migration logical backup checkpoint with
  `scripts/ci/pre-migration-backup.mjs` (public custom dump + auth schema,
  uploaded as a restricted 14-day artifact), runs
  `supabase db push --db-url "$SUPABASE_DB_URL" --include-all --dry-run`
  then applies pending migrations with the same flags minus `--dry-run`, and
  verifies every local migration plus required RPCs/tables with
  `scripts/ci/verify-db-migrations.mjs`.
- Required secrets: `SUPABASE_DB_URL` (direct Postgres connection URL for the
  target project). Optional staging smoke secrets:
  `STAGING_SUPABASE_TEST_URL`, `STAGING_SUPABASE_TEST_ANON_KEY`,
  `STAGING_SUPABASE_TEST_SERVICE_ROLE_KEY`.
- Never run a production migration without a fresh backup/PITR checkpoint. A
  failed migration is rolled forward with a new migration; restore from the
  pre-migration checkpoint or PITR only if data was damaged.

### Native CI and signing

- `.github/workflows/native.yml` runs Android and iOS builds on pull requests
  (debug/simulator, unsigned when signing secrets are absent) and enforces
  signing secrets for tags/manual releases:
  - Android: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
    `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. The job runs
    `./gradlew assembleRelease bundleRelease lint`, verifies the APK with
    `apksigner` and uploads APK/AAB artifacts. The wrapper executable bit is
    tracked in git (`100755`).
  - iOS: `IOS_CERTIFICATE_P12_BASE64`, `IOS_CERTIFICATE_PASSWORD`,
    `IOS_PROVISIONING_PROFILE_BASE64`, `IOS_PROVISIONING_PROFILE_SPECIFIER`,
    `IOS_KEYCHAIN_PASSWORD`, `IOS_TEAM_ID`; optional repository variable
    `IOS_EXPORT_METHOD` (default `app-store-connect`). The job archives,
    exports and uploads the IPA.
- Signing secrets/certificates are never committed. Real-device installation
  and the device checklist in `docs/native.md` remain a release gate and must
  be recorded with device/OS/build hash.

### Operational configuration to record before launch (external)

These require project/host/console access and cannot be proven by repository
tests:

- [ ] Supabase backup tier/retention and PITR status confirmed; restore drill
      into a separate project/branch completed within the stated RTO.
- [ ] Supabase alert destinations configured and a test alert delivered;
      backup-failure and availability alerts enabled.
- [ ] Host deploy/failure/5xx/TLS alerts and synthetic `/` monitor configured.
- [ ] `PRODUCTION_URL`, Netlify secrets, `SUPABASE_DB_URL`, staging smoke
      secrets and GitHub `production` environment reviewers configured.
- [ ] Android/iOS signing secrets stored in the protected environment; signed
      CI artifacts installed and smoke-tested on real devices.
- [ ] `VITE_TELEMETRY_ENDPOINT` configured to an approved collector or the
      off-state explicitly accepted with alternative monitoring.

## 9. Post-incident checklist

- [ ] Root cause and contributing factors written down.
- [ ] Regression test added (unit, DB, E2E or load test as appropriate).
- [ ] `npm run lint`, `npx tsc -b`, `npm test`, `npm run test:db`,
      `npm run test:restore`, `npm run test:load`, `npm run build`,
      `node scripts/check-built-headers.mjs`, `npm run test:e2e`,
      `npm audit --omit=dev --audit-level=high` all pass.
- [ ] Backup/restore and alerting configuration re-checked.
- [ ] Docs updated (`README.md`, `ARCHITECTURE.md`, this runbook and
      `docs/observability.md`).
