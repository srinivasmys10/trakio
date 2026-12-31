# Trakio

A mobile-first training companion with two focused features:

- **Workout Planner** — plan a Monday-based week, build a day or the week from
  a focus like full body, upper/lower body, biceps or triceps (preview the
  picks and **Shuffle** for a different mix; exercises done in the last 7 days
  go to the back). **Build my week** gives each day its own focus (up to two,
  e.g. Chest + Upper body) and count, from a ready-made split (five-day split,
  Push / Pull / Legs, Upper / Lower, Full body ×3) or your own; you preview the
  whole week, shuffle a day or the week, swap single exercises, and get a
  warning when back-to-back days work the same muscles or a heavy leg day lands
  on or before a hard run in your running plan (with a one-tap day swap). Your
  split is saved to your account, so it follows you to other devices. Save up
  to 12 named splits (e.g. "Strength block", "Race week") under **My splits**,
  then load, update, rename or delete them (delete has Undo). Track per-exercise and per-day completion, review a six-month activity heatmap, and
  maintain a shared exercise library.
- **Running** — log any run (date, distance, time, notes, pace), or start one of
  five prebuilt plans: Aerobic Base Builder (8 weeks), First 5K, Faster (8),
  10K Strong (10), Half Marathon, Confident (12) and Sub-3:30 Marathon (26).
  A plan has a week view, an all-weeks overview, progress and, for race plans,
  a countdown. The Runs tab has stats: this week vs last week, 4-week average,
  week streak, average and best pace, longest run, biggest week, and charts of
  weekly progress and average pace (with a table view). Filter the stats by
  **All**, **Run** or **Walk**, switch the charts between **4 wk**, **12 wk**
  and **1 yr**, or open **Details** (or select any bar) for a week-by-week
  breakdown with activity totals, comparisons and run links. The summary line
  shows that range's distance, activity count, weekly average and pace, and
  the change against the same span before it. Filter and range choices are
  remembered on the device. With a plan running,
  each plan week shows its planned distance as a dashed outline behind the bar
  (bars that reach 90% of plan are highlighted), the "This week" tile shows
  planned and due-so-far distance, a "Plan vs actual" line gives the share of
  due distance covered and how many finished weeks were on target, and the
  weekly table gets a Plan column.
- **Feature requests and changelog** (`/features`): any signed-in user can
  submit a feature request from the user menu (top-right avatar) or the
  Features page, read all requests, and browse release notes grouped by version
  from the repo-maintained `CHANGELOG.md`.
- **Modes** — seventeen alternative ways to use the same data, each with its
  own pages, from **Arcade Quest** and **Paper Ledger** through **Field Lab**,
  **Relay** and **Long Game**. See [Modes](#modes).

Trakio is a static React single-page app that talks directly to Supabase for
authentication and Postgres data.

---

## Features

- Email/password authentication plus optional Google OAuth (PKCE).
- Weekly planner with seven collapsible day cards, exercise copy/clear actions
  and whole-day completion.
- **Scan a workout list** in Build day (standard planner and every mode’s Build
  day dialog): take a photo or choose an image, or paste/edit text; browser-side
  OCR runs on-device with self-hosted assets, then matched and unmatched rows
  are reviewed before anything is added. Headings and notes are filtered,
  unmatched rows stay unselected until you pick a library match or explicitly
  choose to create them, and creating new exercises requires one shared-library
  confirmation. If adding the batch fails, newly created exercises are removed
  again (best effort).
- Offline support: an app-shell service worker precaches the UI and caches the
  OCR runtime on demand, while IndexedDB stores cached read snapshots, a queue
  of planner/running/preference writes, and local exercise drafts. Core planner
  edits, completions, day clears, running runs/plans, favourites, hidden
  exercises, mode state and run logs work offline and sync automatically when
  online (app start, reconnect, focus/visibility and after writes). New shared
  library exercises stay on-device as drafts and are published only after an
  explicit online confirmation.
- Exercise library shared by all signed-in users; only the creator can edit or
  delete an exercise. Optional structured metadata (slug, primary/secondary
  muscles, equipment, difficulty, step-by-step instructions, scan aliases)
  powers filters and search with fallback for legacy exercises; starter rows
  are read-only. The starter catalogue itself is not seeded yet (provenance
  sign-off pending).
- **Tools & data** (lazy `/tools` and `/settings/data` routes): offline
  calculators for Epley 1RM, plate loading, warm-up ramp, RPE load, BMI and
  DOTS/Wilks with kg/lb and cm/in display units; versioned JSON **Export my
  data** generated on-device (explicit field allowlist, size cap omits saved
  mode data, then gym places, then strength history, then body measurements, never uploaded).
- **Body measurements** (lazy `/body` route): bodyweight, neck, shoulders,
  chest, upper arm, forearm, waist, hips, thigh, calf, body fat, blood
  pressure (with diastolic) and resting pulse; optional left/right side and
  notes; canonical kg/cm/%/mmHg/bpm storage, display-unit conversion, history,
  simple SVG trend chart, edit/delete confirmation and offline queued sync.
  Informational only, not medical advice.
- **Strength logging** (lazy `/strength` routes): start from a planned day, a
  built-in template or a blank workout; log exercises/sets with weight, reps,
  optional RPE, set kind (working/warm-up/drop/failure), set notes and rest
  seconds; per-exercise rest timer with pause/skip/+15s and audio/vibration
  cue; auto-saved on-device draft with Resume/Discard after reload; finish
  offers an optional planner-completion prompt but never auto-completes or
  changes Arcade XP. History list/detail, edit/delete (tombstoned so offline
  copies cannot resurrect it), exercise search, previous-session hint and
  stale-session refresh when another device saved first. Offline finish/delete
  queue through the shared sync queue and optimistic cache.
- **Strength analytics and progression** (lazy `/strength/progress`): Epley
  estimated 1RM for working sets (1–12 reps), heaviest working weight and best
  e1RM PR badges (ties to earliest), volume excluding warm-up, working sets by
  muscle group (primary 1, secondary 0.5 using structured metadata), per-exercise
  history and SVG trends, bodyweight-relative strength when bodyweight exists.
  Optional per-exercise progression rules (`linear`, `double`, `volume`,
  `amrap`) suggest next targets from logged history with explainable rationale
  and deload prompts after two missed target sessions; suggestions are never
  applied automatically. Deload is a manual session flag.
- **Templates** (lazy `/strength/templates`): built-in original templates
  matched by name/alias against the user's own library; unmatched exercises
  are shown explicitly and never auto-created. **Start template** creates a
  session; **Apply to a week** adds the matched exercises as normal editable
  planner slots for a chosen week/day (sets, reps and notes preserved),
  requires explicit confirmation when that week already has slots, never
  deletes or overwrites existing slots, and links to the planner and a new
  workout.
- **Import and restore** (lazy `/strength/import` and `/settings/data`):
  preview Hevy or Strong CSV exports on-device (≤10 MB), review sessions and
  sets, map or create unmatched exercises, then save through the strength RPC
  with `source='import'` and a deterministic `source_uid` so re-importing the
  same file skips already-imported workouts. Trakio JSON backups restore with
  validated preview and explicit **Merge** or confirmed **Replace**; the file
  is never uploaded.
- **Workout share image** (session detail → **Share image**, lazy dialog):
  draws a summary card on-device with session name, date, key totals and
  exercises/sets (and optional PR badges); notes stay out unless the user
  turns them on; no bodyweight or health data is included. Uses the native
  share sheet or browser download, with a text fallback if drawing fails.
- **Gym places** (lazy `/places` route): named owner-only places with
  equipment, plates, bar weight and dumbbells; select a place to filter the
  library and builder (strict filtering is opt-in so exercises with empty
  metadata stay visible by default) and to drive the plate and warm-up
  calculators. Saves/deletes validate and queue offline.
- Removing an exercise or clearing a day happens straight away, with **Undo**
  in the notification (no confirm dialogs).
- Seventeen modes on the same real data, opened from **Modes** in the header
  (keyboard navigable with arrows, Home/End and type-ahead), with an optional
  saved default mode per account.
- Run logs everywhere: free runs and plan sessions with distance, duration,
  notes and average pace. Deleting a run offers Undo.
- Record a run (`/record`): GPS status, live distance/time/pace/splits and
  route, pause and auto-pause, recovery after a crash. In the Android app the
  screen can lock (native location foreground service, see `docs/native.md`);
  in a phone browser the screen stays on and screen-off time is shown as a gap,
  never guessed. Desktop browsers can view runs but not record.
- Recorded run detail (`/runs/:id`): route (drawn offline, with a MapLibre map
  when online), summary, kilometre splits, pace/elevation/heart-rate charts,
  notes and effort, editable title/notes/effort, delete with Undo. Linked from
  the run history in the standard app and every mode. Map style is set with
  `VITE_MAP_STYLE_URL` (see `.env.example`). Runs and walks with a recorded GPS
  route include Strava-style replay: play/pause, scrub the moving-time
  timeline, choose 1× / 2× / 4× speed, and watch the travelled route highlight
  with a moving marker while pauses and signal gaps are skipped. Replay works
  on the SVG route offline and without WebGL, and respects reduced motion.
- Export a run as **TCX or GPX** (route, laps, heart rate, cadence) for Strava,
  Garmin Connect and others, and **import GPX, TCX or FIT** files (also `.gz`)
  from other apps and watches, with a preview and duplicate check. Files are
  made and read on the device; nothing is uploaded except the saved run.
- **Google Health** (Android, optional): save runs recorded with Trakio to
  Health Connect (with route, heart rate and elevation; edits and deletes sync)
  and bring in runs from watches and other apps from the last 30 days. A
  separate opt-in writes finished strength workouts as strength-training
  exercise sessions (name, time range and notes only — never sets, weights,
  bodyweight or measurements); edits and deletes resync and permission denial
  leaves the link queued for retry.
- iPhone app records with the screen locked (When In Use location with the
  background location mode), sharing the same recorder as Android.
- Best efforts (400 m to marathon) with personal-record badges, a km/mi
  switch with mile splits, terrain elevation for phones without a barometer,
  and Bluetooth heart-rate straps (Chrome and the Android app).
- Share any run as an image (run detail → **Share image**): summary, map or
  route, pace per km, every split, elevation/heart-rate charts and notes,
  drawn on the device in light or dark. The map and route can be left out.
- Six-month activity heatmap with streaks, recent sessions and per-day
  tooltips.
- Prebuilt running plans, started this week, next week or on a date you
  choose: pick a start Monday, or a race / finish date and the plan is worked
  back from it. One plan is active at a time, and switching keeps the old
  plan's progress.
- Dark and light themes, keyboard navigation, visible focus states, screen
  reader labels, reduced-motion support and mobile safe-area handling.
- URL-addressable UI state for tabs, weeks and the open exercise.

---

## Tech stack

| Layer | Choice |
|---|---|
| UI | React 19, React Router 7 |
| Language | TypeScript 5.9 (strict) |
| Build | Vite 8, React Compiler |
| Backend | Supabase: Postgres, Auth |
| Styling | Plain CSS custom properties and inline styles |
| Tests | Vitest, Playwright (browser E2E), PGlite (database) |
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

Apply the SQL migrations in `supabase/migrations/` **in filename order** (34 files):

1. `20261220000000_baseline_schema_and_rls.sql` — tables, RLS policies and
   signup trigger (the historical baseline also created the legacy
   `exercise-audio` bucket and policies, dropped by migration 15).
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
7. `20261224000000_modes_run_logs_arcade_xp.sql` — **additive only**: adds
   `user_profiles.preferred_mode` (the saved default mode), `marathon_run_logs`
   (distance, duration and notes per session date) and the append-only
   `arcade_xp_events` ledger, all with owner-only RLS. Nothing existing is
   changed or dropped.
8. `20261224000001_running_enrollments_free_runs.sql` — **additive only**: adds
   `running_enrollments` (which prebuilt plan a user follows, from which
   Monday; one active per user) and `free_runs` (runs logged without a plan),
   both owner-only. Users with sub-3:30 progress get an active enrolment on the
   original dates, so their ticks and run logs carry over unchanged.
9. `20261224000002_user_week_split.sql` — **additive only**: adds
   `user_profiles.week_split` (the Build-my-week split as small versioned
   JSON), written through the existing owner-only update policy.
10. `20261224000003_saved_week_splits.sql` — **additive only**: adds the
    `saved_week_splits` table (named splits, max 12 per user, names unique per
    user ignoring case) with owner-only access.
11. `20261224000004_hidden_exercises.sql` — **additive only**: adds
    `hidden_exercises` (exercises a user hid from their own library), with
    owner-only access.
12. `20261225000000_expand_preferred_mode.sql` — forward-only fix widening the
    `user_profiles.preferred_mode` check to all 17 registered mode IDs.
13. `20261225000001_user_mode_state.sql` — **additive only**: adds
    `user_mode_state`, one size-limited JSON object per `(user, mode)` with
    owner-only RLS for mode-native account data (Field Lab notebook, Gauge
    check-ins).
14. `20261226000000_offline_idempotency.sql` — **additive only**: adds nullable
    `client_mutation_id` columns and unique indexes on
    `workout_plans(user_id, client_mutation_id)` and
    `exercise_library(created_by, client_mutation_id)` for idempotent offline
    replay.
15. `20261226000001_remove_exercise_audio.sql` — removes the unused audio
    schema: drops `exercise_library.audio_url`, deletes legacy objects from the
    `exercise-audio` bucket, removes the bucket and drops its storage policies.
16. `20261227000000_run_activities.sql` — rich run activities and splits/streams/
    tombstones with owner-only RLS and write RPCs (see ARCHITECTURE.md).
17. `20261228000000_run_activity_import_dedupe.sql` — replaces
    `save_run_activity` so duplicate file/Health Connect imports return
    `duplicate` instead of failing.
18. `20261229000000_activity_type.sql` — adds `run`/`walk` activity type to
    rich activities and mirrored free runs.
19. `20261230000000_feature_requests.sql` — adds the Feature requests table
    with owner-scoped insert/read policies.
20. `20261231000000_validate_legacy_constraints.sql` — cleans legacy rows and
    validates the NOT VALID constraints from migration 4.
21. `20261231000001_exercise_library_limits.sql` — length/cardinality bounds
    and a per-user insert rate limit on the shared exercise library.
22. `20261231000002_feature_requests_hardening.sql` — hides creator UUIDs via a
    `list_feature_requests` cursor RPC, adds submit rate limits, owner delete
    and service-role moderation.
23. `20261231000003_mode_state_versions.sql` — adds revisioned
    `save_user_mode_state`/`delete_user_mode_state` RPCs with optimistic
    conflict detection.
24. `20261231000004_run_activity_timestamps.sql` — rejects far-future client
    edit timestamps and returns `stale` for older edits.
25. `20261231000005_account_deletion.sql` — security-definer
    `delete_my_account()` RPC (deletes only `auth.uid()`; cascades remove all
    user-owned rows).
26. `20261231000006_exercise_metadata.sql` — **additive only**: optional
    structured exercise metadata (`slug`, muscles, equipment, difficulty,
    instructions, aliases, `is_starter`) with shape limits, partial unique
    slug index, read-only starter rows and an archive trigger extended for
    future strength-session references.
27. `20261231000007_body_measurements.sql` — **additive only**: owner-only
    `body_measurements` (bodyweight, waist, chest, hips, body fat, canonical
    kg/cm/% units, range/note/date checks, client-UUID idempotency index and
    metric/date index; rows cascade on account deletion).
28. `20261231000008_strength_sessions.sql` — **additive only**:
    `strength_sessions`, `strength_session_exercises`, `strength_sets` and
    `strength_session_tombstones` with owner-only select RLS, direct child
    writes revoked, atomic security-definer `save_strength_session` /
    `delete_strength_session` RPCs, shape/count/range checks, stale-write
    detection, tombstone guard and archive trigger coverage.
29. `20261231000009_strength_progression_rules.sql` — **additive only**:
    owner-only `strength_progression_rules` (one per user/exercise, allowlisted
    JSONB config ≤ 2000 bytes, owner RLS CRUD).
30. `20261231000010_body_measurements_expanded.sql` — widens the
    body-measurement metric/unit constraints for neck, shoulders, upper arm,
    forearm, thigh, calf, blood pressure (with required diastolic 30–180) and
    resting pulse; existing rows remain valid.
31. `20261231000011_gym_places.sql` — **additive only**: owner-only
    `gym_places` (name, allowlisted equipment array, validated plates JSONB,
    bar weight, dumbbells), owner RLS CRUD, 20-place per-user insert limit and
    account-deletion cascade.
32. `20261231000012_rpc_hardening.sql` — hardens
    `save_strength_session`/`save_run_activity` with input validation,
    per-user/session advisory locks, deterministic stale/idempotent replay,
    duplicate/conflict outcomes and safe error mapping.
33. `20261231000013_restore_rpcs.sql` — adds owner-scoped
    `clear_user_restore_data()` transactional replace cleanup and
    `restore_strength_session(jsonb)` tombstone-bypassing restore.
34. `20261231000014_username_availability.sql` — adds the preflight
    `is_username_available(text)` RPC while the unique index remains the
    race-safe guard.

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

No Supabase Storage bucket is used. Audio cues were removed entirely, and
migration 15 deletes any legacy objects in the `exercise-audio` bucket, removes
the bucket and its policies, and drops `exercise_library.audio_url`. If you
still want to keep old recordings, export them before applying migration 15.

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
| `npm run test:restore` | Export/restore dry run of all `public` tables between fresh migrated PGlite databases |
| `npm run test:load` | Synthetic large-table load check (5k exercises, 50k slots, 5k runs, 2k requests) in PGlite |
| `npm run test:e2e` | Playwright browser smoke suite against a local fake Supabase + Vite dev server (desktop + mobile viewports) |
| `npm run test:e2e:real` | Live-backend Playwright suite against the local Supabase stack |
| `npm run test:e2e:pwa` | Production-build service-worker/PWA offline launch test |
| `npm run test:integration` | Run the live Supabase/PostgREST RLS, concurrency and restore suite (local stack or configured test project) |
| `npm run check:docs` / `check:pwa` / `check:secrets` | Documentation drift, built PWA precache and local secret hygiene checks |
| `npm run db:start` / `db:stop` / `db:reset` | Start / stop the local Supabase stack, re-apply migrations |
| `npm run db:types` | Generate TypeScript database types from the local schema |
| `npm run native:sync` | Build the web app and sync `dist/` + config into Android and iOS |
| `npm run mobile:assets` | Regenerate native app icons and splash screens from `assets/icon.svg` |
| `npm run android:open` / `npm run ios:open` | Open the native project in Android Studio / Xcode |

---

## Project structure

```text
src/
├── App.tsx                 # auth gate, app shell, routes, feature registry
├── modes/                  # 17 modes (Arcade Quest … Long Game)
│   ├── registry.ts         # mode list, URLs and default-mode redirects
│   ├── ModeContext.tsx     # shared shell: data-mode, theme, Exit, Make default
│   ├── data.ts             # week / library / activity / running hooks for modes
│   ├── ui.tsx              # shared dialogs: build a day, exercise sheet, run log
│   ├── modes.css           # dialog + toast chrome driven by --md-* variables
│   └── <mode>/             # shell, four pages and a stylesheet per mode
├── features/
│   ├── workout/            # planner, week plan, day cards, grouping
│   ├── library/            # exercise list, detail, form, body diagram
│   ├── overview/           # activity heatmap
│   ├── body/               # body measurements page, trend chart, CSS
│   ├── strength/           # strength hub, editor, detail, progress, templates, rest timer
│   ├── settings/           # data export page, CSS
│   ├── tools/              # calculators page, CSS
│   └── running/            # Running page, shared running store, plan views, run form
├── components/             # shared shell components (auth, nav, pickers)
├── hooks/                  # React state/effect wrappers
├── lib/                    # data access and pure helpers (no React imports)
├── data/                   # prebuilt running plans (sub-3:30 marathon + generated plans)
├── types/                  # domain and database row types
└── pages/                  # thin route entry points
```

Dependency direction is one-way:
`pages → features → components/hooks → lib app-facing modules → backend adapters`,
with `features → data`. UI code cannot import Supabase clients, adapters or
generated types (enforced by ESLint). See [ARCHITECTURE.md](./ARCHITECTURE.md)
for the full contract, security model and route/query-parameter details, and
[docs/decoupling.md](./docs/decoupling.md) for backend boundaries and the
export/restore runbook.

---

## Modes

The standard app stays as it is. Each mode is a separate area with its own URL,
header, navigation and four pages, built on the same planner, library and
marathon data, so a tick, a removed exercise or a logged run shows up
everywhere.

| Mode | Idea | Sections |
|---|---|---|
| Arcade Quest | Quests, XP, levels, badges and boss runs | Today `/arcade` · Campaign `/arcade/campaign` · Codex `/arcade/codex` · Runs `/arcade/runs` |
| Paper Ledger | A printed training register | Today `/paper` · The Week `/paper/week` · The Index `/paper/index` · Road Notes `/paper/road` |
| Body Atlas | Every view read from the body diagram | Today `/atlas` · Week `/atlas/week` · Movements `/atlas/movements` · Cardio `/atlas/cardio` |
| Training Blueprint | Drawing sheets, parts lists, a route profile | Assembly `/blueprint` · Arrangement `/blueprint/arrangement` · Parts `/blueprint/parts` · Route `/blueprint/route` |
| Kinetic Pop | A loud magazine issue | Today `/kinetic` · Week `/kinetic/week` · Library `/kinetic/library` · Running `/kinetic/running` |
| Camp Eight | The week as a mountain, reps as altitude | Base Camp `/camp` · The Ascent `/camp/ascent` · The Outfitter `/camp/outfitter` · The Valley `/camp/valley` |
| The Score | A nocturnal caper dossier | Tonight’s Job `/score` · The Wall `/score/wall` · The Fence `/score/fence` · Getaway `/score/getaway` |
| Matchday | The week as a season | Matchday `/matchday` · Fixtures `/matchday/fixtures` · Transfer Room `/matchday/transfers` · Commentary `/matchday/commentary` |
| T-Minus | Mission control countdown to launch | Go / No-Go `/tminus` · Flight Plan `/tminus/flightplan` · Systems `/tminus/systems` · Telemetry `/tminus/telemetry` |
| Cadence | A silent graphic score for the week | First Bar `/cadence` · The Score `/cadence/score` · Motif Index `/cadence/motifs` · Long Movement `/cadence/movement` |
| Allotment | Seven garden beds grown from real training | Today’s Bed `/allotment` · The Plots `/allotment/plots` · Seed Library `/allotment/seeds` · Watercourse `/allotment/watercourse` |
| Loom | The week woven thread by thread | On the Loom `/loom` · The Cloth `/loom/cloth` · Thread Cabinet `/loom/threads` · The Runner `/loom/runner` |
| Microclimate | The week read as seven days of weather | Now `/microclimate` · Forecast `/microclimate/forecast` · Field Guide `/microclimate/guide` · Weather Track `/microclimate/track` |
| Gauge | Spend only the recovery you actually have | Readiness `/gauge` · Load Ledger `/gauge/load` · Recovery Shelf `/gauge/recovery` · Run Stress `/gauge/stress` |
| Field Lab | Small self-experiments on your own training | Experiment `/fieldlab` · Protocol `/fieldlab/protocol` · Armory `/fieldlab/armory` · Trials `/fieldlab/trials` |
| Relay | A personal local baton board for your real crew | Baton `/relay` · Crew Board `/relay/board` · Crew Picks `/relay/picks` · Long Run `/relay/longrun` |
| Long Game | Every session on one timeline to race day | Now `/longgame` · Timeline `/longgame/timeline` · Due Again `/longgame/due` · Campaign `/longgame/campaign` |

- **Opening:** **Modes** in the header opens any mode for a visit. **Make
  default** inside a mode saves it to `user_profiles.preferred_mode`; while a
  default is set, `/`, `/workout` (Overview, Week Plan, Library) and
  `/running` redirect to the matching section. **Exit** clears the default
  and returns to `/workout`.
- **Everywhere:** tick exercises, remove one or clear a day with Undo, mark a
  day complete, build a day (auto-build by focus or pick manually), browse
  weeks, search and filter the library by type, muscle or favourites, open
  how-to steps and the body diagram, log any run, start or switch a prebuilt
  plan, and tick or log plan sessions with distance, time and notes.
- **Light/dark:** every mode follows the app theme and has its own toggle.
  Arcade is always dark.
- **Account data:** Field Lab and Gauge save their mode-native state to
  `user_mode_state` (one row per user and mode) with a local cache and pending
  marker so edits work offline and retry on the next visit. **Relay is
  intentionally local-only:** its roster, done-day toggles, baton passes,
  cheers and shareable copies stay in this browser profile and are never sent
  to teammates; there is no crew sync or backend.
- **Performance:** every mode is its own lazy chunk with its own stylesheet
  and fonts (`public/fonts/modes/`), so the standard app's startup is
  unchanged.
- **Muscle names:** impact areas are free text, so `src/modes/muscles.ts`
  folds spellings such as “delts”, “pecs” or “quadriceps” onto one list for
  grouping and filtering.

### Arcade Quest XP

| Reward | XP |
|---|---|
| Exercise cleared | 25 |
| Every exercise on a day cleared | 50 |
| Run logged (plan session or free run) | 80 |
| Long-run bonus | +40 |
| Plan phase cleared (every session in it) | 150 |
| Plan race day | 500 |

Rewards are paid once each, stored in `arcade_xp_events` and never taken back:
unticking, removing a quest or removing a run log keeps XP already earned. The
first time Arcade opens it credits your existing history. Levels follow
`75 × (level − 1) × level` total XP (level 2 at 150, 3 at 450, 4 at 900, up to
99). Ten badges include Long Hauler (5 long runs), Phase Breaker (a whole phase)
and Finisher (race day). The rules are in `src/lib/arcade.ts`.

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
- **Progress and favourites:** plan completion dates and exercise
  favourites are stored per user in `marathon_completions` (keyed by the
  enrolment's progress key) and
  `exercise_favourites` (owner-only RLS). Legacy device-local values are
  imported once on first load.
- **Runs, plans and default mode:** `marathon_run_logs` and `free_runs`
  (distance 0–200 km, duration 0–24 h, notes ≤ 500 characters),
  `running_enrollments` (Monday starts, one active plan) and
  `user_profiles.preferred_mode` are owner-only and validated by check
  constraints.
- **Mode-native state:** `user_mode_state` stores one JSON object per
  `(user_id, mode_id)` (payload ≤ 64 KB), readable and writable only by the
  owner. Deleting a mode's row removes only that mode's data.
- **Relay notes:** stored under a per-profile localStorage key only; nothing in
  Relay calls Supabase and teammates never sign in to see it.
- **Arcade XP:** `arcade_xp_events` is append-only. Users can read and insert
  their own rows but there are no update or delete policies, every reward has
  a unique `(user_id, ref_key)`, and a check constraint fixes the XP for each
  kind, so XP cannot be edited, revoked or inflated from the client.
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
localStorage import), retry/backoff policy, database error mapping, the
exercise-library/workout-plan data layer with mocked Supabase clients, mode
state persistence and sign-out cleanup, Relay/Gauge/Field Lab storage,
`ModesMenu` keyboard helpers, and schema-driven checks that every mode is
lazy-loaded, routed, isolated from other mode folders and renders each section
through SSR smoke tests.

The database suite (`npm run test:db`) applies every migration to an embedded
Postgres (PGlite) with minimal `auth`/`storage` stubs and checks column types,
the contract drop of the legacy `completed` boolean, the signup trigger, the
archive-on-delete trigger and RLS for two users across all tables, the
last-performed RPC, offline idempotency keys and removal of the legacy audio
schema. `npm run test:restore` exports every `public` table from a migrated
fresh database and verifies the rows restore identically into another one
(see `docs/decoupling.md`). `npm run test:integration` repeats the RLS checks
through PostgREST with two real Auth users against a running local Supabase
stack.

GPS field traces: `npm test` also replays every anonymised real recording in
`src/lib/running/__fixtures__/field/` and fails if one misses its accuracy
target. `npm run tune` sweeps engine thresholds over those traces, and
`TRACE=run.jsonl REF_KM=4 npm run tune` reports one trace (see
`docs/m6-field-testing.md`).

There are no browser end-to-end tests; use the manual checklist below for UI
and auth verification.

---

## Deployment

1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the hosting
   provider's build environment.
2. Run `npm run build`. The static output is written to `dist/`.
3. Deploy `dist/` to any static host. `public/_redirects` provides the SPA
   fallback (`/* /index.html 200`) for hosts that support it; configure an
   equivalent rewrite on other hosts.
4. Serve the headers in `public/_headers` (CSP with hashed inline boot scripts,
   HSTS, frame denial, nosniff, COOP, Referrer-Policy, Permissions-Policy).
   Hosts that read `_headers` apply them automatically; configure the same
   headers elsewhere. `vite.config.ts` keeps the boot-script hashes in sync at
   build time and `node scripts/check-built-headers.mjs` verifies the built
   `dist/_headers`.
5. Add the production origin to Supabase Auth's Site URL and Redirect URLs.
6. Optional crash telemetry: set `VITE_TELEMETRY_ENDPOINT` at build time to a
   collector URL. Reports are off when unset and are scrubbed of routes,
   identifiers, emails and tokens before sending (`src/lib/telemetry.ts`).

Environment variables are read at build time, so changing them requires a new
build.

---

## Performance

`npm run bench` measures startup against a fake Supabase in headless Chrome
(see `scripts/bench/README.md`). On repeat visits the planner is painted from a
saved copy of its last screen before the app's JavaScript loads
(`PERFORMANCE.md`); set `localStorage.trakio_snapshot_off = '1'` to turn that
off on a device.

---

## Manual rollout checklist

Run this once against the target Supabase project and deployment:

- [ ] Apply all 34 migrations in order and confirm they succeed, preferably through the protected `Apply database migrations` workflow with its pre-migration backup checkpoint (see `docs/runbook.md` for backup and rollback).
- [ ] Sign up with email and confirm the `user_profiles` row is created by the
      trigger (with the username from sign-up metadata, if provided).
- [ ] Confirm email delivery / confirmation flow if email confirmation is on.
- [ ] Sign in with email, sign in with Google (if enabled), and sign out.
- [ ] With two test users, verify user B can read user A's exercises but cannot
      edit or delete them, and cannot read user A's workout rows.
- [ ] Remove an exercise and clear a day, then press **Undo**; confirm both come
      back in the same order and with the same completion.
- [ ] On **Running**, log a run, delete it and press **Undo**. Start the 5K plan
      this week, tick a session, log another with distance and time, then
      switch to the 10K plan and confirm the 5K run still shows in **Runs**.
- [ ] With an account that had sub-3:30 ticks, confirm the marathon plan is
      active with its ticks after the migration.
- [ ] Open each mode from **Modes**, tick an exercise, log a run, start a plan, then
      **Exit**. Make one mode the default and confirm `/` opens in it.
- [ ] Save a Field Lab experiment and a Gauge check-in, reload while signed in
      and confirm they restore from `user_mode_state`; add Relay crew notes and
      confirm they stay local to that browser profile.
- [ ] Open Arcade with existing history and confirm past training is credited
      as XP once (reopening Arcade must not add more).
- [ ] Navigate weeks and tabs, reload the page, and confirm URL state restores
      the same view.
- [ ] Load the app online once, go offline, reload, and confirm the app shell
      opens; add and complete a planner slot, log a run and toggle a favourite,
      then reconnect and confirm the status pill shows those changes syncing and
      the rows appear in the database without duplicates.
- [ ] Offline, create a new shared-library exercise from **Scan a workout list**
      or the library form, confirm it appears as a local draft, then publish it
      explicitly when online; confirm cancelling/discarding a draft leaves the
      shared library untouched.
- [ ] Submit a feature request, confirm pagination/load older and that other
      users cannot see creator UUIDs or delete someone else's request.
- [ ] In **Settings → Delete account**, confirm the confirmation dialog, delete a
      disposable account and verify its rows are gone and the app returns to
      sign-in.
- [ ] Confirm the deployed response carries the security headers from
      `public/_headers` (CSP, HSTS, X-Frame-Options, nosniff, COOP).
- [ ] Check light/dark themes, keyboard-only navigation, focus visibility and a
      narrow mobile viewport.

---

## Known limitations

- Legacy `marathon_completed_v1` progress (week/day-keyed) is cleared on
  sign-out and is not migrated; newer `trakio_marathon_v2_{planId}` and
  `trakio_exercise_favourites_v1` values are imported into the database once on
  first load.
- Undo restores removed exercises as new rows (new ids) with the same day,
  order, sets, reps, notes and completion.
- Arcade XP is reconciled in the browser from real completions; XP for
  exercises removed before Arcade was first opened is not credited.
- Plans run Monday to Sunday, so a start date moves back to its Monday and a
  race date is matched to the Sunday of its week (the app says so when it
  moves a date). Starts can be up to 26 weeks back (to pick up a plan already
  under way; earlier sessions start unticked) and up to a year ahead, and a
  plan that would already be over is refused.
- Restarting a plan from a new Monday starts fresh progress; the old progress
  is kept but not shown. Choosing the same Monday again (for example race day
  4 Apr 2027 for the sub-3:30 plan) picks the old progress back up.
- New accounts (and accounts with no sub-3:30 history) start with no plan.
- Stats use logged distance and time only: a plan session ticked without
  details counts as a run but adds no distance. Best pace ignores runs under
  1 km.
- `/marathon` links redirect to `/running`.
- Only exercises you created can be edited or deleted; deleting hides one from
  the library (with Undo) and plans that use it keep it. Exercises with no
  recorded owner, created by someone else, or seeded as starters are read-only,
  but you can **Hide** them from your own library (with Undo; bring them back
  from the library's hidden list). Hidden exercises are also left out of the
  day and week builders and the Add exercise picker; plans that already use
  them keep them.
- The starter exercise catalogue is not seeded yet (owner/legal provenance
  sign-off is pending); accounts start with the existing shared library and can
  add their own exercises. Built-in strength templates match names/aliases in
  that library and show unmatched rows instead of creating exercises.
- Body measurements cover the fixed common set above (no custom metrics in
  v1); values are informational, not medical advice.
- Strength templates are built-in only in v1 (no `workout_templates` table for
  saved custom routines). Applying a template only adds slots to one chosen
  week/day; it never removes or rewrites existing plan rows.
- Rest timer alerts are foreground only (audio + vibration where supported);
  background notifications are deferred. Logger sets are stored as entered;
  supersets, wave loading and side-specific reps are deferred.
- Data export/restore uses JSON backup schema version 1; it includes gym
  places, strength workout history and body measurements as optional sections.
  Above the 8 MB cap it omits saved mode data first, then gym places, then
  strength history, then body measurements, and fails safely with an
  explanation if still too large. Restore validates the whole file before
  writing and never deletes unless the user explicitly chooses Replace and
  confirms. Runs are exported separately as GPX/TCX. Optional Phase 3F
  plan/template JSON share and the Phase 3G local MCP module were not pursued
  in this phase; per-exercise notes are supported but there is no standalone
  notes list.
- Offline support covers cached reads, queued writes and local library drafts
  while the app is open; there is no background sync when the app is closed.
  Shared library edits (including deleting or restoring a shared exercise) and
  publishing a draft require a connection. Drafts live only on the device until
  explicitly published, and failed sync attempts can be retried from the
  status pill.

---

## Release

See `docs/release-checklist.md` and `docs/store-and-privacy.md`.

## Further reading

- [ARCHITECTURE.md](./ARCHITECTURE.md) — routing, feature modules, database
  contract, security policies, design system and local persistence keys.
- [docs/decoupling.md](./docs/decoupling.md) — backend seam invariants, auth
  gateway, authorization checklist and export/restore runbook.
- [docs/runbook.md](./docs/runbook.md) — backup/restore, incident response,
  observability/alerting, account deletion and RPO/RTO.
- [docs/observability.md](./docs/observability.md) — client error telemetry
  contract and Supabase/CI operational signals.
- [docs/native.md](./docs/native.md) — Capacitor Android/iOS Phase 1 setup,
  native runtime behaviour, build requirements, verification evidence and
  device checklist.
- [PLAN.md](./PLAN.md) — run recording roadmap: GPS recording on Android and
  web, location accuracy contract, Health Connect sync, file export/import,
  run snapshots, and milestones M0–M13 with a progress tracker.
- [spikes/README.md](./spikes/README.md) — throwaway M0 spike kit (Android GPS
  test app, web GPS and map-capture pages, trace analyzer) and test protocols.
- [PERFORMANCE.md](./PERFORMANCE.md) — profiling method, the startup layout
  bottleneck that was found, before/after benchmarks, and why the 10× target
  was not reachable for this workload.
