# Operations runbook

This is the operational companion to `ARCHITECTURE.md` and
`docs/decoupling.md`. It covers backups, restore, incident response,
observability/alerting, account deletion and recovery objectives. Supabase
project settings and alert destinations are configured in the Supabase
dashboard; they are documented here as manual deployment steps.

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
   schema has 25 ordered migrations; tests assert the list in
   `tests/db/migrations.test.ts`.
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
   across 18 tables when validating the schema locally.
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
  DB tests, backup/restore dry run, production build, built-header check,
  browser E2E, production dependency audit (`--audit-level=high`) and secret
  scan (gitleaks).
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

## 8. Post-incident checklist

- [ ] Root cause and contributing factors written down.
- [ ] Regression test added (unit, DB, E2E or load test as appropriate).
- [ ] `npm run lint`, `npx tsc -b`, `npm test`, `npm run test:db`,
      `npm run test:restore`, `npm run test:load`, `npm run build`,
      `node scripts/check-built-headers.mjs`, `npm run test:e2e`,
      `npm audit --omit=dev --audit-level=high` all pass.
- [ ] Backup/restore and alerting configuration re-checked.
- [ ] Docs updated (`README.md`, `ARCHITECTURE.md`, this runbook and
      `docs/observability.md`).
