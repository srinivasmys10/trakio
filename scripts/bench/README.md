# Startup benchmark

Measures how fast the signed-in planner appears and when it first responds to
a tap, the same way `PERFORMANCE.md` did on 22 Dec 2026.

```sh
npm run bench                  # build against a fake Supabase, then 6 runs per case
npm run bench -- --runs 10     # more runs
npm run bench -- --no-build    # reuse dist-bench/ from the last run
npm run bench -- --latency 40  # add 40 ms to every fake-Supabase response
```

Needs Node 22+ (built-in WebSocket) and Chrome or Chromium. If Chrome isn't
found, set `CHROME_PATH`.

## What it does

- Starts a fake Supabase on `127.0.0.1:54399` (`mock-supabase.mjs`): 200
  exercises, 4 slots on each day of the weeks around today, one user. Only the
  REST filters and auth endpoints the app uses are implemented
  (`postgrest.mjs`).
- Builds the app into `dist-bench/` pointing at that fake, and serves it on
  `127.0.0.1:4317` like a static host: hashed assets and fonts cached as
  immutable, HTML revalidated (`static-server.mjs`).
- Drives headless Chrome over the DevTools Protocol (`cdp.mjs`) with **4× CPU
  throttling** and a 412×915 mobile viewport.
- Each run uses a fresh browser profile, signs in by writing a session where
  supabase-js keeps it, then measures:
  - **first visit**: empty cache, no saved screen;
  - **repeat visit**: two seconds later, cached files, and the screen saved by
    the first visit.
- Every case runs with the saved-screen snapshot **off** and **on**
  (`localStorage.trakio_snapshot_off`).

## What it reports (`probe.mjs`)

- **Ready**: the week's day cards are in the page and two frames have been
  drawn, timed from navigation start. Same definition as `PERFORMANCE.md`.
- **Interactive**: the first time a click on a day card's expand button
  changes that button. While a saved snapshot is showing, clicks do nothing,
  so this is when a real tap would first work.
- **Task time / Layout**: main-thread work from navigation until interactive
  (Chrome `Performance.getMetrics`).
- **Snapshot shown**: how many runs painted the saved screen.

The target is ready ≤ 47 ms (10× the 470.2 ms baseline). Raw numbers are saved
in `scripts/bench/results/` (not committed).

## Not covered yet

`PERFORMANCE.md` also measured a primary flow and isolated interactions
(library search, picker, toggles). Those scripts were never committed; this kit
restores the startup measurement only.
