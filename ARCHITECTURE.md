# Trakio — Architecture

> A mobile-first training companion with two features: a flexible weekly
> **Workout Planner** (with an exercise library) and a 26-week sub-3:30
> **Marathon Plan**. Built as a static React SPA that talks directly to Supabase.

---

## 1. Scope

| Feature | Route | Persistence |
|---|---|---|
| **Workout Planner** — week plan, per-day completion, 6-month activity heatmap, exercise library with optional voice cues | `/` and `/workout` | Relational Supabase tables (`workout_plans`, `workout_day_completions`, `exercise_library`) |
| **Marathon Plan** — 26-week sub-3:30 plan with week view and all-weeks overview | `/marathon` | `localStorage` (`marathon_completed_v1`) |

Authentication is required for all routes. The legacy 14K plan, gym splits,
dashboard, recovery and nutrition pages, and the meal planner have been removed.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| UI | React 19 (function components + hooks), React Router 6 |
| Language | TypeScript 5.9 (strict project references) |
| Build | Vite 8 + `@vitejs/plugin-react` + React Compiler (Babel preset) |
| Styling | Plain CSS custom properties + inline style objects (no CSS framework) |
| Backend | Supabase: Postgres, Auth (email/password + Google OAuth), Storage |
| Linting | ESLint 9 flat config, `typescript-eslint`, React Hooks/Refresh plugins |
| Hosting | Static build (`dist/`) with `public/_redirects` SPA fallback |

---

## 3. Repository map

```
trakio/
├── index.html                 # fonts, viewport/safe-area meta, #root
├── vite.config.ts             # React + React Compiler
├── public/_redirects          # SPA fallback → /index.html
├── src/
│   ├── main.tsx               # StrictMode > BrowserRouter > App
│   ├── App.tsx                # auth gate, app shell, routes
│   ├── index.css              # design tokens (dark + light), base + detail styles
│   ├── types/index.ts         # shared TypeScript types & UI constants
│   ├── data/
│   │   └── marathonPlan.ts    # 26-week marathon plan data
│   ├── lib/
│   │   ├── supabase.ts        # Supabase client
│   │   ├── auth.ts            # sign-up / sign-in / Google / sign-out
│   │   ├── exerciseLibrary.ts # exercise_library CRUD + audio upload
│   │   └── workoutPlan.ts     # workout slots, day completions, heatmap
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   ├── useTheme.ts
│   │   ├── useExerciseLibrary.ts
│   │   ├── useLastPerformed.ts
│   │   └── useWorkoutPlan.ts
│   ├── components/
│   │   ├── AuthGate.tsx
│   │   ├── AudioRecorder.tsx
│   │   ├── BodyDiagram.tsx    # front/back muscle diagram for exercise detail
│   │   ├── Card.tsx
│   │   ├── ExerciseDetail.tsx # exercise detail view (library)
│   │   ├── ThemeToggle.tsx
│   │   ├── UserMenu.tsx
│   │   ├── WeekPicker.tsx
│   │   └── WorkoutCalendar.tsx
│   └── pages/
│       ├── WorkoutPlanner.tsx # tabs: Overview, Week Plan, Library
│       └── MarathonPlan.tsx
└── dist/                      # local production build (gitignored)
```

Dependency direction is one-way: `pages → components / hooks → lib → supabase-js`
and `pages → data`. `lib/` never imports React.

---

## 4. Shell and routing

- `App` calls `useAuth()`. While loading it shows a splash; signed-out users get
  `AuthGate`; signed-in users get the `Shell`.
- `Shell` renders a sticky header with contextual branding, `ThemeToggle`,
  `UserMenu`, the page content (max-width 1120 for the exercise detail layout;
  normal pages constrain themselves to 680), and a floating bottom nav with
  **Workout** and **Marathon**.
- Routes: `/` and `/workout` → `WorkoutPlanner`; `/marathon` → `MarathonPlan`;
  catch-all → `WorkoutPlanner`.

---

## 5. Feature modules

### 5.1 Authentication

`lib/auth.ts` exposes `signUpWithEmail`, `signInWithEmail`, `signInWithGoogle`,
`signOut`, `getCurrentUser`. `hooks/useAuth.ts` owns the reactive session state.
Usernames are stored in `user_profiles` for email-or-username login. Passwords
are handled entirely by Supabase Auth.

### 5.2 Workout Planner (`/workout`)

Three tabs:

1. **Overview** — GitHub-style 6-month activity heatmap (`WorkoutCalendar`).
2. **Week Plan** — week navigator (`WeekPicker`), weekly progress capsule chart
   and seven collapsible `DayWorkout` cards. Supports adding exercises from the
   library, per-exercise and whole-day completion, selecting/copying exercises
   to another day or today, and clearing a day. The **i** info button on any
   exercise slot opens the same `ExerciseDetail` view used by the library.
3. **Library** — searchable, type-filtered exercise list with CRUD. Creating or
   editing an exercise supports an optional in-browser voice note
   (`MediaRecorder`) uploaded to Supabase Storage. Opening an exercise shows
   `ExerciseDetail`: back link, tag pills, favourite toggle, title, front/back
   muscle diagram with primary/secondary legend, numbered "How to do it" steps,
   audio cue, and a "Last performed" card that reads the prefetched latest
   completed timestamp for the exercise, plus "Plan this exercise" (adds it to
   today and jumps to Week Plan). Last-performed timestamps are loaded once for
   all exercises alongside the initial week data (`get_exercise_last_performed`
   RPC, with a REST fallback) and cached in memory, so opening a detail view
   makes no extra network request.

### 5.3 Marathon Plan (`/marathon`)

`data/marathonPlan.ts` declares 26 weeks across six phases and assembles
`MARATHON_PLAN`, with `RACE_DATE = 2027-04-04` and `PLAN_START_DATE`. Completion
is stored locally in `localStorage` under `marathon_completed_v1` as a set of
`w{week}d{day}` keys. The page provides a week view with expandable day cards,
an all-weeks overview grid, overall progress, and a race countdown.

---

## 6. Supabase data contract

**Per-user** (RLS restricted to `user_id = auth.uid()`):

- `user_profiles` — `id` (→ `auth.users.id`), `username`, `email`
- `workout_plans` — exercise slots: `user_id`, `week_start`, `weekday`,
  `exercise_id`, `custom_sets`, `custom_reps`, `notes`, `sort_order`,
  `completed`, `completed_at`, `created_at`. The `completed_at` column is added
  by `supabase/migrations/20261222000000_add_workout_slot_completed_at.sql` and
  is written when a slot is toggled complete (cleared when uncompleted).
- `workout_day_completions` — `user_id`, `week_start`, `weekday`, `completed`,
  `completed_at` (unique per user/week/day)

**Migrations** (`supabase/migrations/`):
- `20261222000000_add_workout_slot_completed_at.sql` adds `workout_plans.completed_at` and backfills it.
- `20261222000001_add_performance_indexes.sql` adds indexes for week-plan, heatmap and last-performed queries plus the `get_exercise_last_performed()` RPC.

**Performance notes:** per-user data queries resolve the user id from the local
Supabase session (`getAuthUserId` in `lib/auth.ts`, cached and synced with auth
events) instead of calling `auth.getUser()` over the network. Independent
queries/mutations run in parallel, and slot/day completion updates are optimistic
in the UI.

**Shared exercise library** (read/write for authenticated users):

- `exercise_library` — `id`, `name`, `description`, `exercise_type`,
  `impact_areas` (text[]), `default_sets`, `default_reps`, `audio_url`,
  `sort_order`, `created_at`

**Storage:** public bucket `exercise-audio` for uploaded voice cues.

Removed tables no longer referenced by the client: `training_progress`,
`gym_splits`, `gym_exercises`, `meal_library`, `meal_library_ingredients`,
`meal_plans`.

---

## 7. UI and design system

- All colours, radii, shadows and fonts are CSS variables in `src/index.css`.
  Dark is the default; light is applied via `:root[data-theme="light"]`.
- Palette: black canvas, charcoal surfaces, lime `#b9f94f` primary accent,
  orange/red secondary accents. The exercise detail view keeps this palette
  (amber primary / green secondary muscle highlights).
- Type: Oswald (display), DM Sans (body and exercise detail headings), DM Mono
  (dates/pace).
- Layout is mobile-first; the exercise detail page expands to a two-column
  layout (main card + side cards) on desktop.

---

## 8. Date conventions

- Workout Planner uses Monday ISO week starts (`YYYY-MM-DD`) computed in local
  time (`localISO`, `mondayOf`, `parseISO` in `WeekPicker`/`WorkoutPlanner`).
- Marathon Plan uses a fixed start (Monday 5 Oct 2026) and race date
  (4 Apr 2027), with day indices 0–6 (Monday–Sunday).

---

## 9. Scripts and environment

```bash
npm install
npm run dev       # Vite dev server
npm run build     # tsc -b && vite build → dist/
npm run preview   # serve production build
npm run lint      # eslint .
```

`.env` requires `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`;
`src/lib/supabase.ts` throws at import time if either is missing.

---

## 10. Local persistence keys

| Key | Owner | Purpose |
|---|---|---|
| `run14k_theme` | `useTheme` | `dark` \| `light` |
| `marathon_completed_v1` | `MarathonPlan` | JSON array of completed marathon day keys |
| `trakio_exercise_favourites_v1` | `ExerciseDetail` | JSON array of favourited exercise ids |
