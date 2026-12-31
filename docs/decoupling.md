# Decoupling from Supabase

Supabase remains the backend for now (Postgres, Auth and RLS). This document
records the low-risk seams and invariants that keep a future move to another
Postgres host or API provider possible without rewriting the UI.

## 1. Current boundaries

```text
pages → features → components / hooks → lib app-facing modules
                                              ↓
                                      backend adapters → Supabase
features → data
```

- **UI layers never import Supabase.** `features/`, `hooks/`, `components/`,
  `modes/`, `pages/`, `App.tsx` and `main.tsx` cannot import `lib/supabase`,
  `types/supabase`, `backend/**` or `@supabase/supabase-js`. ESLint enforces
  this in `eslint.config.js`.
- **One SDK setup point.** `src/lib/backend/supabase/client.ts` is the only
  file that imports `@supabase/supabase-js`. `src/lib/supabase.ts` is a
  temporary compatibility re-export for the existing data modules
  (`src/lib/*.ts`) and tests. Move each data module behind the backend folder
  incrementally as you touch it, rather than in one large rewrite.
- **Auth gateway.** `src/lib/backend/auth.ts` defines the neutral
  `AuthGateway` interface. `src/lib/backend/supabase/auth.ts` implements it by
  wrapping `supabase.auth` and Supabase's localStorage session format.
  `src/lib/auth.ts` remains the app-facing module (`signUpWithEmail`,
  `signInWithEmail`, `signInWithGoogle`, `signOut`, `getCurrentUser`,
  `getSessionUser`, `subscribeAuthUser`, `getAuthUserId`,
  `getStoredSessionUser`, `getAccessToken`, `getAuthHeader`). Screens and data
  modules depend on `AuthUser`, not Supabase `User`/`Session` types.
- **Bearer token helper.** `getAccessToken()` returns the current access token
  (or `null` when signed out) and `getAuthHeader()` returns
  `{ Authorization: 'Bearer …' }` (or `{}`). Future Pages Functions/API calls
  should use these instead of reading Supabase sessions directly.
- **Domain vs. generated types.** Domain/UI types live in `src/types/index.ts`;
  `src/types/json.ts` is the app-owned JSON type used by exports/mode storage.
  `src/types/supabase.ts` and `src/types/rows.ts` are generated/database-shaped
  types and belong to the data/backend layer. Mappers in `src/lib/mappers.ts`
  convert rows to domain objects and tolerate missing/unknown values.
- **No file storage.** Audio was removed from the app and database (migration
  15 drops `exercise_library.audio_url` and removes the `exercise-audio`
  bucket/policies). If file media is added later, define a small storage
  gateway (`upload`/`remove`/`url`) and store object keys in Postgres rather
  than provider-specific URLs.

### Auth adapter replacement point

To change auth providers later:

1. Implement `AuthGateway` in a new adapter.
2. Point `src/lib/auth.ts` at that adapter.
3. Keep stable user UUIDs (see invariants below) or add an explicit user-id
   mapping step.
4. Run the auth tests in `src/lib/auth.test.ts` and the live RLS checks.

## 2. Offline replay contract

`src/lib/offline/mutationTypes.ts` and `src/lib/offline/queue.ts` are already a
transport-neutral mutation protocol:

- every mutation has a type, ordered `createdAt`, and an optional identifiers
  payload with temp negative IDs (`slot`, `exercise`, `run`);
- `client_mutation_id` makes replayed writes idempotent via unique indexes on
  `workout_plans(user_id, client_mutation_id)` and
  `exercise_library(created_by, client_mutation_id)`;
- `src/lib/offline/replay.ts` currently translates those mutations to
  Supabase/PostgREST calls. It is the main remaining Supabase-specific data
  layer; when migrating, implement the same mutation operations in the new
  backend adapter or API, keeping the mutation payloads and ordering intact.

Keep the offline queue/replay independent of PostgREST syntax. A future HTTP
API can implement the same operations as mutation endpoints or RPCs.

## 3. Authorization and error contract

Supabase RLS remains enabled and is still the database's authority, but app
code also scopes per-user queries by `user_id` / `created_by`. Preserve this
checklist as a behavioral spec:

- user A cannot read/update/delete user B's workout plans, day completions,
  running data, favourites, hidden exercises, saves or mode state;
- shared `exercise_library` rows are readable by any authenticated user, but
  only the creator can update/archive/restore/delete them;
- any future API backend must enforce the same ownership rules server-side;
- errors are normalized through `runDb` / `AppError` codes (`offline`,
  `network`, `timeout`, `forbidden`, `validation`, etc.); raw Postgres/PostgREST
  messages are never shown to users.

Database/RLS coverage lives in `tests/db/migrations.test.ts` (PGlite) and
`tests/integration/rls.test.ts` (local Supabase stack).

## 4. Data portability invariants

- **Stable user UUIDs.** `user_profiles.id` and per-user tables reference
  `auth.users(id)`. Preserve those UUIDs across any auth provider change so
  rows do not need remapping.
- **App-owned data lives in `public` tables,** not in Auth metadata. Emails
  stay in Auth; usernames/preferences/splits live in `user_profiles`.
- **Dates/times** are stored in Postgres `date`/`timestamptz` columns and
  passed through domain code as ISO strings.
- **Idempotency keys** (`client_mutation_id`) should be added to any new
  client-created syncable write, not only planner slots/library exercises.
- **Device-only data** is explicit: theme preference, dev/UI state, Relay
  board, offline caches/queue/drafts and legacy localStorage keys are not
  server data. Everything else syncs.
- **Account deletion** is a server-side `delete_my_account()` security-definer
  RPC that removes only the caller's `auth.users` row; `ON DELETE CASCADE` and
  `SET NULL` clean up owned rows, and the client wipes local caches/session.
  Shared `exercise_library` rows created by the user are retained for other
  users (ownership becomes null) rather than deleting shared history.

## 5. Export/restore runbook and dry run

Run the automated dry run with:

```bash
npm run test:restore
```

It applies every migration (34 at the time of writing) to two fresh embedded
Postgres (PGlite) databases, seeds rows across all `public` tables in the
source (21 rows across 25 tables), exports each table
as JSON rows, restores them into the target in foreign-key order (preserving
identity columns and resetting sequences), and verifies every table matches
byte-for-byte. It also asserts that `audio_url`, the `exercise-audio` bucket
and its storage policies are absent. The script is
`scripts/db/export-restore-dry-run.mjs`.

Last dry-run result (2026-12-31, after restore/RPC hardening migrations):

```text
Applied 34 migrations to source and target (PGlite).
Exported 21 rows from 25 public tables and restored them into a fresh database.
  arcade_xp_events: 1 row(s) verified
  body_measurements: 0 row(s) verified
  exercise_favourites: 1 row(s) verified
  exercise_library: 2 row(s) verified
  feature_requests: 0 row(s) verified
  free_runs: 2 row(s) verified
  gym_places: 0 row(s) verified
  hidden_exercises: 1 row(s) verified
  marathon_completions: 1 row(s) verified
  marathon_run_logs: 1 row(s) verified
  run_activities: 1 row(s) verified
  run_activity_splits: 2 row(s) verified
  run_activity_streams: 1 row(s) verified
  run_activity_tombstones: 1 row(s) verified
  running_enrollments: 1 row(s) verified
  saved_week_splits: 1 row(s) verified
  strength_progression_rules: 0 row(s) verified
  strength_session_exercises: 0 row(s) verified
  strength_session_tombstones: 0 row(s) verified
  strength_sessions: 0 row(s) verified
  strength_sets: 0 row(s) verified
  user_mode_state: 1 row(s) verified
  user_profiles: 2 row(s) verified
  workout_day_completions: 1 row(s) verified
  workout_plans: 1 row(s) verified
Audio schema cleanup verified (no audio_url, exercise-audio bucket or storage policies).
Export/restore dry run passed.
```

See `docs/runbook.md` for the operational backup/restore procedure, incident
response and recovery objectives.

For a real Supabase migration:

1. **Back up first.** Export the `public` schema and data (for example with
   `pg_dump` against the Supabase connection string or the Supabase CLI dump
   commands). Export `auth.users` separately, preserving UUIDs, if passwords
   and identities must move.
2. **Inventory Supabase-specific pieces** that a plain Postgres restore does
   not carry:
   - the `auth` schema, `auth.uid()`, the `auth.users` FK targets and the
     `on_auth_user_created` trigger (`handle_new_user`);
   - `anon` / `authenticated` database roles and grants;
   - RLS policies that call `auth.uid()` (rewrite to the new provider's
     session/JWT function or enforce in the new API);
   - the Supabase HTTP API/PostgREST, Auth endpoints and Realtime (not used
     for app data); the `storage` schema is not used after migration 15.
3. **Restore in order:** create the new Postgres database, create equivalent
   roles/auth helper functions, apply the `public` schema, restore `auth.users`
   (or create equivalent provider users with the same UUIDs), restore
   `public` table data in FK order, then reset identity/sequence values
   (`setval`) and verify rows/triggers/RLS.
4. **Swap adapters, not screens.** Implement `src/lib/backend/*` adapters (and
   `AuthGateway`) for the new backend, point `src/lib/*` app-facing modules at
   them, then run `npm test`, `npm run test:restore` against the new schema or
   database, and the two-user authorization checks.

## 6. When actually migrating

- Preserve `AuthUser.id` UUIDs as the key for all existing rows.
- For a different Postgres host, the schema stays largely intact; only auth
  helpers, role grants, RLS expressions and the client data adapter need
  replacing. If moving to D1/SQLite, the schema types and SQL/RPC layer need a
  larger rewrite.
- Do not build a generic ORM or dual-write system now. Move one `src/lib/*`
  module's Supabase queries behind `src/lib/backend/supabase/` when you next
  touch it, keep its exported function signatures and tests unchanged, and
  keep the ESLint boundary in place.
