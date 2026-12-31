# Trakio — Architecture

> A mobile-first training companion with two features: a flexible weekly
> **Workout Planner** (with a shared exercise library)
> and **Running** (free run logging plus five prebuilt plans). Built as a static React SPA
> that talks directly to Supabase.

---

## 1. Scope

| Feature | Routes | Persistence |
|---|---|---|
| **Workout Planner** — week plan, per-exercise and per-day completion, six-month activity heatmap, shared exercise library | `/`, `/workout` | Supabase tables `workout_plans`, `workout_day_completions`, `exercise_library` |
| **Running** — log any run, or start a prebuilt plan (base, 5K, 10K, half, sub-3:30 marathon) with week view and all-weeks overview | `/running` (`/marathon` redirects) | Supabase tables `running_enrollments`, `free_runs`, `marathon_completions`, `marathon_run_logs` |

Authentication is required for all routes. The legacy 14K plan, gym splits,
dashboard, recovery and nutrition pages, and the meal planner have been
removed.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| UI | React 19 (function components + hooks), React Router 7 |
| Language | TypeScript 5.9 (strict project references) |
| Build | Vite 8 + `@vitejs/plugin-react` + React Compiler (Babel preset) |
| Styling | Plain CSS custom properties + inline style objects (no CSS framework) |
| Backend | Supabase: Postgres, Auth (email/password + optional Google OAuth with PKCE); no file storage |
| Testing | Vitest (`src/**/*.test.ts`) |
| Linting | ESLint 9 flat config, `typescript-eslint`, React Hooks/Refresh plugins |
| Hosting | Static build (`dist/`) with `public/_redirects` SPA fallback |

---

## 3. Repository map

```text
trakio/
├── index.html                 # fonts, viewport/safe-area meta, theme-color
├── vite.config.ts             # React + self-hosted OCR assets + generated sw.js
├── vitest.config.ts           # Vitest (node environment)
├── public/_redirects          # SPA fallback → /index.html
├── PLAN.md                    # run recording roadmap + milestones (M0–M13)
├── spikes/                    # throwaway M0 spike kit (not built, linted or shipped)
├── docs/
│   ├── SSR_PLAN.md            # server-rendering plan
│   ├── decoupling.md          # backend boundary invariants + export/restore runbook
│   ├── runbook.md             # backup/restore, incident, observability, RPO/RTO
│   └── observability.md       # privacy-scrubbed telemetry + alerts
├── scripts/db/
│   └── export-restore-dry-run.mjs  # PGlite export/restore verification
├── supabase/
│   └── migrations/            # schema/RLS/triggers/RPC, 34 migrations in order
├── src/
│   ├── main.tsx               # StrictMode > BrowserRouter > App
│   ├── App.tsx                # auth gate, shell, routes, feature registry
│   ├── index.css              # design tokens (dark + light), base + detail styles
│   ├── types/
│   │   ├── index.ts           # domain types, UI constants, exercise metadata
│   │   ├── supabase.ts        # generated Database types (`npm run db:types`)
│   │   └── rows.ts            # row aliases derived from generated types
│   ├── data/
│   │   ├── marathonPlan.ts    # sub-3:30 definitions, session metadata
│   │   └── runningPlans.ts    # prebuilt plan catalogue, dating, progress keys
│   ├── lib/                   # data access + pure helpers (no React imports)
│   │   ├── supabase.ts        # compatibility re-export of backend/supabase/client
│   │   ├── backend/
│   │   │   ├── auth.ts        # backend-neutral AuthGateway contract
│   │   │   └── supabase/
│   │   │       ├── client.ts  # only @supabase/supabase-js importer (PKCE, fetch timeout)
│   │   │       └── auth.ts    # Supabase AuthGateway implementation
│   │   ├── http.ts            # fetchWithTimeout
│   │   ├── retry.ts           # backoff + jitter, retry classification
│   │   ├── db.ts              # runDb: retry + safe error mapping
│   │   ├── errors.ts          # safe user-facing errors, AppError
│   │   ├── authErrors.ts      # auth/OAuth error sanitization
│   │   ├── auth.ts            # app-facing auth API + access token helper
│   │   ├── accountCleanup.ts  # sign-out/account-switch cache + offline cleanup
│   │   ├── localStore.ts      # typed localStorage helpers + sign-out cleanup
│   │   ├── dates.ts           # local-time ISO date/week helpers
│   │   ├── mappers.ts         # DB row → domain mappers + URL validation
│   │   ├── favourites.ts      # server favourites + legacy localStorage import
│   │   ├── marathonProgress.ts# server per-plan, date-keyed progress + legacy import
│   │   ├── exerciseLibrary.ts # exercise_library CRUD + offline drafts
│   │   ├── workoutBuilder.ts  # focus-based day/week exercise selection
│   │   ├── workoutPlan.ts     # workout slots and day completions (re-exports activity/last-performed)
│   │   ├── workoutPlanCache.ts # offline read-cache helpers for planner weeks
│   │   ├── workoutSlotMutations.ts # update/remove slot with offline queueing
│   │   ├── workoutActivity.ts # heatmap activity range + cache
│   │   ├── workoutLastPerformed.ts # last-performed cache + listener
│   │   ├── telemetry.ts       # opt-in privacy-scrubbed client error reporting
│   │   ├── deleteAccount.ts   # delete_my_account RPC + local cleanup
│   │   ├── running/           # GPS track engine (pure): accuracy rules, splits, auto-pause, stream codec
│   │   └── offline/           # IndexedDB cache/queue/drafts, replay, sync, SW source
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   ├── useTheme.ts
│   │   ├── useToday.ts
│   │   ├── useExerciseLibrary.ts
│   │   ├── useLastPerformed.ts
│   │   ├── useWorkoutPlan.ts
│   │   ├── useActivity.ts
│   │   ├── useOfflineStatus.ts
│   │   └── useStore.ts        # tiny external store + hook
│   ├── components/            # shared shell components
│   │   ├── AuthGate.tsx
│   │   ├── Card.tsx
│   │   ├── ErrorBoundary.tsx
│   │   ├── ThemeToggle.tsx
│   │   ├── UserMenu.tsx
│   │   ├── OfflineStatusBar.tsx
│   │   └── WeekPicker.tsx
│   ├── features/
│   │   ├── workout/
│   │   │   ├── WorkoutPlanner.tsx  # tabs, URL state, detail/edit orchestration
│   │   │   ├── WeekPlanTab.tsx     # week nav, progress chart, day list
│   │   │   ├── DayWorkout.tsx      # one day: add/copy/clear/complete
│   │   │   ├── AreaHeader.tsx
│   │   │   └── groupByArea.ts
│   │   ├── library/
│   │   │   ├── LibraryPanel.tsx    # search, filter, grouped list, CRUD
│   │   │   ├── ExerciseDetail.tsx  # detail, favourite, plan, owner actions
│   │   │   ├── ExerciseForm.tsx
│   │   │   └── BodyDiagram.tsx
│   │   ├── overview/
│   │   │   └── WorkoutCalendar.tsx # heatmap, stats, recent sessions
│   │   └── running/
│   │       ├── RunningPage.tsx     # tabs, URL state, plan picker, runs list
│   │       ├── runningStore.ts     # enrolment, plan progress, logs, free runs
│   │       ├── history.ts          # merged run history (pure)
│   │       ├── stats.ts            # weekly buckets, totals, bests (pure)
│   │       ├── RunStats.tsx        # stat tiles + distance and pace charts
│   │       ├── runStats.css        # --rs-* themed chart styles
│   │       ├── RunForm.tsx         # log / edit a run (<dialog>)
│   │       ├── WeekNav.tsx
│   │       ├── DayCard.tsx
│   │       ├── PlanOverview.tsx
│   │       └── phaseColors.ts
│   └── pages/
│       ├── WorkoutPlanner.tsx # re-export from features/workout
│       └── Running.tsx        # re-export from features/running
└── dist/                      # local production build (gitignored)
```

Dependency direction is one-way:

```text
pages → features → components / hooks → lib app-facing modules
                                              ↓
                                      backend adapters → Supabase
features → data
```

`lib/` never imports React. `pages/` are thin route entry points that re-export
the feature components, so route-level code splitting can lazy-load each
feature without coupling pages to implementation details. ESLint enforces the
backend boundary: UI layers (`features`, `hooks`, `components`, `modes`,
`pages`, `App`, `main`) cannot import the Supabase client, backend adapters or
generated database types, and `@supabase/supabase-js` is imported only inside
`src/lib/backend/supabase/`. See `docs/decoupling.md` for the invariants and
future migration path.

---

## 4. Shell and routing

`App` calls `useAuth()`. While loading it shows a splash; signed-out users get
`AuthGate`; signed-in users get the shell. The shell is remounted with
`key={user.id}` so switching accounts cannot reuse the previous user's state.

### Feature registry

`FEATURES` in `App.tsx` is the single source for navigation, route targets and
the contextual header title:

```ts
{ id: 'workout',  label: 'Workout',  path: '/workout',  title: 'Workout Planner' }
{ id: 'running',  label: 'Running',  path: '/running',  title: 'Running' }
```

Adding a feature means adding one registry entry and one route; the header and
bottom navigation update from the registry.

### Routes and URL state

| Route | Component | URL state |
|---|---|---|
| `/` | `WorkoutPlanner` | same query params as `/workout` |
| `/workout/*` | `WorkoutPlanner` | `?tab=overview\|plan\|library`, `?week=YYYY-MM-DD`, `?exercise=<id>` |
| `/running/*` | `RunningPage` | `?tab=week\|overview\|runs\|plans`, `?week=<1…N>` |
| `/marathon/*` | redirect | to `/running` |
| `/record` | `RecordPage` (lazy) | none; records a run: in the Android app through the native location foreground service (screen may lock, `docs/native.md`), in a browser with the screen on. The recorder itself lives in `features/running/record/recorderStore.ts`, so leaving the page keeps recording; `RecordingPill` leads back |
| `/runs/:activityId` | `RunDetailPage` (lazy) | none; a focused page outside the standard shell and the mode routes, so a recorded run opened from any mode stays on it. Back returns to the previous page, or to `/running?tab=runs` when opened directly |
| `/tools` | `ToolsPage` (lazy) | none; pure offline calculators (1RM, plates, warm-up, RPE, BMI, DOTS/Wilks) using display units from `useUnits` |
| `/settings/data` | `DataSettingsPage` (lazy) | none; on-device versioned JSON data export |
| `/body` | `BodyPage` (lazy) | none; full common body measurements with sides, blood pressure/pulse, history, SVG trend and offline queue |
| `/strength/*` | `StrengthApp` (lazy) | subroutes `index` hub, `start` (?day=&weekday= or ?template= or ?resume=1), `session/:id`, `edit/:id`, `templates`, `progress` |
| `*` | `WorkoutPlanner` | catch-all |

Workout URL rules:

- `tab` defaults to `plan`; unknown values fall back to `plan`.
- `week` is validated as a real ISO date and normalised to that date's Monday.
  Invalid or missing values use the current local week.
- `exercise` is accepted only when it is a positive integer and resolves to a
  loaded library item. Stale ids are removed from the URL once the library has
  loaded.
- Tab changes clear `exercise` so a detail view cannot linger over a different
  tab.

Running URL rules:

- `tab` defaults to `week` with a plan and `runs` without one; tabs that do
  not apply fall back to the default.
- `week` must be an integer within `1…plan.weeks.length`; otherwise the current
  week is used. Selecting the current week removes the parameter.

Both pages use `useSearchParams` with `replace` where appropriate, so browser
back/forward restores tabs and weeks and a reload lands on the same view.

### Shell semantics and accessibility

- Skip link to `#main-content`.
- Header contains the page `<h1>` and the theme/user controls.
- `<main id="main-content" tabIndex={-1}>` is the skip-link target.
- Bottom `<nav aria-label="Primary">` buttons use `aria-current="page"` for the
  active feature.
- Route content is wrapped in `ErrorBoundary` and `Suspense`; lazy route chunks
  show a polite loading status.
- Page content is constrained to `680px` for normal views and `1120px` for the
  exercise detail layout; the shell itself is capped at `1120px`.

---

## 5. Feature modules

### 5.1 Authentication

`lib/auth.ts` exposes:

- `signUpWithEmail(email, password, displayName?, username?)`
- `signInWithEmail(email, password)`
- `signInWithGoogle()`
- `signOut()`
- `getCurrentUser()` (network `auth.getUser`)
- `getSessionUser()` / `subscribeAuthUser()` for `useAuth`
- `getAuthUserId()` — cached local-session id used by data queries
- `getAccessToken()` / `getAuthHeader()` — current bearer token/header for future
  backend calls (null/empty when signed out)

Auth is behind a gateway seam: `lib/backend/auth.ts` defines the neutral
`AuthGateway` contract and `lib/backend/supabase/auth.ts` implements it by
wrapping `supabase.auth` and its localStorage session key. `lib/auth.ts` keeps
the existing app-facing API and maps gateway users to `AuthUser`, so UI and
data modules never depend on Supabase Auth types or raw SDK methods. A future
auth provider only needs to implement `AuthGateway` and replace the adapter
import.

Sign-in is **email-only**. Username-to-email lookup was removed because it
required an unauthenticated read of `user_profiles`, which exposed PII and
created an account-enumeration oracle. Usernames are optional sign-up metadata
(`^[a-z0-9_]{3,30}$`, normalised to lower case) and are stored in
`user_profiles`.

The profile row is created server-side by the `on_auth_user_created` trigger
(`handle_new_user`, `security definer`). The client never performs an
unauthenticated profile insert, and uniqueness is enforced by a unique index on
`lower(username)`, so there is no check-then-insert race.

Google OAuth uses Supabase's PKCE flow, binds the callback to a verifier in the
same browser, and redirects to `window.location.origin`. No offline access or
consent prompt is requested, so no Google refresh token is stored. Callback
errors (`?error=…`) are mapped to safe messages by `authErrors.ts` and stripped
from the address bar by `takeAuthCallbackError()`.

`signOut()` clears the Supabase session and always wipes device-local user data
and in-memory caches in a `finally` block, even if the network sign-out fails.
`accountCleanup.ts` also removes the signed-out user's IndexedDB read cache,
queued mutations, temp-ID mappings and drafts; account switches in `App.tsx`
run the same cleanup for the previous user.
Raw Supabase/Postgres error messages are never shown; `authErrors.ts` maps them
to generic, context-specific messages.

### 5.2 Workout Planner

`features/workout/WorkoutPlanner.tsx` is the orchestrator. It owns URL state,
tab keyboard navigation, the exercise detail/edit flow and the shared data
hooks:

- `useWorkoutPlan(weekStart)` — slots, day completions, mutations, optimistic
  updates and silent resync after failures.
- `useExerciseLibrary()` — library list plus add/update/remove and explicit
  offline draft publishing/discarding.
- `useLastPerformed(selectedExerciseId)` — latest completion date from a
  prefetched cache.
- `useToday()` — local ISO date that refreshes at midnight and on tab focus.

Tabs:

1. **Overview** — `features/overview/WorkoutCalendar.tsx` renders a GitHub-style
   six-month heatmap. Period navigation changes the visible window; cells show
   no workout / planned / partial / done states and expose a labelled tooltip on
   hover, focus or tap. The tab also shows active days, completed exercises,
   current and best streak, and recent sessions.
2. **Week Plan** — `WeekPlanTab` renders previous/next week buttons, a
   `WeekPicker` dialog, a capsule-chart week-progress card and seven
   collapsible `DayWorkout` cards. Days expand by default only for today.
   `DayWorkout` supports adding from the library, per-exercise completion,
   whole-day completion/uncompletion, copying selected exercises to another day
   or today, clearing a day, and opening the exercise detail view. Each expanded
   day has a **Build my day** action and the week has **Build my week**: choose
   how many exercises to add, then pick a focus (full body, upper/lower body,
   biceps, triceps, chest, back, shoulders, core, cardio) and
   `lib/workoutBuilder.ts` selects matching, balanced
   exercises (skipping ones already on the day; the week builder prefers
   least-used exercises so days differ) and inserts them in one request.
   **Scan list** in `DayWorkout` and the modes’ `BuildDayContent` opens the
   shared `components/ExerciseScanPanel.tsx`: `lib/ocr.ts` lazy-loads
   `tesseract.js` only when a photo is scanned and reads images on-device using
   self-hosted `/ocr/*` assets (worker, LSTM WASM cores, `eng.traineddata.gz`)
   served in dev and emitted on build by the `trakio-ocr-assets` plugin in
   `vite.config.ts`. `lib/exerciseScan.ts` parses one-exercise-per-line text
   (bullets, numbering, sets/reps formats) and matches names against the
   library; headings, notes and prose from noisy OCR are filtered. Unmatched
   rows start unselected, strong fuzzy matches are flagged as needing an
   explicit match-or-create decision, and creating new shared-library exercises
   requires one confirmation before all selected ids are added in one batch.
   If the batch add fails, newly created exercises are rolled back through the
   panel’s `onRollbackCreatedExercise` callback (best effort).
3. **Library** — `features/library/LibraryPanel.tsx` provides search by name or
   impact area, exercise-type filters, area-grouped results, and add/edit/delete
   actions. Edit and delete controls appear only for exercises created by the
   current user.

Exercise detail is shared between the planner and library. It includes a back
link, type/area/dose pills, a favourite toggle, title, front/back muscle
diagram, numbered instructions, a “last performed” card, and “Plan this
exercise” (adds it to today and navigates to the Week Plan).
Favourites are stored per user in `exercise_favourites` with optimistic toggles
(`lib/favourites.ts`, `useFavourites`).

Last-performed timestamps are loaded once for all exercises alongside the
initial week data from the `get_exercise_last_performed()` aggregate RPC (the
committed migrations are required; failures surface safely rather than falling
back to a full-history REST scan). The result is cached in memory and exposed
through `useSyncExternalStore`, so opening a detail view makes no extra network
request.

### 5.3 Exercise library

`lib/exerciseLibrary.ts` owns the library data layer:

- Paginated reads (`LIBRARY_PAGE_SIZE = 200`) with an in-memory cache and
  in-flight de-duplication.
- Column allowlist on writes (name, description, type, impact areas, sets,
  reps, sort order) with length/value clamps.
- Owner-scoped update/delete (`id` + `created_by = current user`) plus an
  affected-row check.

Audio cues were removed completely: there is no recording, upload, playback or
database column/storage bucket for them. Migration 15 drops
`exercise_library.audio_url`, deletes any legacy `exercise-audio` objects and
removes the bucket and its policies. Avatars are restricted to known HTTPS
identity-provider hosts by `safeAvatarUrl()`.


### Workout builder: shuffle and fresh-first

`lib/workoutBuilder.ts` `buildWorkout(exercises, focus, options)` stays pure.
Two options were added; without them the result is unchanged (stable library
order), so existing callers and tests behave as before.

- `seed` — a mulberry32 seed (`seededRandom`). Ties that used to fall back to
  library order are broken by a seeded Fisher-Yates rank, and the order muscle
  groups (or full-body regions) are interleaved in is shuffled, with untagged
  exercises kept last. The same seed always gives the same picks, so a preview
  and the slots it creates match. `newBuildSeed()` is called from event
  handlers only (opening the builder, choosing a focus, pressing Shuffle,
  building a week), never during render.
- `recentlyDone` — exercise id → date last done, from
  `recentExercises(lastPerformed, today)` over the prefetched last-performed
  map (`hooks/useRecentlyDone.ts`, `RECENT_EXERCISE_DAYS` = 7). Inside each
  selection tier, fresh exercises come first and recent ones follow, oldest
  first. Tiers still win: for a muscle focus, a recent exercise whose primary
  area is that muscle comes before a fresh secondary match, and week building's
  least-used preference still applies first.

The standard day builder now previews its picks (with "done Nd ago" labels),
offers **Shuffle**, **Change focus** and **Add N**, and passes the previewed
ids to `onBuildDay(exerciseIds)`. Build week uses a new seed and recency on
each press (no preview). The modes' Build dialog has the same Shuffle and
labels.


### Build my week (day-by-day split)

`lib/weekSplit.ts` (pure, unit-tested in `weekSplit.test.ts`):

- **Split.** `WeekSplit` = per weekday `{ enabled, focuses (1–2), count }`.
  `SPLIT_PRESETS`: five-day split (Mon chest + upper body, Tue legs, Wed biceps
  + pull, Thu shoulders + push, Fri full body + core), Push / Pull / Legs,
  Upper / Lower, Full body ×3. Days a preset leaves out are off but keep a
  focus (Saturday cardio, Sunday core) so switching them on is one tap.
  `matchingPreset` names the preset in use or shows "Custom".
  `serializeSplit` / `parseSplit` store it in localStorage
  (`trakio_week_split_v1`); bad data falls back to the default.
- **Picks.** `buildDayPicks` splits the count between the focuses (5 → 3 + 2),
  tops up from the other focus if one runs out, never repeats within a day and
  skips exercises already planned. `buildWeekPicks` runs Monday to Sunday,
  passing the other days' picks (and planned slots) as `usage`, so the week
  avoids repeats while the library allows. `rebuildDay` reshuffles one day
  against the others' current picks without changing them; `swapPick` replaces
  one exercise (same focus first, then the day's other focus; something unused
  this week first) and walks through new options on repeated swaps;
  `swapDays` swaps two days' plans and picks. `picksToAdd` drops anything
  already on the day.
- **Muscle overlap.** `groupLoad` scores muscle groups (Chest, Back,
  Shoulders, Biceps, Triceps, Legs, Core; primary mover 1, others 0.5, via
  `lib/muscles.ts`). A group is "worked" from 1.5. `overlapWarnings` flags
  back-to-back days that both work a group, counting planned slots, when at
  least one of the two days gets new picks.
- **Running-aware.** `runConflicts` reads the active running plan for the week
  plus the next Monday. A day whose legs load is 1.5+ clashes with a long run,
  tempo, intervals or race on the same day or the next day, and gets the
  nearest day to swap with that clears the clash without creating one.

The split is saved with the account in `user_profiles.week_split`
(`{ v: 1, days }`, checked to be a small v1 object) by `lib/weekSplitSync.ts`,
and mirrored in localStorage tagged with the user id. `features/workout/
splitStore.ts` starts from the device copy, then takes the account copy once
per signed-in user (`reconcileSplit`): the account wins; if it has none, this
user's (or a pre-sync, untagged) device copy is uploaded; another user's copy
is never used. Changes apply at once and are saved 0.7 s after the last one; a
version counter stops a slow account read overwriting them. The builder shows
"saved to your account", "saving…" or "saved on this device for now".

**Named splits.** `saved_week_splits` holds up to 12 named templates per user.
The split in use stays in `week_split`; loading a saved one copies it there
(`useWeekBuilder().loadSplit`) and rebuilds the preview. `lib/savedSplits.ts`
has the pure rules (`sameSplit`, `matchingSaved`, `validateSplitName`,
`suggestSplitName`, `rowsToSaved`, unit-tested) and the Supabase calls; the
database's duplicate-name (23505) and limit (23514) refusals are turned into
clear messages inside `runDb`. `features/workout/savedSplitsStore.ts` loads them
once per user and updates optimistically with rollback. `SavedSplitsBar.tsx`
shows them as chips (pressed when the current split matches one exactly), with
Save this split / Save as new, Update "name" (only when the loaded split has
been changed), Rename and Delete with Undo (re-inserted with the same id).

`features/workout/useWeekBuilder.ts` holds the state: the split (from the
store), fixed initial seeds (so the first preview fills in as the library and
slots load), then edited picks after the first change. `WeekBuilder.tsx` is one
panel for the standard planner (lazy-loaded when "Build my week" opens) and the
modes' `BuildWeekDialog` (a "Build week" button on each mode's week page).
`weekBuilder.css` uses `--wb-*` variables mapped to the mode palette inside a
mode. The modes save with `useWeekPlan().addWeek(entries)` (one `addSlots`
call). Push and Pull were added to `BUILD_FOCUSES` (chest/shoulders/triceps and
back/biceps), so they also appear in Build my day.

### Tools, data export and body measurements (Phase 1)

- **Calculators (`/tools`, lazy)**: `lib/calculators.ts` contains pure functions
  for Epley estimated 1RM, plate loading, warm-up ramp, RPE load, BMI and
  DOTS/Wilks with explicit validation errors (no NaN/Infinity). `useUnits`
  drives kg/lb and cm/in display; no database calls or new dependencies.
- **Data export (`/settings/data`, lazy)**: `lib/dataExport.ts` is a pure
  allowlisted serializer (`schemaVersion: 1`) that strips tokens, user ids and
  run streams; `lib/dataExportLoader.ts` reads cached/network data, and the page
  shares the JSON through the existing native/browser download path. It includes
  optional body measurements and strength workout history sections. Above the
  documented 8 MB cap it omits saved mode state first, then gym places, then
  strength history, then body measurements, then fails safely. Restore
  validates the whole file first and offers merge or confirmed replace.
- **Body measurements (`/body`, lazy)**: `lib/bodyMetrics.ts` owns metric
  definitions (all 13 common metrics, sides, blood pressure/secondary ranges,
  canonical conversion/formatting, validation and trend helpers);
  `lib/bodyMeasurements.ts` does network-first reads with an offline cache and
  queues `body.measurement.save`/`delete` mutations (client UUIDs, idempotent
  replay in `lib/offline/replay.ts`). The page offers quick-add, history,
  filtering, sides, blood-pressure diastolic, notes, an SVG trend chart,
  edit/delete confirmation and pending-sync badges; copy states it is
  informational, not medical advice. Offline replay clears pending flags from
  the cached list.
- **Exercise metadata**: `lib/exerciseMetadata.ts` sanitizes/validates metadata,
  maps muscle keys and provides legacy fallbacks used by the library filters,
  detail/form UI, planner picker, builder and OCR scan. Library drafts preserve
  sanitized metadata and publish it on confirmation; starter rows are shown
  read-only in UI and enforced by DB policies/triggers.

### Strength logging, analytics, templates and progression (Phase 2)

- **Domain modules (`lib/`)**: `strengthModel.ts` (bounds, sanitisation and RPC
  validation), `strengthStats.ts` (Epley 1RM for working reps 1–12, PRs with
  earliest-tie, volume excluding warm-up, muscle sets with primary 1/secondary
  0.5, trends, bodyweight-relative strength), `strengthSessions.ts` (paged
  network-first reads/cache `strength:sessions` + `strength:session:<uuid>`,
  RPC saves/deletes, offline queue fallback), `strengthCache.ts`,
  `strengthFormat.ts`, `restTimer.ts` (pure clock-injected timer),
  `progression.ts` (linear/double/volume/amrap suggestions and stall/deload
  logic), `progressionRules.ts` (owner RLS CRUD + cached reads), and
  `workoutTemplates.ts` (template expansion, session creation and
  apply-to-week entries).
- **UI (`features/strength/`)**: `StrengthApp.tsx` lazy route group,
  `StrengthHome.tsx` hub/history, `StrengthSessionEditor.tsx` (draft autosave,
  offline finish, optional planner completion prompt, previous-set prefill,
  progression Apply, set rows with notes), `StrengthSessionDetail.tsx`
  (breakdown/PR badges/edit/delete), `RestTimer.tsx` + `useRestTimer.ts`
  (shared unlocked AudioContext, vibration, pause/skip/adjust, cleanup),
  `StrengthProgressPage.tsx` (aggregate stats, exercise history, rule editor),
  `StrengthTemplatesPage.tsx` (match preview, start template, apply-to-week
  with existing-week confirmation) and `data/strengthTemplates.ts` (original
  built-in templates).
- **Planner integration**: `DayWorkout.tsx` links to `/strength/start?day=…`
  (prefills planned exercises/notes, skipping unpublished drafts); finishing
  never auto-completes planner slots or changes Arcade XP. Template apply uses
  `addWorkoutSlots` (now preserving `custom_sets`, `custom_reps`, `notes`) so
  applied rows remain normal editable planner slots.
- **Offline**: `lib/offline/strengthDraftStore.ts` keeps one active draft per
  user in the `strengthDrafts` table (with optional planner-origin metadata);
  finished sessions queue `strength.session.save` / delete mutations. Replay
  handles `saved` / `stale` (refresh server copy + notice) / `deleted`
  (remove) and loads validation/strength handlers on demand from
  `offline/strengthReplay.ts` to keep them out of the initial bundle. Drafts
  are warned about and cleared on sign-out/account cleanup.

### Phase 3: imports, share cards, places and Health Connect strength

- **Imports and restore (3A):** `lib/importers/` parses Hevy and Strong CSV
  with size/row caps and deterministic `sourceKey`/`source_uid`;
  `lib/strengthImport.ts` maps names to the library (exact matches
  pre-selected, unmatched default to creating a new exercise), builds
  validated sessions with `source='import'`, and saves through
  `save_strength_session`, skipping existing `source_uid`s. The lazy
  `/strength/import` page previews sessions/sets and reports
  imported/skipped/failed rows. `lib/dataRestore.ts` validates schema version,
  shape, dates/numbers, unsafe keys, size and limits before previewing counts;
  merge is idempotent and never deletes, replace requires explicit
  confirmation. Gym places are included in export/restore.
- **Workout share image (3B):** `features/strength/share/renderSessionSnapshot.ts`
  is a standalone pure model/layout/Canvas 2D renderer (capped exercises/sets,
  bounded memory by lowering pixel ratio for tall cards, deterministic
  light/dark palettes). `SessionShareDialog.tsx` is lazy-loaded from session
  detail, previews the card, offers an opt-in notes toggle (off by default), and
  uses `lib/native/shareFile.ts` with a text fallback. Bodyweight and health
  data are never part of the model.
- **Gym places (3C):** `lib/gymPlaces.ts` validates/sanitizes place inputs,
  filters exercises by equipment (strict filtering opt-in; empty metadata
  stays visible by default), resolves plate/warm-up config, and manages the
  offline cache (`gym:places`) plus `gym.place.save`/`delete` mutation replay.
  The lazy `/places` page edits places; the selected place persists locally and
  broadcasts `trakio:gym-places-changed` / `trakio:gym-place-selected` events to
  library, builder and calculator screens.
- **Health Connect strength (3D, Android):** `lib/health/healthConnectMapping.ts`
  builds a single `strength_training` exercise-session payload per finished
  session (`trakio:<id>:strength`, version from `clientUpdatedAt`);
  `healthSync.ts` keeps a separate opt-in (`strengthExportEnabled`) and link
  queue (`healthConnect:strengthLinks`) mirroring run semantics: queue on
  finish/edit, pending/delete retry when permission is missing, resync and
  deletion by stable client record ID. `strengthSessions.ts` notifies the sync
  on saves/deletes; `HealthSettingsPage.tsx` exposes the opt-in and privacy
  copy. Kotlin `writeStrengthWorkout` writes `ExerciseSessionRecord` and
  `deleteRun` recognises the `strength` kind. Kotlin debug compilation/APK assembly passed;
  physical-device verification remains a release gate; unit tests use a fake plugin.
- **Optional items:** no standalone notes list (3E; per-session and
  per-exercise notes already exist), and 3F plan/template JSON share and 3G
  local MCP were deferred (3G requires a separate security review and user
  docs). No PDF dependency was added.

### 5.4 Running

Running covers runs logged on their own and an optional prebuilt plan.

**Plans.** `data/runningPlans.ts` is the catalogue (`RUNNING_PLANS`). Each
entry is a template with `id`, `name`, `goal`, `level`, `weeks`, `description`,
`hasRace` and `build(startDate) → MarathonWeek[]`:

| Id | Plan | Weeks | Race |
|---|---|---|---|
| `base-8` | Aerobic Base Builder | 8 | no (5K benchmark) |
| `5k-8` | First 5K, Faster | 8 | 5K |
| `10k-10` | 10K Strong | 10 | 10K |
| `half-12` | Half Marathon, Confident | 12 | 21.1 km |
| `sub-3-30` | Sub-3:30 Marathon | 26 | 42.2 km |

The sub-3:30 plan keeps its detailed definitions in `data/marathonPlan.ts`
(`buildSub330Weeks`). The others are generated from a weekly pattern, with rest
days filled in, and phases assigned by position (Base, Development, Peak, then
Taper and Race Week for race plans). `datedPlan()` turns a template plus a
Monday into the `MarathonPlanDefinition` every view renders.

**Enrolment.** `running_enrollments` records which plan a user follows and
from which Monday. The picker offers this week, next week, or "Choose a date"
(`useStartChooser` + `resolveStart` in `data/runningPlans.ts`): a start date
(moved back to its Monday) or a race / finish date (`startForEndDate` works
back so the plan's last Sunday is in that week). `validateStart` requires a
Monday between 26 weeks back and 52 weeks ahead (`startBounds`) and a plan that
is not already over; `lib/running.ts` checks it again before writing, and the
database checks the Monday. One row per user can be `active`;
starting another plan archives the current one. Each start has a
`progress_key` (`<planId>@<startDate>`), which is the `plan_id` used in
`marathon_completions` and `marathon_run_logs`, so restarting gives fresh
progress and old progress is never overwritten. The original sub-3:30 dates
keep the key `sub-3-30`, so existing ticks and logs carry over.

**Free runs.** `free_runs` stores runs logged without a plan (date, distance,
duration, notes). Each has a stable `ref` uuid, kept when a deleted run is
restored with Undo, so Arcade pays its XP once.

**State.** `features/running/runningStore.ts` is the single store for the
active enrolment, the dated plan, ticks, session logs and free runs. The
standard page and every mode read it, so a run logged in one place shows up
everywhere. Ticks are optimistic with rollback; free-run deletes are optimistic
with Undo. `features/running/history.ts` merges free runs and completed plan
sessions into one newest-first history.

**Page.** `features/running/RunningPage.tsx` (`/running`) shows:

- with a plan: header (goal, level, weeks, race countdown for race plans),
  progress, and tabs Week (`WeekNav`, `DayCard` with tick and "Log distance &
  time"), All weeks (`PlanOverview`), Runs and Plans;
- without a plan: "Log a run", "Browse plans", and tabs Runs and Plans;
- the pace reference for the sub-3:30 plan.

**Stats.** `features/running/stats.ts` (pure, unit-tested) turns the merged
history into 12 Monday-keyed weeks (runs, distance, time, pace over runs with
both measures), totals, this-vs-last week, 4-week average, week streak (a week
in progress with no run yet does not break it), longest run, best pace (runs of
1 km or more) and biggest week. `RunStats.tsx` renders tiles, weekly distance
bars (HTML/CSS) and a weekly pace line (SVG with `non-scaling-stroke` and HTML
dots, faster drawn higher), plus a "Show weekly numbers" table for screen
readers and precise values. No chart library. Colours are `--rs-*` variables
(`runStats.css`): app tokens by default, remapped to `--md-*` inside modes, so
the same component sits on the standard Runs tab and in every mode's
`RunningPanel`.

The range picker (native radio inputs styled as a segmented control) switches
the charts between `STATS_RANGES` = 4, 12 and 52 weeks. `runningStats(history,
today, range)` also returns `range` and `previousRange` totals for the summary
line; tiles stay all-time / this-week. `axisLabels()` picks labels per range
(every week, every third week, or every other month) and keeps clear of the
right-aligned "This wk". The choice is stored in localStorage
(`trakio_run_stats_range_v1`, a display preference kept on sign-out) and parsed
with `parseStatsRange`, so a bad value falls back to 12.

**Plan vs actual.** `features/running/planVsActual.ts` (pure, unit-tested):
`plannedByWeek(plan, today)` sums each plan week's session `km` (planned) and
the part scheduled on or before today (due). `comparePlan(weeks, plan, today)`
aligns that with the chart weeks (null outside the plan) and totals planned,
due and actual distance, `pctOfDue`, and finished weeks on target
(`ON_TARGET_SHARE` = 90%). Actual is every run in the week, with or without the
plan. The current week is judged against due distance, so it is not marked
behind mid-week. `RunStats` draws planned distance as a dashed outline behind
each bar and scales the axis to whichever is larger.

Planned distance and every week's `weeklyKm` (week header, all-weeks overview,
mode pages) both come from the sum of session distances (`weekKm` in
`data/marathonPlan.ts`, one decimal), so they always agree. Race week includes
the race.

URL: `?tab=week|overview|runs|plans` (unknown values fall back to the first
tab) and `?week=<1…N>`. `/marathon` and `/marathon/*` redirect to `/running`.
Unticking a session that has logged details clears it with Undo instead of
silently dropping the details.


### 5.5 Modes

`src/modes/` adds seventeen alternative presentations of the same data, each a
separate area outside the standard shell:

| Mode | Base route | Sections |
|---|---|---|
| Arcade Quest | `/arcade` | `/`, `campaign`, `codex`, `runs` |
| Paper Ledger | `/paper` | `/`, `week`, `index`, `road` |
| Body Atlas | `/atlas` | `/`, `week`, `movements`, `cardio` |
| Training Blueprint | `/blueprint` | `/`, `arrangement`, `parts`, `route` |
| Kinetic Pop | `/kinetic` | `/`, `week`, `library`, `running` |
| Camp Eight | `/camp` | `/`, `ascent`, `outfitter`, `valley` |
| The Score | `/score` | `/`, `wall`, `fence`, `getaway` |
| Matchday | `/matchday` | `/`, `fixtures`, `transfers`, `commentary` |
| T-Minus | `/tminus` | `/`, `flightplan`, `systems`, `telemetry` |
| Cadence | `/cadence` | `/`, `score`, `motifs`, `movement` |
| Allotment | `/allotment` | `/`, `plots`, `seeds`, `watercourse` |
| Loom | `/loom` | `/`, `cloth`, `threads`, `runner` |
| Microclimate | `/microclimate` | `/`, `forecast`, `guide`, `track` |
| Gauge | `/gauge` | `/`, `load`, `recovery`, `stress` |
| Field Lab | `/fieldlab` | `/`, `protocol`, `armory`, `trials` |
| Relay | `/relay` | `/`, `board`, `picks`, `longrun` |
| Long Game | `/longgame` | `/`, `timeline`, `due`, `campaign` |

- **Routing.** `App.tsx` matches `/<mode>/*` before the standard routes and
  lazy-loads `modes/<mode>/index.tsx`, which owns the nested routes. Each mode
  chunk imports its own stylesheet and `@font-face` rules, so the standard
  app's initial bundle and first paint are unaffected (see PERFORMANCE.md).
- **Registry.** `modes/registry.ts` lists the modes and maps their sections to
  the standard Today/Week Plan/Library/Running views. `modeTargetForPath()`
  drives the redirect while a default mode is saved.
- **Shell.** `useModeShell(id)` sets `html[data-mode]`, the browser theme colour
  and the document title, loads favourites once, and provides Exit (clears the
  saved mode) and Make default through `ModeContext`. `components/ModesMenu.tsx`
  keeps the header menu keyboard accessible with roving `tabIndex`, ArrowUp/Down
  wrapping, Home/End, Escape/Tab close with focus return and printable
  type-ahead (pure helpers in `components/modesMenuKeys.ts`).
- **Mode-native account data.** `lib/modeState.ts` reads, upserts and deletes
  one `user_mode_state` row per `(user_id, mode_id)` (JSON object payload ≤
  64 KB). Field Lab (`modes/fieldlab/storage.ts`) and Gauge
  (`modes/gauge/useGaugeReading.ts`) use it with an account-scoped localStorage
  cache and pending marker, so local edits render instantly, sync when online
  and retry later; `deleteModeState` removes only one mode's row.
- **Relay is local-only by design.** `modes/relay/` is a personal on-device
  baton board for people you train with in real life. Its roster, completed-day
  toggles, baton passes, cheers and shareable copy live under
  `trakio:relay:v1:{userId}` in localStorage; teammates do not have accounts and
  nothing is synced or sent automatically. It imports no Supabase or
  `modeState` code.
- **Isolation.** Each mode folder owns its shell, pages, CSS and storage helpers
  and imports no other mode folder. Central wiring is limited to `App.tsx`
  (lazy imports/routes), `modes/registry.ts`, `modes/ModeContext.ts`,
  `lib/modeIds.ts` and `lib/localStore.ts` (sign-out cleanup prefixes). Removing
  a mode folder plus those central entries leaves other modes intact.
- **Data.** `modes/data.ts` adapts the existing hooks into view models:
  `useWeekPlan` (wraps `useWorkoutPlan`, adds Undo toasts), `useLibraryBrowser`
  (client-side search/filter over the cached library), `useModeActivity`
  (strength activity plus plan sessions and free runs) and `useRunPlan` (the
  optional plan, progress, run logs, free runs and the plan catalogue from
  `features/running/runningStore.ts`). `RunningPanel` in `modes/ui.tsx` adds
  "Log a run", the run history and the prebuilt plans to each mode's running
  page. No mode talks to
  Supabase directly.
- **Dialogs.** `modes/ui.tsx` renders dialogs with the native `<dialog>`
  element (`showModal()`), so focus is trapped, Escape closes them and they
  stay inside the mode root for scoped styling. `modes/modes.css` styles them
  from `--md-*` variables that each mode sets.
- **Default mode.** `lib/profileMode.ts` stores `user_profiles.preferred_mode`
  and mirrors it in localStorage (`trakio_mode_v1`, cleared on sign-out) so the
  redirect happens on first render.

### 5.6 Arcade XP ledger

`lib/arcade.ts` (pure) defines the rewards, levels, streaks and badges.
`lib/arcadeLedger.ts` loads every completed slot, plan session and free run, computes
the rewards that should exist (`computeAwards`), inserts the missing ones with
`ON CONFLICT DO NOTHING`, then reads the ledger back for `summarise()`. The
ledger is rebuilt on every Arcade open and after each change, so existing
history is credited the first time and nothing is paid twice.

### 5.7 Undo

`useWorkoutPlan` exposes `restoreSlots(removed, dayWasDone)`, backed by
`restoreWorkoutSlots()`, which re-inserts removed slots with their weekday,
sort order, sets, reps, notes and completion. The standard planner and every
mode show a toast with **Undo** after removing an exercise or clearing a day;
`components/Toast.tsx` provides the toasts.

## 6. Supabase data contract and security

### Migrations

Apply in filename order:

1. `20261220000000_baseline_schema_and_rls.sql` — tables, RLS and signup
   trigger (historical baseline also created the legacy `exercise-audio`
   bucket/policies, removed by migration 15). Written to be safe on both fresh
   and existing deployments (`create table if not exists`, `add column if not
   exists`, policies dropped and re-created).
2. `20261222000000_add_workout_slot_completed_at.sql` — adds
   `workout_plans.completed_at` and backfills it from day completions, then
   from `created_at`.
3. `20261222000001_add_performance_indexes.sql` — indexes for week plans,
   heatmap and last-performed queries, plus the
   `get_exercise_last_performed()` RPC.
4. `20261223000000_typed_columns_and_completion_sync.sql` — typed ownership
   (`uuid` FKs to `auth.users`), `date` weeks and the `weekday` enum; RLS with
   `= auth.uid()`; a trigger keeping `completed` and `completed_at` in sync;
   NOT VALID check constraints.
5. `20261223000001_exercise_archive_progress_tables.sql` — `archived_at` plus
   the archive-on-delete trigger, `marathon_completions`,
   `exercise_favourites`, and dropping the legacy tables.
6. `20261223000002_contract_drop_completed_boolean.sql` — the contract phase:
   drops the `completed` boolean and its sync trigger, and recreates the
   partial indexes against `completed_at`.
7. `20261224000000_modes_run_logs_arcade_xp.sql` — additive: `preferred_mode`,
   `marathon_run_logs` and the append-only `arcade_xp_events`.
8. `20261224000001_running_enrollments_free_runs.sql` — additive:
   `running_enrollments` (with a sub-3:30 backfill) and `free_runs`.
9. `20261224000002_user_week_split.sql` — additive: `user_profiles.week_split`.
10. `20261224000003_saved_week_splits.sql` — additive: `saved_week_splits`.
11. `20261224000004_hidden_exercises.sql` — additive: `hidden_exercises`.
12. `20261225000000_expand_preferred_mode.sql` — forward-only fix replacing the
    `preferred_mode` check so all 17 registered mode IDs are accepted.
13. `20261225000001_user_mode_state.sql` — additive: `user_mode_state`, keyed
    by `(user_id, mode_id)` with owner-only RLS, a mode-id check and an object
    payload ≤ 64 KB.
14. `20261226000000_offline_idempotency.sql` — additive: nullable
    `client_mutation_id` columns plus unique indexes on
    `workout_plans(user_id, client_mutation_id)` and
    `exercise_library(created_by, client_mutation_id)` for idempotent replay.
15. `20261226000001_remove_exercise_audio.sql` — contract cleanup: drops
    `exercise_library.audio_url`, deletes legacy `exercise-audio` storage
    objects, removes the bucket and drops its four storage policies.

16. `20261227000000_run_activities.sql` — additive: rich run activities
    (`run_activities`, `run_activity_splits`, `run_activity_streams`,
    `run_activity_tombstones`) with owner-only RLS; the
    `save_run_activity`, `update_run_activity_details` and
    `delete_run_activity` RPCs; a trigger that keeps measured values
    immutable; and `free_runs` triggers so the existing run form can only
    edit a mirrored run's notes and deleting it deletes the activity. See
    "Rich run activities" below.
17. `20261228000000_run_activity_import_dedupe.sql` — replaces
    `save_run_activity` to return `duplicate` for a second import of the same
    source/file under a different id.
18. `20261229000000_activity_type.sql` — additive: `activity_type`
    (`run`/`walk`) on rich activities and mirrored free runs.
19. `20261230000000_feature_requests.sql` — additive: `feature_requests` table
    with authenticated insert/read and cascade on account deletion.
20. `20261231000000_validate_legacy_constraints.sql` — cleans legacy offender
    rows and validates the constraints added NOT VALID in migration 4.
21. `20261231000001_exercise_library_limits.sql` — server-side length and
    cardinality limits plus a per-user insert rate limit on the shared library.
22. `20261231000002_feature_requests_hardening.sql` — hides creator UUIDs
    (column grants + `list_feature_requests` cursor RPC with a 50-row cap),
    adds 5/hour + 20/day submit limits, owner delete and a service-role
    moderation RPC.
23. `20261231000003_mode_state_versions.sql` — adds `revision` to
    `user_mode_state`; direct writes are revoked and writes go through
    `save_user_mode_state`/`delete_user_mode_state` RPCs with optimistic
    conflict detection.
24. `20261231000004_run_activity_timestamps.sql` — rejects client edit
    timestamps more than 5 minutes ahead and reports older edits as `stale`.
25. `20261231000005_account_deletion.sql` — security-definer
    `delete_my_account()` RPC that deletes only the caller's `auth.users` row;
    existing cascades/set-nulls remove all owned data.
26. `20261231000006_exercise_metadata.sql` — additive: optional metadata
    columns on `exercise_library` (`slug`, `primary_muscles`,
    `secondary_muscles`, `equipment`, `difficulty`, `instructions`, `aliases`)
    plus `is_starter`; shape/size constraints, partial unique slug index,
    starter read-only policies/trigger (`protect_starter_exercise`) and the
    archive trigger extended to future `strength_session_exercises`.
27. `20261231000007_body_measurements.sql` — additive: owner-only
    `body_measurements` table with canonical unit/range/date/note constraints,
    `(user_id, metric, measured_on desc)` and client-UUID idempotency indexes,
    and owner CRUD RLS; account deletion cascades rows.
28. `20261231000008_strength_sessions.sql` — additive: `strength_sessions`,
    `strength_session_exercises`, `strength_sets`, `strength_session_tombstones`;
    owner-only select RLS, direct writes revoked, atomic
    `save_strength_session(p_session jsonb)` (limits, stale detection,
    tombstone refusal, replace children) and `delete_strength_session(uuid)`
    (tombstone + cascade); archive trigger already covers exercise references.
29. `20261231000009_strength_progression_rules.sql` — additive: owner-only
    `strength_progression_rules` (one per user/exercise, kind check, allowlisted
    config object ≤ 2000 bytes) with owner RLS CRUD.
30. `20261231000010_body_measurements_expanded.sql` — widens metric/unit/range
    constraints for the full common measurement set, side values and blood
    pressure/pulse; existing rows remain valid and account deletion cascades
    unchanged.
31. `20261231000011_gym_places.sql` — additive: owner-only `gym_places`
    (name, allowlisted equipment array, validated plates JSONB, optional bar
    weight, dumbbells) with owner RLS CRUD, 20-place per-user insert limit,
    update timestamp trigger and account-deletion cascade.
32. `20261231000012_rpc_hardening.sql` — validation, per-user/session advisory
    locks and row locks, deterministic stale/idempotent replay, duplicate/
    conflict outcomes and safe error mapping for strength/run RPCs.
33. `20261231000013_restore_rpcs.sql` — owner-scoped transactional
    `clear_user_restore_data()` cleanup and tombstone-bypassing
    `restore_strength_session(jsonb)` restore RPC.
34. `20261231000014_username_availability.sql` — preflight
    `is_username_available(text)` RPC; the case-insensitive unique index
    remains the race-safe guard.

Migrations 4–5 are the expand phase of the typed-schema change (backward
compatible with the pre-cut-over client); migration 6 is the contract phase
that lands with the cut-over client, which reads and writes `completed_at`
only. The generated row types live in `src/types/supabase.ts` (regenerate with
`npm run db:types`) and the data layer imports aliases from
`src/types/rows.ts`.

The migrations are not applied automatically by the client; see the README
rollout checklist. `npm run test:db` applies every migration to embedded
Postgres (PGlite) and asserts schema, triggers and RLS.

### Rich run activities — per-user (milestone M2, PLAN.md §3.2)

A GPS-recorded or imported run is one `run_activities` row (client-generated
UUID `id`) with its 1 km `run_activity_splits` and one compressed
`run_activity_streams` row (route and sensor samples, format in
`src/lib/running/streamCodec.ts`). Each is mirrored into `free_runs` with
`ref = run_activities.id`, so history, stats, streaks and Arcade XP need no
changes. Clients write only through the RPCs, which run as the caller (RLS
applies):

| RPC | Behaviour |
|---|---|
| `save_run_activity(p_activity, p_splits, p_stream, p_restore)` | Inserts activity + splits + stream + `free_runs` mirror in one transaction. Replaying the same save returns `exists` and only applies newer title/notes/RPE. Returns `deleted` for a tombstoned id unless `p_restore` (Undo). |
| `update_run_activity_details(p_id, p_title, p_notes, p_rpe, p_client_updated_at)` | Last-write-wins by client edit time; mirrors notes to `free_runs`. Returns `updated`, `stale`, `missing` or `deleted`. |
| `delete_run_activity(p_id)` | Deletes the activity (cascade) and its mirror, and records a tombstone so a delayed save cannot resurrect it. |

Measured columns (times, distance, elevation, sensors, route, source,
engine version) cannot change after insert (trigger). Splits and streams
are insert/delete only. Imports are deduplicated by the partial unique index
on `(user_id, source, source_uid)`. Distance/duration limits match
`free_runs` (200 km, 24 h); notes ≤ 500 characters.

### `user_profiles` — per-user

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | primary key, references `auth.users(id)` on delete cascade |
| `username` | `text` | nullable, unique case-insensitively |
| `created_at` | `timestamptz` | default `now()` |

- **No email column.** Emails live only in Supabase Auth.
- RLS: authenticated users can select and update only their own row
  (`id = auth.uid()`).
- Unique partial index on `lower(username)` where username is not null.
- `on_auth_user_created` trigger inserts the profile from sign-up metadata.
- Grants: `select`, `update` to `authenticated` (no insert/delete from clients).

### `exercise_library` — shared read, owner-only write

| Column | Type | Notes |
|---|---|---|
| `id` | `bigint` identity | primary key |
| `name` | `text` | not null |
| `description` | `text` | default `''` |
| `exercise_type` | `text` | default `'other'`; unknown values map to `other` client-side |
| `impact_areas` | `text[]` | default `'{}'` |
| `default_sets` | `integer` | default `3` |
| `default_reps` | `text` | default `'10'` |
| `sort_order` | `integer` | default `0` |
| `created_by` | `uuid` | owner id, default `auth.uid()`, FK to `auth.users` |
| `client_mutation_id` | `text` | nullable idempotency key; unique per creator |
| `archived_at` | `timestamptz` | set when a referenced exercise is "deleted" |
| `slug` | `text` | nullable lowercase-kebab slug, unique when present (≤ 80) |
| `primary_muscles` | `text[]` | nullable; ≤ 8 canonical muscle keys, ≤ 400 chars |
| `secondary_muscles` | `text[]` | nullable; ≤ 10 canonical muscle keys, ≤ 500 chars |
| `equipment` | `text[]` | nullable; ≤ 10 entries, ≤ 400 chars |
| `difficulty` | `text` | nullable: `beginner`, `intermediate` or `advanced` |
| `instructions` | `text[]` | nullable; ≤ 30 steps, ≤ 6000 chars |
| `aliases` | `text[]` | nullable; ≤ 20 names, ≤ 1000 chars, used by OCR scan |
| `is_starter` | `boolean` | not null default `false`; seeded by service role |
| `created_at` | `timestamptz` | default `now()` |

- RLS: any authenticated user can `select`; `insert`, `update` and `delete`
  require `created_by = auth.uid()` and `not is_starter`.
- Rows created before ownership tracking have `created_by = null` and are
  read-only. Starter rows (`is_starter = true`) are read-only to API roles;
  triggers also reject starter writes/creates from `authenticated`/`anon`.
- Existing rows keep `impact_areas` and nullable metadata; client helpers fall
  back to `impact_areas`/name when structured metadata is empty.
- `workout_plans.exercise_id` is `on delete restrict`. A `before delete`
  trigger (`security definer`) archives the row instead when any user's plan
  references it, so other users' plans never lose slots.
- Indexes on `created_by`, `(exercise_type, sort_order)` and the active
  library (`where archived_at is null`).

### `workout_plans` — per-user exercise slots

| Column | Type | Notes |
|---|---|---|
| `id` | `bigint` identity | primary key |
| `user_id` | `uuid` | not null, default `auth.uid()`, FK to `auth.users` |
| `week_start` | `date` | Monday of the week |
| `weekday` | `weekday` enum | `Monday`…`Sunday` |
| `exercise_id` | `bigint` | references `exercise_library(id)` on delete restrict (archive trigger) |
| `custom_sets` | `integer` | nullable |
| `custom_reps` | `text` | nullable |
| `notes` | `text` | default `''` |
| `sort_order` | `integer` | default `0` |
| `completed_at` | `timestamptz` | null = not completed; set on completion, cleared on uncompletion |
| `client_mutation_id` | `text` | nullable idempotency key; unique per user |
| `created_at` | `timestamptz` | default `now()` |

- RLS: all operations require `user_id = auth.uid()`.
- `completed_at` is the single source of truth; the domain mapper derives the
  `completed` boolean. Partial indexes on `(user_id, completed_at)` and
  `(user_id, exercise_id, completed_at)` use `where completed_at is not null`.
- Other indexes support week lookup and per-exercise history.

### `workout_day_completions` — per-user day state

| Column | Type | Notes |
|---|---|---|
| `id` | `bigint` identity | primary key |
| `user_id` | `uuid` | not null, default `auth.uid()`, FK to `auth.users` |
| `week_start` | `date` | Monday of the week |
| `weekday` | `weekday` enum | `Monday`…`Sunday` |
| `completed_at` | `timestamptz` | nullable; null = not completed |

- RLS: all operations require `user_id = auth.uid()`.
- Unique index on `(user_id, week_start, weekday)`, used by completion upserts.
- Un-completing (or clearing a day) deletes the day row rather than writing a
  null `completed_at`, matching the optimistic state and avoiding legacy
  NOT NULL constraints on that column.

### `marathon_completions` — per-user marathon progress

| Column | Type | Notes |
|---|---|---|
| `user_id` | `uuid` | FK to `auth.users`, on delete cascade |
| `plan_id` | `text` | plan definition id, 1–64 chars |
| `date` | `date` | completed session date |
| `created_at` | `timestamptz` | default `now()` |

- Primary key `(user_id, plan_id, date)`; owner-only RLS for select/insert/delete.
- Written by `lib/marathonProgress.ts` through `features/running/runningStore.ts`
  with optimistic toggles. `plan_id` is the enrolment's progress key. Legacy `trakio_marathon_v2_{planId}` localStorage entries are
  imported once on first load.

### `exercise_favourites` — per-user favourites

| Column | Type | Notes |
|---|---|---|
| `user_id` | `uuid` | FK to `auth.users`, on delete cascade |
| `exercise_id` | `bigint` | FK to `exercise_library(id)`, on delete cascade |
| `created_at` | `timestamptz` | default `now()` |

- Primary key `(user_id, exercise_id)`; owner-only RLS for select/insert/delete.
- Written by `lib/favourites.ts` / `useFavourites`; legacy
  `trakio_exercise_favourites_v1` entries are imported once on first load.

### `marathon_run_logs` — per-user run logs

Primary key `(user_id, plan_id, date)`; `distance_m` 0–200 000, `duration_s`
0–86 400, `notes` ≤ 500 characters. Owner-only select/insert/update/delete.
Logging a run also writes the date to `marathon_completions`.

### `arcade_xp_events` — per-user, append-only XP

Primary key `(user_id, ref_key)`. A check constraint fixes the XP per kind
(`strength_slot` 25, `strength_day` 50, `run_session` 80, `long_run` 40,
`phase_cleared` 150, `race_finished` 500). Owner-only select and insert; there
are deliberately no update or delete policies or grants.

### `running_enrollments` — which prebuilt plan a user follows

`id` identity, `user_id`, `plan_id` (catalogue id), `start_date` (must be a
Monday), `progress_key` (unique per user), `status` (`active` / `archived`),
`created_at`, `archived_at`. A partial unique index allows one active row per
user. Owner-only select, insert and update. The migration backfills an active
`sub-3-30` enrolment on the original dates for users with marathon history.

### `free_runs` — runs logged without a plan

`id` identity, `user_id`, `ref` (uuid, unique per user, kept across Undo),
`run_date`, `distance_m` 0–200 000, `duration_s` 0–86 400 (at least one is
required), `notes` ≤ 500 characters, `created_at`, `updated_at`. Owner-only
CRUD.

### `body_measurements` — per-user body tracking

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | primary key; client-generated UUID (also the idempotency key) |
| `user_id` | `uuid` | not null, default `auth.uid()`, FK to `auth.users` on delete cascade |
| `measured_on` | `date` | 1900-01-01…2100-01-01 |
| `metric` | `text` | `bodyweight`, `neck`, `shoulders`, `chest`, `upper_arm`, `forearm`, `waist`, `hips`, `thigh`, `calf`, `body_fat`, `blood_pressure` or `resting_pulse` |
| `value` | `double precision` | canonical value per metric: bodyweight kg (20–500), lengths cm (5–300), body fat % (1–75), blood pressure systolic mmHg (60–260), resting pulse bpm (20–250) |
| `secondary_value` | `double precision` | blood pressure diastolic mmHg (required, 30–180); nullable 0<x≤500 for other metrics |
| `unit` | `text` | must match the metric canonical unit (`kg`, `cm`, `%`, `mmHg`, `bpm`) |
| `side` | `text` | nullable `left` or `right` |
| `note` | `text` | nullable, ≤ 500 chars |
| `client_mutation_id` | `text` | 1–64 chars; unique per user for idempotent offline replay |
| `created_at` | `timestamptz` | default `now()` |

- Owner-only select/insert/update/delete RLS (`user_id = auth.uid()`), grants
  to `authenticated` only. Indexes on `(user_id, metric, measured_on desc)` and
  the partial unique `(user_id, client_mutation_id)`.
- Stored values are always canonical; `lib/bodyMetrics.ts` and `useUnits`
  convert kg/lb and cm/in only for display. Offline saves/deletes use the
  `body.measurement.save` and `body.measurement.delete` mutations with a read
  cache and pending flags. Rows cascade when the owner deletes their account.

### Strength tables and RPCs (Phase 2)

- `strength_sessions`: client UUID `id`, `user_id`, `client_mutation_id`,
  name/notes, `started_at`/`ended_at`/`duration_s`, `timezone`, `local_date`,
  `is_deload`, `source` (`manual`/`import`/`template`), optional `source_uid`
  (unique per user/source when set), `client_updated_at`, timestamps. Owner-only
  select RLS; direct insert/update/delete revoked.
- `strength_session_exercises` and `strength_sets`: client UUID children keyed
  by composite owner/session or session-exercise FKs, positions, snapshot
  `exercise_name`, notes/rest and set fields (reps, canonical `weight_kg`,
  `set_kind`, optional RPE/RIR, duration/distance/side reps/note). Limits:
  ≤100 exercises, ≤50 sets/exercise, ≤1000 sets total. Writes only through
  `save_strength_session(p_session jsonb)`, which validates ownership/limits,
  enforces last-write-wins via `client_updated_at` (`saved`/`stale`), replaces
  omitted children atomically, and refuses tombstoned session ids (`deleted`).
- `strength_session_tombstones`: `(user_id, session_id)` pk; created by
  `delete_strength_session(p_session_id uuid)` so delayed offline saves cannot
  resurrect a deleted session. Deleting a referenced exercise still goes
  through `archive_referenced_exercise()`, which now also checks session rows.
- `strength_progression_rules`: one optional rule per user/exercise, kind
  `linear`/`double`/`volume`/`amrap`, config object validated by
  `validateProgressionRuleConfig` and ≤2000 bytes; owner-only RLS CRUD; reads
  cached for offline suggestions, edits online.
- All strength tables cascade on account deletion; `tests/db` and
  `tests/integration/rls.test.ts` cover constraints, RPC idempotency/stale/
  tombstone/archive behaviour and cross-user denial.

### `gym_places` — per-user gym and equipment profiles (Phase 3)

`id` uuid, `user_id` (defaults to `auth.uid()`, cascades on account deletion),
`name` (1–60 chars after trim), `equipment` text[] (≤20, allowlisted),
`plates` jsonb (≤50 positive numbers ≤500, validated by
`gym_place_plates_valid`), `bar_kg` numeric (0–500 or null), `dumbbells_kg`
numeric[] (≤100 positive values ≤500, validated by
`gym_place_weights_valid`), timestamps. Owner-only select/insert/update/delete
RLS; an insert trigger caps each user at 20 places (raise the existing place
instead). Used by library/builder filters and the plate calculator; cached as
`gym:places` with offline save/delete queueing.

### `hidden_exercises` — exercises hidden from your own library

Primary key `(user_id, exercise_id)`; `exercise_id` references
`exercise_library` (on delete cascade). Owner-only select, insert and delete.
The exercise row is never changed, so other users still see it.
`lib/hiddenExercises.ts` loads the set once per user (also in the startup
prefetch), hides/unhides optimistically with rollback, and notifies
subscribers; `useExerciseLibrary` filters `exercises` with it, so every
library screen, builder and picker leaves hidden exercises out, and exposes
`hiddenExercises`, `hide` and `unhide`. Cleared on sign-out.

### `saved_week_splits` — named Build-my-week splits

`id` uuid (client may supply it, for Undo), `user_id`, `name` (1–40 chars after
trimming; unique per user on `lower(btrim(name))`), `days` (jsonb object,
≤ 4 KB), `created_at`, `updated_at`. A before-insert trigger allows 12 per
user. Owner-only CRUD.

### `user_profiles.week_split`

Nullable `jsonb`: `null` or an object with `v = 1`, an object `days`, at most
4 KB. Updated through the owner-only update policy.

### `user_mode_state` — per-user, per-mode JSON

`user_id` uuid (FK to `auth.users`, cascade), `mode_id` text checked against
the 17 registered mode IDs, `payload` jsonb (object, ≤ 65,536 bytes),
`updated_at` timestamptz. Primary key `(user_id, mode_id)`. Owner-only select,
insert, update and delete RLS. Each mode owns at most one row, so deleting one
mode's row leaves every other mode's data untouched. Field Lab and Gauge use it;
Relay deliberately stays device-local.

### `user_profiles.preferred_mode`

Nullable; checked against the registered mode IDs (`arcade`, `paper`, `atlas`,
`blueprint`, `kinetic`, `camp`, `score`, `matchday`, `tminus`, `cadence`,
`allotment`, `loom`, `microclimate`, `gauge`, `fieldlab`, `relay`, `longgame`).
Updated through the existing owner-only update policy. Migration 12 widens the
constraint created by migration 7 without editing history.

### Storage

The app uses no Supabase Storage buckets. Migration 15 removes the legacy
`exercise-audio` bucket, its objects and its storage policies, and drops
`exercise_library.audio_url`. There is no client upload/download path to keep
aligned with future storage providers; if file media is added later, route it
through a small storage gateway and store object keys rather than provider
URLs.

### Client-side hardening

- Every per-user query and mutation includes `user_id` / `created_by` filters
  in addition to RLS.
- Update/delete operations use `.select('id')` and throw when no row was
  affected, so a silent RLS rejection cannot be mistaken for success.
- Write payloads pass through column allowlists; arbitrary objects are never
  forwarded to Postgres.
- Database rows are mapped through `lib/mappers.ts`, which tolerates missing
  relations and unknown enum values.
- Raw Postgres/PostgREST errors are mapped to safe messages by `lib/errors.ts`
  and `lib/authErrors.ts`.
- Avatar URLs are restricted to known HTTPS identity-provider hosts before
  being rendered.

### Removed tables

Dropped by migration 5: `training_progress`, `gym_splits`, `gym_exercises`,
`meal_library`, `meal_library_ingredients`, `meal_plans`.

---

## 7. UI and design system

All colours, radii, shadows and fonts are CSS variables in `src/index.css`.
Dark is the default; light is applied via `:root[data-theme="light"]` and
`color-scheme` is set per theme.

- **Palette:** black canvas, charcoal surfaces, lime primary accent, with
  orange/red secondary accents. The light theme uses darker, higher-contrast
  accent values so text and controls remain readable on white.
- **Type:** Oswald (display), DM Sans (body), DM Mono (dates/pace).
- **Focus:** the global `outline: none` was removed. `:focus-visible` draws a
  two-pixel `--focus-ring` outline with an offset on buttons, links, inputs,
  selects, textareas and `[tabindex]` elements.
- **Inputs:** form controls use 16px text to prevent iOS Safari from zooming on
  focus.
- **Touch targets:** primary controls use at least 44px height/width.
- **Reduced motion:** a `prefers-reduced-motion: reduce` block disables smooth
  scrolling, transitions and animations.
- **Safe areas:** header, bottom navigation and auth controls respect
  `env(safe-area-inset-*)`.
- **Theme chrome:** `useTheme` updates `<meta name="theme-color">` to match the
  active theme.
- **Semantics:** clickable actions are `<button>` elements (not clickable
  divs); forms use real labels; headings follow the page hierarchy; tabs use
  `role="tablist"`/`role="tab"`/`role="tabpanel"` with arrow/Home/End keyboard
  navigation and roving `tabIndex`; loading and status text use `role="status"`
  / `aria-live`; errors use `role="alert"` and offer Retry where applicable.
- **Dialogs:** `WeekPicker` is a `role="dialog"` with a labelled close action,
  Escape/outside-click dismissal, initial focus and a responsive width capped
  to the viewport.
- **Layout:** mobile-first; the exercise detail view expands to a two-column
  layout (main card + side card) on desktop.

---

## 8. Date and time conventions

`lib/dates.ts` is the single source of date helpers; components do not
re-implement local-time arithmetic.

- All calendar dates are local-time ISO strings (`YYYY-MM-DD`) produced by
  `localISO` and parsed by `parseISO`.
- Workout weeks are Monday-based: `mondayOf`, `currentMondayISO`,
  `addWeeks`, `weekdayIndex`, `weekdayName`, `weekdayToDate`.
- `isValidISODate` rejects impossible dates such as `2026-02-30` and malformed
  values; URL and storage inputs are validated with it.
- Formatting helpers: `formatWeekRange`, `formatDayMonth`, `formatDateFull`,
  `formatDateMedium`; `daysUntil` powers the marathon countdown.
- `useToday()` keeps “today” stable during render and refreshes it at local
  midnight and when the tab becomes visible.
- The marathon plan uses a fixed Monday start (`2026-10-05`) and race date
  (`2027-04-04`); day indices are 0–6 (Monday–Sunday).
- Marathon progress is date-keyed and validated on read and write, rather than
  keyed by week/day position.

---

## 9. Reliability and error handling

- Every Supabase data call goes through `runDb` (`src/lib/db.ts`), which
  retries transient failures (network, timeout, 408/425/429/5xx) up to three
  attempts with exponential backoff and jitter. Non-idempotent inserts opt out
  of ambiguous retries and only retry explicit pre-commit rejections
  (429/503), so a retry cannot duplicate rows.
- `src/lib/backend/supabase/client.ts` (re-exported by `src/lib/supabase.ts`)
  installs a 15-second fetch timeout (`src/lib/http.ts`); stalled requests
  abort and become retryable instead of hanging the UI.
- `src/lib/errors.ts` maps raw database/network failures to safe user-facing
  messages and tags them with an `AppError` code. Schema details never reach
  the UI.
- Hooks use request/save counters to ignore stale responses, clear previous
  week data before loading a new week, and silently re-sync server state after
  a failed mutation while preserving the visible error.
- Mutations are optimistic where safe and reconciled with canonical server
  rows; failures trigger a resync so local state cannot drift.
- Sign-out clears device-local data and caches even when the network sign-out
  fails. In-flight last-performed loads are invalidated so a late response
  cannot repopulate a cache for the next account.
- `ErrorBoundary` catches render errors in route content; lazy routes show a
  polite loading fallback. Uncaught errors and rejections are reported through
  the opt-in, privacy-scrubbed telemetry module (`src/lib/telemetry.ts`).

### Offline support and sync

- **App shell / OCR service worker.** `vite.config.ts` emits `/sw.js` after the
  build with a content-hash cache name. The shell (HTML, hashed JS/CSS, local
  fonts, icons, manifest) is precached; the manifest is served from `/manifest.webmanifest` with 192/512 icons; the ~22 MB `/ocr/*` runtime is
  deliberately excluded and cached at runtime with a cache-first strategy so
  scanning keeps working offline after first use. SPA navigations are
  network-first with a precached `/index.html` fallback. Cross-origin
  requests and same-origin `/auth`, `/rest`, `/storage`, `/functions`,
  `/realtime`, `/graphql` and `/api` paths are never intercepted or cached.
  Registration happens in `main.tsx` in production builds only.
- **IndexedDB persistence.** `lib/offline/storage.ts` stores cached read
  snapshots, queued mutations, temp-ID mappings and library drafts in one
  object store keyed by `<userId>::...`; when IndexedDB is unavailable it
  falls back to an in-memory adapter (and tests inject a fresh adapter).
  `lib/offline/readCache.ts` provides read-through caching with stale-cache
  fallback on connectivity/timeout failures and immediate cached reads while
  `navigator.onLine === false`.
- **Queued mutations.** `lib/offline/queue.ts` appends writes with a persisted
  monotonic order so replay preserves causal order across tabs and reloads.
  `lib/offline/replay.ts` replays each mutation against Supabase using
  idempotent upserts, natural conflict keys and the new unique
  `client_mutation_id` indexes; temp negative IDs are mapped to server IDs via
  `lib/offline/tempIds.ts` so dependent operations wait for their creator.
  Repeated edits use last-write-wins ordering; append-only/log-like writes are
  naturally idempotent.
- **Sync triggers and locking.** `lib/offline/sync.ts` runs on app start, on
  `online`, on focus/visibility, and debounced after writes. It does not rely
  on Background Sync. `navigator.locks` (with an `ifAvailable` lock) prevents
  concurrent replay across tabs, falling back to a localStorage lease owned by
  an owner+nonce with a settle re-read, heartbeat renewal and ownership-checked
  release, then an in-memory lock. Persisted mutations are validated against
  their schema and version (`lib/offline/mutationValidation.ts`, schema version
  1); malformed or unsupported records are dropped before replay.
- **Strength drafts and sessions.** `strengthDrafts` holds one active
  unfinished session per user (with optional planner-origin metadata) and is
  cleared on finish/discard/sign-out. Finishing queues `strength.session.save`
  (or deletes offline via `strength.session.delete`) through the same ordered
  queue; `lib/offline/strengthReplay.ts` handles `saved`/`stale`/`deleted`
  outcomes and `lib/strengthCache.ts` updates the cached list/detail.
- **Drafts and explicit publishing.** New shared library exercises created
  offline or after an ambiguous network failure become local drafts with
  negative IDs and `is_draft: true`; they are never queued for silent
  publishing. `publishLibraryDraft` requires online confirmation, upserts
  with a deterministic `draft:<localId>:<createdAt>` client mutation ID, maps
  the temp ID, removes the draft and patches the library cache.
  `discardLibraryDraft` deletes only the local draft. Editing/deleting shared
  server exercises still requires a connection; local drafts can be edited and
  deleted offline.
- **Status UI.** `OfflineStatusBar` (mounted once in `TrainingApp` for the
  standard app and every mode) shows offline, pending/syncing, failed, draft
  and brief "synced" states, with a retry action for failed/pending sync
  errors. It uses the standard app CSS variables and the shared `--md-*` mode
  variables.

---

## 10. Scripts, environment and deployment

```bash
npm install
npm run dev       # Vite dev server
npm run build     # tsc -b && vite build → dist/
npm run preview   # serve production build
npm run lint      # eslint .
npm test          # vitest run
```

- Node.js `^20.19.0` or `>=22.12.0` is required by Vite 8.
- `.env` requires `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`;
  `src/lib/backend/supabase/client.ts` throws at import time if either is
  missing. Use `.env.example` as the template. Never put a service-role key in
  the client.
- `npm run test:db` runs migration/RLS checks in PGlite; `npm run test:restore`
  performs the export/restore dry run documented in `docs/decoupling.md`;
  `npm run test:load` runs the synthetic large-table load check;
  `npm run test:e2e` runs the Playwright browser smoke suite against the fake
  Supabase mock (`e2e/`).
- `public/_headers` carries the production CSP and security headers. The CSP
  hashes for the inline snapshot boot script are synchronised by
  `vite.config.ts`; `tests/unit/securityHeaders.test.ts` and
  `scripts/check-built-headers.mjs` fail on drift.
- Crash telemetry is opt-in via `VITE_TELEMETRY_ENDPOINT`; payloads are rebuilt
  from an allowlist and scrubbed (`src/lib/telemetry.ts`). See
  `docs/observability.md`.
- Deploy the static `dist/` output. `public/_redirects` provides the SPA
  fallback; other hosts need an equivalent rewrite to `index.html`.
- Environment variables are injected at build time.
- Apply migrations and configure Auth providers/redirect URLs in Supabase as
  described in the README; the app has no edge functions to deploy.

---

## 11. Local persistence keys

| Key | Owner | Purpose | Sign-out |
|---|---|---|---|
| `run14k_theme` | `useTheme` | `dark` \| `light` | preserved |
| `trakio_exercise_favourites_v1` | legacy | old device-local favourites; read once for server import, then removed | removed |
| `trakio_marathon_v2_{planId}` | legacy | old week/day-keyed marathon progress; read once for server import, then removed | removed |
| `marathon_completed_v1` | legacy | old week/day-keyed marathon progress | removed, never read |
| `trakio:fieldlab:*` | Field Lab | cached notebook plus pending marker, mirrored to `user_mode_state` | removed |
| `trakio:gauge:*` | Gauge | per-date check-in cache plus pending marker, mirrored to `user_mode_state` | removed |
| `trakio:relay:*` | Relay | local-only crew board and shareable copy; never synced | removed |
| IndexedDB `trakio-offline` | `lib/offline/*` | cached read snapshots, pending/failed mutations, temp-ID mappings, library drafts (keys prefixed by user id) | per-user records removed |
| IndexedDB `trakio-offline` table `recordings` | `lib/offline/recordingStore.ts` | the in-progress recording (metadata + append-only fix chunks) for crash/reload recovery | removed (sign-out asks first while recording) |
| IndexedDB `trakio-offline` table `strengthDrafts` | `lib/offline/strengthDraftStore.ts` | one unfinished strength workout draft per user (plus optional planner origin) | removed (sign-out asks first while a draft exists) |
| IndexedDB `trakio-offline` tables `runActivities`, `runStreams`; `meta` keys `runDeleted:*` | `lib/offline/runActivityStore.ts` | rich run records (pending until synced), compressed streams (synced ones evicted LRU above ~200 MB), and deletes not yet synced | per-user records removed |
| `trakio_offline_sync_lock_v1` | `lib/offline/sync.ts` | short-lived cross-tab sync lease (fallback when `navigator.locks` is unavailable) | expires automatically |
| Cache Storage `trakio-shell-<hash>` | generated `sw.js` | precached app shell and hashed static assets | replaced on activation |
| Cache Storage `trakio-ocr-v1` | generated `sw.js` | runtime-cached `/ocr/*` runtime assets | kept for offline OCR |

Progress and favourites live in Postgres (`marathon_completions`,
`exercise_favourites`), and Field Lab/Gauge state lives in `user_mode_state`
with its localStorage caches. Relay state is intentionally localStorage-only.
All localStorage access still goes through `lib/localStore.ts`, which validates
parsed values and swallows quota/privacy errors; user-scoped mode caches and
legacy keys are cleared on sign-out.

## 12. Manual verification

The following require a real Supabase project and browser and are not covered
by the unit suite:

- Apply migrations in order and verify the signup trigger creates a profile.
- Two-user RLS check: shared library reads, owner-only library writes,
  per-user workout isolation.
- Migration 15 removes the legacy `exercise-audio` bucket, policies and
  `exercise_library.audio_url` column on the target project.
- Email confirmation, email sign-in, Google PKCE sign-in, sign-out cleanup.
- Keyboard navigation, focus visibility, light/dark themes, reduced motion and
  narrow mobile layout.
- Offline browser test: load once online, go offline and reload to confirm the
  app shell opens from the service worker precache; use **Scan a workout list**
  offline after the `/ocr/*` runtime was cached; queue planner/running/mode
  changes and one local library draft, reconnect and confirm automatic sync,
  explicit draft publishing, and no duplicate rows on retry.

See the README checklist for the step-by-step version.
