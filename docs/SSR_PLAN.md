# Plan: 10× faster startup through server rendering

Status: **phases 0 and 1 implemented, not yet measured** (24 Dec 2026): the
benchmark is in `scripts/bench/` and the saved last-screen snapshot is in
`src/lib/screenSnapshot.ts`. Run `npm run bench` to decide the phase 1 gate.
The phase 2 package upgrade to React Router 7 (library mode) has landed; the
rest of phase 2 (RouterProvider/history migration) and phases 3–7 are not
started. Written after the measurements and sign-off in `PERFORMANCE.md`
(22 Dec 2026).

## 1. Goal and how it is judged

`PERFORMANCE.md` measured startup at **470 ms** before the 22 Dec work and
**122 ms** after (4× CPU throttle, median of 6 runs, "ready" = the workout view
exists in the DOM plus two animation frames). 10× means **≤ 47 ms**.

The only thing that has ever beaten 47 ms is a static HTML snapshot of the
signed-in first screen with no JavaScript: **32.4 ms**. A server-rendered app
gets close to that for *first paint*, but still has to download and run its
JavaScript before buttons respond. So this plan tracks two numbers and is
honest about which one reaches 10×:

| Metric | Today | Target | Expected with SSR |
|---|---:|---:|---|
| **Ready** (signed-in week painted) | 122 ms | ≤ 47 ms | ~35–50 ms on the local harness |
| **Interactive** (a tap on a day works) | ~122 ms | no worse than today | roughly today's number; hydration still runs the same code |
| Isolated interactions (toggle, search, …) | 1.3–5× faster than 470 ms baseline | no regression | unchanged |

If "Ready" doesn't reach ≤ 47 ms on the local harness at the gate in phase 4,
stop and keep the SPA.

**Real-world caveat.** The harness uses a local mock Supabase. In production the
server has to fetch your week from Supabase before it can send any HTML, so the
server must run in or next to the Supabase project's region. Otherwise the
server→database round trips can cost more than the whole 47 ms budget.

## 2. Phase 0 — restore the benchmark (do first, ~1 day)

The benchmark scripts behind `PERFORMANCE.md` are not in the repo, so nobody
can re-check the numbers. Before any rebuild:

- Add `scripts/bench/` with the mock Supabase (200 exercises, 4 slots × 7
  days), the Chrome DevTools Protocol runner (4× throttle, 6 runs) and the
  startup / flow / interaction measurements, plus `npm run bench`.
- Re-measure today's build. Today's features (Running, stats, Build my week,
  modes, the default-mode request) were added after 22 Dec and are unmeasured.
- Add an "interactive" measurement: time until a click on a day card changes
  the DOM.

Gate: a reproducible baseline in the repo.

## 3. Phase 1 — try the cheap version first (~1–2 days)

Before rebuilding, test whether a **last-screen snapshot** gets most of the
win with no server:

1. After each render of the standard planner, save the `#root` HTML to
   localStorage, tagged with the user id and the day (same day only, so the
   "Today" highlight is never wrong).
2. A small inline script in `index.html` (runs before any module) paints that
   snapshot into `#root` if it belongs to the stored session's user and this
   week.
3. React then renders fresh data with `createRoot` (replacing the snapshot), as
   it does today.

This is the same situation as the 32.4 ms prototype (HTML + CSS, no JS yet),
so on repeat visits it should land near it.

Limits, to decide on:
- The first visit after sign-in gets no benefit.
- For ~100 ms the screen shows the *last known* data, and taps do nothing until
  JavaScript loads. A tick made on another device appears a moment later.
- The snapshot is removed on sign-out with the other local user data
  (`clearLocalUserData`).

Gate: if repeat-visit "Ready" is ≤ 47 ms and you're happy with briefly stale
data, **stop here**: you get 10× first paint on a static host for a fraction of
the work. Otherwise continue with phases 2–6.

## 4. Target architecture (phases 2–6)

| Piece | Today | After |
|---|---|---|
| Router | React Router 7 library mode, client only | React Router 7 **framework mode** (Remix merged into React Router), with server loaders |
| Hosting | Static `dist/` + `public/_redirects` SPA fallback | A server runtime (Node, or a serverless/edge adapter on the current host) |
| Session | Supabase session in `localStorage` | Cookies via `@supabase/ssr` (`createServerClient` on the server, `createBrowserClient` in the page) |
| First screen | Empty `#root`, then fetch, then render | HTML with your week already in it, then `hydrateRoot` |
| Data handoff | Module caches filled by `prefetchInitialData` | Route loaders return the data; it seeds the same caches before hydration |
| Database | Supabase + RLS | **Unchanged.** The server uses the anon key and your own token, never a service key |

Reference docs:
[Creating a Supabase client for SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client),
[Supabase SSR advanced guide](https://supabase.com/docs/guides/auth/server-side/advanced-guide),
[React Router v7 framework mode overview](https://dev.to/stacknotice/react-router-v7-complete-guide-2026-framework-mode-loaders-actions-5f7a).

## 5. Phases

Rough estimates for one developer who knows the codebase; each phase ends
with lint, typecheck, unit, DB and integration tests passing.

### Phase 2 — React Router 6 → 7, still an SPA (~1 day)
- Upgrade to v7 in library mode (`react-router`, `RouterProvider` from
  `react-router/dom`). Routes and `useSearchParams` behaviour stay the same.
  The dependency upgrade to `react-router-dom@7` is done; moving to
  `RouterProvider` is still open.
- No behaviour change, so it ships on its own.

### Phase 3 — cookie sessions, still an SPA (~1–2 days)
- Replace `createClient` with `@supabase/ssr`'s `createBrowserClient`, so the
  session lives in cookies the server can read later.
- **Keep everyone signed in:** on first load after deploy, read the old
  `sb-<project>-auth-token` from localStorage, hand it to the new client
  (`setSession`) and delete the old key.
- `getStoredSessionUser()` reads the cookie instead of localStorage.
- Cookies: `Secure`, `SameSite=Lax`, path `/`.
- Re-test email sign-in, Google sign-in (PKCE callback), sign-out, token refresh.

### Phase 4 — server rendering for the planner only (~3–5 days)
- Switch to framework mode. Render `/` and `/workout` on the server; Running,
  modes and auth pages stay client-rendered at first (`ssr` per route, or
  client-only routes).
- Root loader: read the session cookie, refresh it if needed (the server must
  write the refreshed cookie back), return the user or redirect to sign-in.
- `/workout` loader, in parallel: the week's slots, day completions, exercise
  library, last-performed dates and the saved default mode.
- **Default-mode redirect on the server:** if a mode is saved, answer with a
  redirect straight away. This also removes today's client-side redirect hop.
- Seed `useWorkoutPlan`, `exerciseLibrary` and last-performed caches from the
  loader data before hydrating, so the first client render matches the HTML.
- `Cache-Control: private, no-store` on all signed-in HTML.
- Drop the font wait and the 120 ms prefetch race in `main.tsx`; fonts stay
  preloaded in the HTML head.

Gate: re-run phase 0's benchmark with SSR. Ready ≤ 47 ms and Interactive no
worse than today, or stop.

### Phase 5 — hydration correctness (~2–3 days)
Anything that renders differently on the server and in the browser causes a
hydration mismatch (React re-renders, losing the gain). Known cases, from the
code:

| Source | Where | Fix |
|---|---|---|
| **Today / this week** | `useToday`, `mondayOf(new Date())` in `prefetch.ts`, `WeekPicker`, `useWorkoutPlan` | The server runs in UTC; you're in Sydney. Store your time zone in a cookie (set by the page) and compute "today" from it on the server. First visit without the cookie: render without the "today" highlight, then fill it in. |
| **Theme** | `useTheme` reads localStorage and `matchMedia` | Move the theme to a cookie and set `data-theme` in the server HTML. Without a cookie, a tiny inline script applies the system theme before paint. |
| **Favourites** | `lib/favourites.ts` local cache | Load favourites in the loader. |
| Default mode, week split, stats range | `profileMode.ts`, `weekSplitSync.ts`, `RunStats.tsx` | Not on the planner's first screen; read after hydration (in effects), as today. |
| `window` / `document` at render | `VirtualList`, `useWorkoutPlan`, `ModeContext` | Move into effects, or render a fixed first size on the server. |

Add a test that renders `/workout` on the server and in the client with the
same data and fails on any mismatch warning.

### Phase 6 — deploy and measure for real (~1–2 days)
- Pick the server adapter for your host; run it in the Supabase project's
  region.
- Update the README deployment section and rollout checklist (server env vars,
  cookie settings, Supabase Auth redirect URLs).
- Measure on the real host from a phone-like device: time to first byte, Ready,
  Interactive. Record the results in `PERFORMANCE.md`.

### Phase 7 — optional
Extend server rendering to Running and the five modes once the planner is
stable.

**Rough total:** phases 0–1 about 2–3 days; phases 2–6 about 2–3 weeks.

## 6. What stays the same
- Supabase schema, all 25 migrations, RLS policies and the DB tests.
- UI components and styles, Undo flows, toasts, Arcade XP rules.
- Unit tests for pure logic (`lib/*`, stats, plans, splits).

## 7. Main risks
1. **Server distance to the database** decides the real-world result more than
   any code change (see section 1).
2. **Hydration mismatches** quietly undo the gain; phase 5's test guards this.
3. **Sign-in regressions** while moving sessions to cookies; phase 3 ships
   separately so it can be tested on its own.
4. **"Ready" vs "interactive":** SSR makes the week appear about 10× sooner; it
   doesn't make buttons work 10× sooner.

## 8. Decisions needed before starting
1. Where it runs: keep the current host with a server/edge function, or move to
   a host with a Node server. Either way it should be in the Supabase region.
2. Whether to try the phase 1 snapshot first and stop there if it's good
   enough.
3. Confirm the first SSR scope is the planner (`/` and `/workout`) only.
