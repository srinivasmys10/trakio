# Trakio

A mobile-first training companion with two focused features:

- **Workout Planner** — plan a Monday-based week, build a day or the week from
  a focus like full body, upper/lower body, biceps or triceps, track
  per-exercise and per-day completion, review a six-month activity heatmap, and
  maintain a shared exercise library with optional voice cues.
- **Marathon Plan** — follow a 26-week sub-3:30 marathon plan with a week view,
  an all-weeks overview, per-plan progress and a race countdown.

Trakio is a static React single-page app that talks directly to Supabase for
authentication, Postgres data and file storage.

---

## Features

- Email/password authentication plus optional Google OAuth (PKCE).
- Weekly planner with seven collapsible day cards, exercise copy/clear actions
  and whole-day completion.
- Exercise library shared by all signed-in users; only the creator can edit or
  delete an exercise.
- Optional in-browser voice notes recorded with `MediaRecorder` and uploaded to
  Supabase Storage.
- Six-month activity heatmap with streaks, recent sessions and per-day
  tooltips.
- Marathon plan with week navigation, all-weeks overview, date-keyed progress
  and a race countdown.
- Dark and light themes, keyboard navigation, visible focus states, screen
  reader labels, reduced-motion support and mobile safe-area handling.
- URL-addressable UI state for tabs, weeks and the open exercise.

---

## Tech stack

| Layer | Choice |
|---|---|
| UI | React 19, React Router 6 |
| Language | TypeScript 5.9 (strict) |
| Build | Vite 8, React Compiler |
| Backend | Supabase: Postgres, Auth, Storage |
| Styling | Plain CSS custom properties and inline styles |
| Tests | Vitest |
| Lint | ESLint 9 flat config + `typescript-eslint` |

---

## Getting started

### Prerequisites

- Node.js `^20.19.0` or `>=22.12.0` (required by Vite 8)
- npm
- A Supabase project (free tier is fine)
- Optional: the [Supabase CLI](https://supabase.com/docs/guides/cli) for
  applying migrations

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy the template and fill in your project values:

```bash
cp .env.example .env
```

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

Both values are available in the Supabase dashboard under **Project Settings →
API**. The anon key is safe to expose in a browser app because access is
controlled by Row Level Security (RLS); never put the service-role key in this
file.

`src/lib/supabase.ts` throws at startup if either variable is missing.

### 3. Set up Supabase

Apply the SQL migrations in `supabase/migrations/` **in filename order**:

1. `20261220000000_baseline_schema_and_rls.sql` — tables, RLS policies, signup
   trigger, storage bucket and storage policies.
2. `20261222000000_add_workout_slot_completed_at.sql` — adds the per-slot
   completion timestamp and backfills it.
3. `20261222000001_add_performance_indexes.sql` — indexes plus the
   `get_exercise_last_performed()` aggregate RPC.
4. `20261223000000_typed_columns_and_completion_sync.sql` — converts ownership
   to `uuid` (FKs to `auth.users`), `week_start` to `date` and `weekday` to the
   `weekday` enum; rewrites RLS to `= auth.uid()`; keeps `completed` and
   `completed_at` in sync with a trigger; adds NOT VALID check constraints.
5. `20261223000001_exercise_archive_progress_tables.sql` — adds
   `exercise_library.archived_at` and a trigger that archives instead of
   cascade-deleting an exercise referenced by any plan; adds
   `marathon_completions` and `exercise_favourites` (owner-only RLS); drops the
   legacy meal/gym tables.
6. `20261223000002_contract_drop_completed_boolean.sql` — drops the legacy
   `completed` boolean and its sync trigger; the client reads and writes
   `completed_at` only.

Migrations 4–5 are the expand phase and 6 is the contract phase of the
typed-schema change. Run the pre-flight query in the header of migration 4
before `supabase db push` on an existing deployment.

With the Supabase CLI linked to your project:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Alternatively, open the SQL editor in the Supabase dashboard and run each file
in order. The baseline migration is written to be safe on a fresh project and
on an existing deployment.

For local development (Docker required for the Supabase stack):

```bash
npm run db:start     # start local Supabase
npm run db:reset     # apply all migrations to the local database
npm run db:types     # generate src/types/supabase.ts from the local schema
```

#### Auth

- Enable the **Email** provider. Decide whether email confirmation is required;
  the sign-up form handles both flows.
- Optional: enable **Google** under **Authentication → Providers**. Add your app
  origin (for example `http://localhost:5173` and your production URL) to the
  **Site URL** and **Redirect URLs** allow-list.
- OAuth uses PKCE, so the callback must return to a URL registered for the
  project. The app reads callback errors and strips them from the address bar.
- Sign-up metadata (display name and optional username) is used by the
  `on_auth_user_created` database trigger to create the `user_profiles` row.

#### Storage

The baseline migration creates the public `exercise-audio` bucket with:

- a 5 MB file-size limit,
- an audio MIME allow-list (`audio/webm`, `audio/ogg`, `audio/mp4`,
  `audio/mpeg`, `audio/wav`),
- public read access,
- insert/update/delete policies restricted to the authenticated owner's folder
  (`{userId}/…`).

No manual bucket creation is required when the migration is applied.

### 4. Run locally

```bash
npm run dev
```

Vite prints the local URL (normally `http://localhost:5173`).

---

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Type-check with `tsc -b` and build to `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run ESLint |
| `npm test` | Run the Vitest suite once |
| `npm run test:db` | Apply all migrations to embedded Postgres (PGlite) and run schema/RLS tests — no Docker needed |
| `npm run test:integration` | Run the two-user RLS suite against the local Supabase stack (`db:start` + `db:reset` first) |
| `npm run db:start` / `db:stop` / `db:reset` | Start / stop the local Supabase stack, re-apply migrations |
| `npm run db:types` | Generate TypeScript database types from the local schema |

---

## Project structure

```text
src/
├── App.tsx                 # auth gate, app shell, routes, feature registry
├── features/
│   ├── workout/            # planner, week plan, day cards, grouping
│   ├── library/            # exercise list, detail, form, audio, body diagram
│   ├── overview/           # activity heatmap
│   └── marathon/           # marathon plan, week nav, day cards, overview
├── components/             # shared shell components (auth, nav, pickers)
├── hooks/                  # React state/effect wrappers
├── lib/                    # data access and pure helpers (no React imports)
├── data/                   # marathon plan definitions
├── types/                  # domain and database row types
└── pages/                  # thin route entry points
```

Dependency direction is one-way:
`pages → features → components/hooks → lib → supabase-js`, with
`features → data`. See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full
contract, security model and route/query-parameter details.

---

## Data and security model

- **Per-user data:** `workout_plans`, `workout_day_completions`,
  `marathon_completions` and `exercise_favourites` are readable and writable
  only by the owning user, enforced by RLS (`user_id = auth.uid()`, all
  `uuid`). `week_start` is a `date` and `weekday` is a Postgres enum. Every
  client mutation is additionally scoped by `user_id` and checks that a row
  was actually affected.
- **Profiles:** `user_profiles` holds `id`, optional `username` and
  `created_at`. It does **not** store email addresses. Only the owner can read
  or update their row, and usernames are unique case-insensitively.
- **Exercise library:** all signed-in users can read the shared library;
  inserts, updates and deletes require `created_by = auth.uid()`. Rows created
  before ownership was tracked (`created_by is null`) are read-only. Deleting
  an exercise archives it (`archived_at`): it disappears from the library while
  plans that already reference it keep their slots.
- **Progress and favourites:** marathon completion dates and exercise
  favourites are stored per user in `marathon_completions` and
  `exercise_favourites` (owner-only RLS). Legacy device-local values are
  imported once on first load.
- **Audio:** uploads are validated client-side for size and MIME type, stored
  under the user's own folder, and written with `upsert: false`. Storage RLS
  independently enforces the folder owner.
- **Auth:** email-only sign-in (no username-to-email lookup), PKCE OAuth,
  sanitized error messages, and sign-out clears device-local user data and
  in-memory caches.

---

## Testing

```bash
npm test
```

The Vitest suite covers pure date helpers, auth error mapping, database row
mappers, server-backed marathon progress and favourites (including legacy
localStorage import), retry/backoff policy, database error mapping, and the
exercise-library/workout-plan data layer with mocked Supabase clients.

The database suite (`npm run test:db`) applies every migration to an embedded
Postgres (PGlite) with minimal `auth`/`storage` stubs and checks column types,
the contract drop of the legacy `completed` boolean, the signup trigger, the
archive-on-delete trigger and RLS for two users across all tables, the
last-performed RPC and storage writes. `npm run test:integration` repeats the RLS checks through PostgREST
with two real Auth users against a running local Supabase stack.

There are currently no component or end-to-end tests; use the manual checklist
below for UI and auth verification.

---

## Deployment

1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the hosting
   provider's build environment.
2. Run `npm run build`. The static output is written to `dist/`.
3. Deploy `dist/` to any static host. `public/_redirects` provides the SPA
   fallback (`/* /index.html 200`) for hosts that support it; configure an
   equivalent rewrite on other hosts.
4. Add the production origin to Supabase Auth's Site URL and Redirect URLs.

Environment variables are read at build time, so changing them requires a new
build.

---

## Manual rollout checklist

Run this once against the target Supabase project and deployment:

- [ ] Apply all three migrations in order and confirm they succeed.
- [ ] Sign up with email and confirm the `user_profiles` row is created by the
      trigger (with the username from sign-up metadata, if provided).
- [ ] Confirm email delivery / confirmation flow if email confirmation is on.
- [ ] Sign in with email, sign in with Google (if enabled), and sign out.
- [ ] With two test users, verify user B can read user A's exercises but cannot
      edit or delete them, and cannot read user A's workout rows.
- [ ] Upload a valid audio cue; confirm it lands under the user's folder and
      plays back.
- [ ] Try an oversized file (>5 MB) and a non-audio file; confirm both are
      rejected.
- [ ] Navigate weeks and tabs, reload the page, and confirm URL state restores
      the same view.
- [ ] Check light/dark themes, keyboard-only navigation, focus visibility and a
      narrow mobile viewport.

---

## Known limitations

- Legacy `marathon_completed_v1` progress (week/day-keyed) is cleared on
  sign-out and is not migrated; newer `trakio_marathon_v2_{planId}` and
  `trakio_exercise_favourites_v1` values are imported into the database once on
  first load.
- Deleting an exercise archives it; its audio object is left in storage for
  plans that still reference it.
- Exercise-library rows with no recorded owner are read-only.
- There is no offline mode or background sync.

---

## Further reading

- [ARCHITECTURE.md](./ARCHITECTURE.md) — routing, feature modules, database
  contract, security policies, design system and local persistence keys.
- [PERFORMANCE.md](./PERFORMANCE.md) — profiling method, the startup layout
  bottleneck that was found, before/after benchmarks, and why the 10× target
  was not reachable for this workload.
