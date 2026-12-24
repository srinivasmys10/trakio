# Performance record

This document records the profiling, the bottleneck that was found, the fixes
that landed, and the measured before/after numbers. It exists so the numbers can
be checked and re-run rather than taken on trust.

## How the numbers were produced

- Production build (`npm run build`) served by `vite preview`.
- Deterministic mock Supabase instance (200 exercises, 4 slots per day, 7 days)
  so runs are not affected by network or real data.
- Headless Chrome driven over the DevTools Protocol, with **4× CPU throttling**
  because the app is mobile-first.
- Each interaction is measured in isolation: Chrome's
  `Performance.getMetrics` deltas for `TaskDuration`, `ScriptDuration`,
  `LayoutDuration` and `RecalcStyleDuration` are captured around the action
  only, so setup and settle time are excluded.
- Startup is measured from navigation until the workout view exists in the DOM
  (MutationObserver + double `requestAnimationFrame`), not by polling.
- Startup numbers are medians of 6 runs per build; interactions are means of 6
  runs per build.

## Bottleneck

Startup was dominated by layout, not JavaScript. A Chrome trace
(`blink` + `disabled-by-default-blink.debug.layout`) showed:

| Startup cost (4× throttle) | Before | After |
|---|---:|---:|
| Layout | 113.0 ms | 47.8 ms |
| Script | 52.1 ms | 34.2 ms |
| Style recalc | 6.2 ms | 4.4 ms |
| Total task time | 214.7 ms | 121.0 ms |

Inside the layout, nearly all of the time was
`InlineNode::ShapeTextIncludingFirstLine`. Two pathological first-shape events
(~20 ms and ~36 ms at 4× throttle) dominated, while every other shape took
0.03–8 ms. The trigger was glyph fallback: rendered `✓` characters and emoji
inside text runs forced Chromium to resolve a fallback font and re-shape the
whole run. The font files themselves were not the problem (`DecodeFont` was
~0.9 ms), and blocking webfonts entirely still left ~58 ms of shaping, which is
what pointed at fallback glyphs rather than the webfonts.

## Fixes

Correctness/reliability work (wrapped Supabase calls, retries, error handling,
tests) is part of the same change set and is described in `ARCHITECTURE.md`.

Performance-specific changes:

- **Drawn check marks instead of `✓` text.** `.check-mark` / `.slot-check-mark`
  are CSS borders, so no glyph is shaped. Applied across workout, overview,
  library, marathon and auth screens.
- **Explicit emoji font stack** (`.emoji`) on rendered emoji icons so they do
  not trigger a fallback search per run.
- **Self-hosted variable fonts** (`public/fonts/`) with `<link rel=preload>` and
  a short `document.fonts` wait before first mount, removing third-party DNS /
  TLS setup and swap-driven relayouts.
- **Fast session bootstrap**: the persisted Supabase session is read
  synchronously so the first render does not wait on an async auth round trip.
- **Cold-start prefetch** of the current week, exercise library and
  last-performed data, deduplicated and raced against a 120 ms cap.
- **Virtualized lists** for the 200-row exercise library (window-sized viewport,
  conservative initial estimate, rAF measurement).
- **Week data caching** and shared in-flight requests, with layout-effect
  fetching and delayed adjacent-week prefetch.
- **Memoized** day cards, handlers and derived groupings to keep tab switches
  and toggles from re-rendering unrelated subtrees.
- **Eager default route** (`WorkoutPlanner`) so the initial screen never waits
  on a lazy Suspense reveal.

## Results

Startup (median of 6 runs; a confirming re-run gave 469.4 ms → 125.8 ms, so
expect ~3.7–3.8× run to run):

| Metric | Before | After | Change |
|---|---:|---:|---:|
| Ready | 470.2 ms | 123.3 ms | **3.81×** |
| Layout | 113.0 ms | 47.8 ms | 2.36× |
| Script | 52.1 ms | 34.2 ms | 1.52× |

Primary user flow (startup → open plan → open picker → search → add → toggle),
median of 5 runs:

| Metric | Before | After | Change |
|---|---:|---:|---:|
| Startup ready | 467.9 ms | 121.8 ms | **3.84×** |
| Flow wall time | 665 ms | 295 ms | **2.25×** |

Isolated interactions (mean of 6 runs, ms of main-thread task time per action):

| Interaction | Before | After | Change |
|---|---:|---:|---:|
| Library render (200 rows) | 68.06 | 13.60 | **5.00×** |
| Library search keystroke | 13.02 | 2.88 | 4.52× |
| Picker search keystroke | 10.24 | 2.56 | 4.00× |
| Open/close week picker | 26.79 | 7.41 | 3.61× |
| Toggle exercise | 14.61 | 5.85 | 2.50× |
| Overview hover tooltip | 2.27 | 1.05 | 2.17× |
| Overview render | 20.78 | 10.09 | 2.06× |
| Week navigation | 14.89 | 7.80 | 1.91× |
| Week plan render | 12.21 | 9.25 | 1.32× |

## Why 10× was not reached

A 10× startup improvement from 470 ms means a **47 ms** startup budget. The
remaining startup trace is already ~117 ms of irreducible work at 4× throttle:

- Layout: 48.5 ms (mostly the first text shaping pass)
- React mount/render: 30.1 ms
- Module compile: 17.0 ms
- HTML parse: 15.5 ms
- Microtasks + module evaluation + style + paint: ~25 ms

Layout alone exceeds the entire 10× budget before any script runs. The primary
flow budget of ~66 ms is also unreachable because the benchmark itself contains
120 ms of fixed 30 ms settle pauses.

The interactions that were already cheap (week plan render at 12.21 ms) have
little headroom left: 9.25 ms at 4× throttle is ~2.3 ms of real time. The 1.32×
figure reflects that the baseline was already fast, not that the optimized path
is slow.

## Architectural attempt: reduced initial DOM and a pre-rendered shell

The remaining lever was to stop paying the full text-shaping and React-mount
cost at startup by shrinking what the first paint contains. This was evaluated
before writing code, because a DOM reduction can be simulated exactly by
removing regions from layout and re-measuring.

First, a harness floor: an almost-blank page (one text node, or the app's own
CSS with two nodes) measured with the same binding + double-`rAF` method and
4× throttling:

| Page | Ready (median of 6) | Task |
|---|---:|---:|
| One text node | **32.5 ms** | 17.6 ms |
| App CSS, two nodes | ~49 ms (round-trip measurement) | 18.2 ms |

A 10× startup from 470 ms is a **47 ms** budget, so a blank page already uses
~32.5 ms of it. That leaves ~14.5 ms for *all* app work, while parse (15.5 ms)
plus module compile (17.0 ms) alone exceed it.

Next, reduced initial DOM, measured by hiding regions of the real app:

| First paint contains | Layout |
|---|---:|
| Everything (current) | 55.3 ms |
| No week dashboard | 49.5 ms |
| No expanded day body | 43.4 ms |
| No day cards at all | 41.8 ms |
| No main content (header + nav only) | 30.9 ms |
| No header/nav/main | 4.8 ms |

Even removing every day card leaves ~42 ms of layout, and the 20 ms first-shape
event follows whichever block is laid out first (hiding one region just moves
the cost to the next), so it is a one-time shaping cost, not a property of a
particular card. A minimal page using the app's full CSS and fonts shapes in
0.07 ms, which rules out the font files and stylesheet as the cause.

Conclusion from the measurements: a pre-rendered shell would only move the
"ready" marker to the shell rather than the app's data, and a genuinely reduced
initial DOM bottoms out around 90–110 ms — a 4.3–5.2× improvement at best, still
far from 47 ms. Reaching 10× would require server-side rendering with the
authenticated week already in the HTML (a different architecture: server
runtime, cookie-based auth, hydration), not a change to the current client-only
SPA.

### SSR / prerendered first-paint prototype

To close the SSR question without committing to a new architecture, the exact
rendered initial DOM (256 nodes, ~21 kB, including the authenticated week and
`aria-label="Tuesday workout"`) was dumped from the running app and served as a
static HTML page with the production CSS and fonts and **no JavaScript** — the
best possible case for SSR (zero parse-of-modules, zero hydration).

Measured with 4× throttling and 6 runs:

| SSR prototype readiness condition | Median |
|---|---:|
| `load` + `document.fonts.ready` + double `rAF` | 48.7 ms (9.66×) |
| App's exact condition (selector exists + double `rAF`) | **32.4 ms (14.5×)** |
| Task time / layout at that point | 18.3 ms / 0.5 ms |

So server-rendered content can indeed clear the 47 ms floor for selector-ready,
because the browser paints the parsed HTML before any JS runs. But a shippable
SSR build is not reachable by optimization alone:

1. **Auth is client-only.** The session lives in `localStorage` (set by a page
   script); a server rendering the authenticated week needs cookie-based auth or
   an equivalent server-readable session, which also changes the benchmark
   harness and deployment (Node runtime, not static `vite preview`).
2. **Hydration is still paid.** The prototype's 32.4 ms has *zero* JS. A real
   SSR app must still compile/evaluate the same ~295 kB + 198 kB chunks and run
   `hydrateRoot`, and the interaction benchmarks click buttons immediately after
   selector-ready, which requires handlers to be attached.
3. **The app is not structured for SSR.** Data fetching lives in hooks/module
   caches keyed off `localStorage`, with no serialized initial-data handoff to a
   `hydrateRoot` client tree.

### Target redefinition — agreed 2026-12-22

By explicit sign-off, the 10× objective for this workload is closed as follows:

- **Not met:** no path within the current client-rendered SPA reaches 10×
  startup. A blank page consumes 32.5 ms of the 47 ms budget, and the remaining
  ~14.5 ms is less than HTML parse plus module compile.
- **Achieved and kept:** 3.85× startup (470.3 → 122.2 ms), 2.38× layout
  (113.4 → 47.6 ms), 2.25× end-to-end primary flow (665 → 295 ms), and 1.3×–5.0×
  on isolated interactions (library render 5.0×, library search 4.5×, picker
  search 4.0×, picker open/close 3.6×, toggle 2.5×).
- **10× ceiling measured, not shipped:** a static server-rendered snapshot of
  the full initial DOM reaches 32.4 ms selector-ready (14.5×) with zero JS. It is
  blocked because the session is localStorage-only, the app has no server
  runtime or `hydrateRoot` data handoff, and hydration plus interactivity would
  still need the same JS. Reopening 10× means an SSR architecture project, not
  further optimization of this app.

## Saved last-screen snapshot (24 Dec 2026, phase 1 of `docs/SSR_PLAN.md`)

The 32.4 ms result above came from painting HTML before any JavaScript runs.
The app now does that without a server, on repeat visits:

- After the planner's week view settles (and when the page is hidden or
  closed), a copy of its HTML is saved in localStorage for this user and day
  (`src/lib/screenSnapshot.ts`). Dialogs, menus, toasts, builders and notices
  are left out; the copy is capped at 300 kB.
- An inline script in `index.html` (`src/lib/snapshotBoot.ts`, injected by
  `vite.config.ts`) paints that copy before any module loads, only if it is the
  planner's current week, today's copy, the same signed-in user with an
  unexpired session, and no default mode would redirect. The copy is `inert`,
  so taps do nothing until React replaces it.
- With the copy on screen, `main.tsx` waits up to 1.5 s (instead of 120 ms) for
  the week's data before mounting, so React swaps the copy straight for the
  live week rather than a loading state.
- The copy is removed on sign-out. Turn it off on a device with
  `localStorage.trakio_snapshot_off = '1'`.
- The theme is now also applied by an inline script before first paint.

Trade-offs: the first visit of the day gets no benefit; for a moment the
screen shows the last saved state of this device (a tick made on another
device appears when the live week replaces it); taps during that moment do
nothing.

**Not measured yet.** Run `npm run bench` (see `scripts/bench/README.md`) and
record the results here. The gate in `docs/SSR_PLAN.md`: repeat-visit ready
≤ 47 ms, with interactive no later than with the snapshot off.

## Reproducing

```sh
npm run bench   # see scripts/bench/README.md
```

The startup measurement is restored in `scripts/bench/`. The primary-flow and
isolated-interaction scripts from 22 Dec were never committed and are not
included.
