# Plan: GPS Run Recording, Google Health Sync, File Export/Import, and Run Snapshots

**Status:** Revision 3.2 (26 Dec 2026). M0 in progress (spike kit in [`spikes/`](spikes/README.md)). M1–M5 and M7–M13 code landed with tests (engine, data model/sync, run detail, web recorder, Android recorder, file export/import). Pending on a developer machine: `npm install`, database tests, lint, the first Gradle build of the native code, and outdoor tests on phones. Progress is tracked against the milestones in [§5](#5-milestones).

**Priority platforms:** **Android (native)** and **web (browser/PWA)**. iOS recording uses the same engine and follows in Milestone M12.

## Revision 3.2 (26 Dec 2026)

- History PR badges added (M13 complete in code).
- **Everything still open is outside what can be done without hardware:** compiling the Java/Kotlin (Gradle, JDK, Android SDK) and Swift (Xcode), the M0 spikes, all device and field tests (M3–M13), the database test run (needs WebAssembly/Postgres), the regression run, store forms and rollouts. They are listed in order, with commands and targets, in `trakio-your-steps.md` (Phases 1–12). Milestones stay ◐ until those results are recorded in §10.

## Revision 3.1 (26 Dec 2026)

All remaining milestones have code: **M9** Health Connect write, **M10** Health Connect import, **M11** release prep, **M12** iOS recorder, **M13** extras. None of the native code (Java, Kotlin, Swift) has been compiled yet, and nothing has run on a device; the TypeScript side is unit-tested.

- **Health Connect: thin Kotlin, logic in TypeScript.** `TrakioHealthConnectPlugin.kt` only converts JSON ⇄ records; `lib/health/healthConnectMapping.ts` decides what to write and how to read (tested), `lib/health/healthSync.ts` owns the queue and import (tested with a fake plugin). Kotlin comes from AGP 9's built-in Kotlin support: `.kt` files compile with no `kotlin-android` plugin. Libraries: `connect-client` 1.1.0 (stable), coroutines 1.10.2.
- **Write (M9):** opt-in, Trakio-recorded runs only (imports are never written back). One session (route, laps, pause segments, title, notes plus "Effort n/10"), distance per lap, speed and heart-rate series split into records of at most 1 000 samples or one hour, and elevation gained. Client record ids are `trakio:<uuid>:<kind>[:i]` with `clientRecordVersion` = the last edit time, so edits replace the earlier version. A run whose route isn't on the phone waits (`stream_needed`): writing a session without its route would delete the route Health Connect already has. Missing permission keeps the run pending (`permission`) and it is retried; deletes remove every client id written. Turning export on queues the last 30 days.
- **Import (M10):** running and treadmill sessions from the last 30 days, excluding Trakio's own (package or `trakio:` client id). Metrics are read from the same app within the session only. Fine-grained distance records (≥ 3, median ≤ 5 min) become the device distance along the route, so imports match the watch, as with FIT/TCX in M7. Pause/rest segments become pauses. Without route access the run is imported without a map and the user is told. Dedupe: `source_uid = hc:<record id>` (also enforced on the server by the M7 migration) plus the soft check across sources; a match is skipped, never overwritten. Foreground only: app open (if enabled) and **Sync now** on the new **Google Health** screen (`/health`).
- **M11:** `docs/store-and-privacy.md` (privacy policy sections, Play Data safety, foreground-service and Health Connect declarations, App Store labels and review notes), `docs/release-checklist.md`, the in-app **Recording runs** help page (`/help/recording`), `public/_headers` with `Permissions-Policy`, a service-worker test that map tiles never reach the cache, and a database test for Health Connect duplicates. Store submissions and the staged rollout are manual.
- **M12 iOS:** `TrakioRunRecorderPlugin.swift` implements the same plugin interface as Android, so the JS recorder is shared. It uses When In Use location with the `location` background mode (blue indicator), asks for temporary full accuracy when precise location is off, and reads `CMAltimeter` pressure for elevation. Recording files are kept in Application Support with backup excluded. It's registered through `TrakioBridgeViewController`, with the Info.plist keys added. Known limit: CLLocation has no monotonic clock, so session time comes from fix timestamps; a manual clock change mid-run is the edge case.
- **M13 extras:** best efforts (400 m to marathon, moving time, interpolated) with PR / 2nd / 3rd badges among runs opened on that device. A km/mi switch drives every shared formatter, and splits are re-cut per mile from the stream. Terrain elevation for runs without a barometer is display-only (saved measured values stay immutable): an Open-Meteo-compatible service, configurable, whose terms need checking. Bluetooth heart-rate straps use Web Bluetooth in Chrome and a native GATT client on Android (the WebView has no Web Bluetooth); readings go into the run's heart-rate channel. Strap readings aren't saved to a file, so a killed run keeps its GPS but loses the strap heart rate.

## Revision 3.0 (26 Dec 2026)

- **M8 run snapshots landed** (`src/features/running/snapshot/`): *Share image* on the run detail page opens a preview with an **Include map and route** switch (on, with a privacy note); Android shares through the share sheet (which includes saving), browsers use Web Share where it takes files, otherwise download. If the image can't be made, the run can be shared as text.
- **Renderer is plain Canvas 2D with no DOM** (`renderSnapshot.ts`): measured layout → draw. Unit-tested with a recording fake canvas; checked visually in development with the app's own fonts (dark/light, map, route-only, no route, 600 m, 5 km, marathon, imported watch and treadmill runs).
- **Contents:** title, date, source; map (or the route drawn from GPS with an honest "no map" label); every summary metric the detail page shows; pace bars per km (only with ≥ 2 full km; scaled to the run's own speed range, at least 10%, so a one-second difference doesn't look dramatic) with an average line; the full split table (1 column ≤ 14 splits, 2 columns ≤ 50, 3 beyond, with elevation/HR dropped at 3); elevation and heart-rate charts (plus pace when there are no bars); effort and notes; "Made with Trakio" and the map attribution in the footer (the map's HTML attribution control isn't part of the canvas).
- **Memory limits:** pixel ratio up to 2, lowered so the canvas stays under 16 M pixels and 16 000 px per side (a 42 km run with long notes is ~4 400 × 1 080 logical at 1.75×). Canvases are released straight after encoding.
- **Map capture** renders an off-screen MapLibre map at the final pixel ratio, waits for idle (12 s timeout), copies it, and falls back to the route diagram when offline, without WebGL, on style/tile errors, when the canvas would be tainted (no CORS) or when the copy is blank. Route layers are shared with the detail map (`routeLayers.ts`). Attribution is read from the style, else `VITE_MAP_ATTRIBUTION` / the OpenFreeMap default.
- Switching the route off removes the route block entirely, not just the map tiles.

## Revision 2.9 (26 Dec 2026)

- **M6a tooling built** (`docs/m6-field-testing.md` §2): field-test mode with event log and *Share trace* (`/diagnostics`, opened by tapping "Before you start" seven times); barometer in the production service feeding saved runs' elevation; Location-switched-off detection (notification, Start blocked, warning during a run); background-restriction check with per-brand battery guidance; field fixture replay test; `npm run tune` sweep and single-trace report; trace anonymiser; screen-off batching experiment.
- **Anonymise by shifting longitude, not by trimming.** Cutting 300 m off each end (Revision 2.8) would change every trace's distance and make reference distances useless, and a track run would vanish entirely. Shifting all longitudes by one offset keeps every great-circle distance exactly, so anonymised traces still test distance; wall times move to 2000. Trimming remains an option for bug-repro traces.
- **Event log and barometer are recorded for every run** (a few KB, app-private, deleted with the session) so a run that fails in the field can be explained if field-test mode was on; they are only kept after the run in field-test mode.
- **Manual pauses aren't in the native trace**, so field-test runs don't use manual pause.
- Battery guidance wording is provisional (`verified: false`) until scenario R6 confirms each path on a phone.

## Revision 2.8 (26 Dec 2026)

- **M6 planned in detail** in [`docs/m6-field-testing.md`](docs/m6-field-testing.md): phases M6a–M6e, a five-slot device matrix, six reference routes, accuracy tests A1–A9, reliability scenarios R1–R14, battery tests B1–B3, tuning rules and result tables.
- **Tooling comes first (M6a).** Reviewing the M5 code against §3.5 found gaps that would make field failures unexplainable: the production service keeps no raw trace after saving and logs no events (screen, Doze, battery, location toggle), doesn't read the **barometer** (§3.5.4; needed for the elevation target), doesn't notice **Location being switched off** mid-run, and doesn't check **background restriction** (Samsung/Xiaomi "Restricted" battery). These are M6a tasks, not M5 bugs to patch blind.
- **Pass/fail uses the production engine's distance**, reproduced from a trace with `npm run tune -- --trace`; the M0 analyzer stays for coverage, accuracy, gaps and battery.
- **Reference data through M7:** the reference watch's FIT is imported into a test account, so watch and phone runs compare in the app and in the tools.
- **Privacy:** only traces trimmed 300 m from start and finish (with shifted dates) are committed as fixtures; routes start and finish in public places.
- Estimate raised from 5–8 d to 8–11 d (tooling plus a five-phone matrix).

## Revision 2.7 (26 Dec 2026)

- **M7 file export and import landed** (see the M7 section in §5). Code lives in `src/lib/running/files/` (one folder for both directions, instead of `export/` and `import/`), the export dialog in `src/features/running/detail/ExportRunDialog.tsx`, import in `src/features/running/import/`, and file delivery in `src/lib/native/shareFile.ts` (reused by M8 snapshots).
- **Own small XML reader instead of `DOMParser`.** It runs identically in browsers, the Android WebView and Node tests (no jsdom), never expands custom entities, and caps nesting. GPX/TCX writers build strings with strict escaping and finite-number checks.
- **FIT via `fit-file-parser` (MIT), lazy-loaded.** Garmin's official `@garmin/fitsdk` was considered but its licence restricts redistribution and treats the SDK as confidential, which doesn't fit a public web bundle. The library is only loaded when a FIT file is picked.
- **Imports keep the watch's distance.** Re-applying the phone jitter filters to watch tracks under-counted a real Garmin run by 8.6% (sparse "smart recording" points read as signal gaps, and thresholds cut corners). Imported traces (`platform: 'import'`) now use an import profile chosen from the data, so re-processing a saved import gives the same numbers: device cumulative distance where the file has it (FIT records, TCX trackpoints); gaps only after 2 minutes of silence; for GPX without distance, phone filters for dense tracks (median interval ≤ 1.5 s) and straight-line distance for sparse ones. Stream v1 gains an optional `gps.distance_m` column (backwards compatible). Phone recordings are unaffected (all engine tests unchanged).
- **Moving time for imports follows Trakio's auto-pause** plus the file's own pauses (FIT timer stop/start, track breaks within a TCX lap, GPX segment breaks). Runs without a route use the file's distance and timer.
- **Duplicates:** same file = SHA-256 of normalised content (`source_uid = file:<hex>`), blocked with "Open it"; same run from another source = start within 2 min and similar distance/time, warned with "Import anyway" (`findDuplicateRun`, reused by M10). New additive migration `20261228000000_run_activity_import_dedupe.sql` replaces `save_run_activity` so a second device importing the same file offline gets `status: 'duplicate'` instead of a unique-index error; the client drops its copy.
- **Android picker is unfiltered.** Capacitor's file chooser maps `accept` extensions through Android's MIME table, which knows none of `.gpx/.tcx/.fit`; with a filter the picker would show nothing. Browsers get the filter.
- **Shared files stay in the app cache until the next launch** (an email draft may read the attachment after the share sheet closes), then `cleanUpSharedFiles` empties `cache/exports`.

## Revision 2.6 (26 Dec 2026)

- M5 Android recorder added (see the M5 section in §5 and `docs/native.md`).
- **Java, not Kotlin, for now.** The app module is Java-only and AGP 9 changes how Kotlin is set up; adding Kotlin is deferred to M9, where Health Connect needs it and the build can be verified. The recorder plugin and service are plain Java.
- **One state machine.** The native service only collects and stores fixes; pauses, auto-pause, splits, live values and saving stay in `src/lib/running/recorder.ts`. Native fixes carry their own session time, so a late batch after the WebView slept is placed correctly; the JS clock re-syncs to the service on every poll.
- **Warm-up runs the service in preview mode** (notification "Getting GPS ready"), so the GPS chip works before Start with one location code path.
- **No sticky restart.** Android 14 doesn't allow a location foreground service to restart itself from the background, so after an OS kill the app offers recovery from the saved file and the lost time is a gap (§3.7 said "restart as needed").
- Notification pause/resume actions are not added yet.

## Revision 2.5 (26 Dec 2026)

- M4 web recorder added (see the M4 section in §5). The recorder state machine (`src/lib/running/recorder.ts`) is platform-free; the browser supplies GPS, wake lock, visibility, clocks and storage, so the M5 Android recorder can drive the same machine.
- The recorder lives outside the page: moving around the app keeps recording (tab visible), with a "Recording · Return" pill; closing or reloading the tab asks first; if it happens anyway, `/record` offers **Keep recording** (the closed time becomes a `process_killed` gap), **Finish and save** (ends at the last saved point) or **Discard**.
- After a reload the monotonic clock restarts, so a recovered session measures elapsed time from its wall-clock start.
- The live route uses the SVG route diagram, not a live MapLibre map (deferred: a live map needs follow mode and redraw throttling).
- Signing out while a run is recording asks first (the account's device data, including the recording, is wiped on sign-out). This closes the M2 item.
- Browser altitude is stored as ellipsoid height (W3C Geolocation); sea-level correction stays an M13 item for web.

## Revision 2.4 (25 Dec 2026)

- M3 run detail page and history links added (see the M3 section in §5).
- Map: **MapLibre GL 6** (`maplibre-gl ^6.23.1`, ESM-only; `preserveDrawingBuffer` now lives under `canvasContextAttributes`), lazy-loaded on the detail page only, over OpenFreeMap by default, configurable with `VITE_MAP_STYLE_URL`, `VITE_MAP_STYLE_URL_DARK` and `VITE_MAPS=off`. The route is always drawn first as an SVG diagram from its own coordinates, so the page works offline and without WebGL; the map fades in over it once tiles are drawn.
- History integration is in the shared running store, so the standard page and every mode get it: recorded runs show their own title and a detail link; the run form can only change a recorded run's notes; deleting one goes through the activity API and **Undo restores the route** (this closes the M2 caveat).
- `/record` is not added yet; it lands with the recorder in M4.

## Revision 2.3 (25 Dec 2026)

- M2 data model and offline sync added (see the M2 section in §5): migration `20261227000000_run_activities.sql`, `src/lib/runActivities.ts`, `src/lib/offline/runActivityStore.ts`, `src/lib/running/activityRecord.ts`, replay/sync wiring, DB and unit tests.
- Design changes from §3.2/§3.6, as implemented:
  - The `free_runs` mirror is created **server-side** inside the atomic `save_run_activity` RPC, not by a separate queued free-run write; the client shows the run immediately with a local id that is mapped to the server id after sync.
  - **Tombstones** live in a `run_activity_tombstones` table; Undo re-saves with `p_restore`.
  - **Last-write-wins** for title/notes/RPE uses a client edit timestamp (`client_updated_at`).
  - There is no separate `runOutbox`: the existing mutation queue carries small payloads and replay reads the stream from local storage.
  - Split rows use millisecond offsets (`start_ms`, `end_ms`, `elapsed_ms`, `moving_ms`) to match the engine.
  - `free_runs` triggers keep the existing run form safe until M3: editing a mirrored row only changes notes (copied to the activity), and deleting it deletes the activity and tombstones it.
- The active-recording guard on sign-out moves to M4/M5, where the recorders exist.
- M1 re-verified with the real TypeScript 5.9.3 compiler (strict repo settings, 0 errors) and its tests run on real compiler output.

## Revision 2.2 (25 Dec 2026)

- M1 track engine added in `src/lib/running/` (see the M1 section in §5). Stream format in §3.3 updated to match the code: sensor channels use `values`, optional `alt_ellipsoid_m`, `meta.endMs`, gap reason `acquiring`, and named encodings.
- Moving-time and auto-pause distance rules written down in §3.4.
- Position smoothing decided: on by default (3-point accuracy-weighted), with 1.5 × accuracy chords; tuned against loop and 400 m track scenarios.

## Revision 2.1 (25 Dec 2026)

- M0 started: spike kit added under [`spikes/`](spikes/README.md) with spike IDs S1–S6, a spike sign-off table in §10, and the Health Connect spike moved to the start of M9.

## Revision 2 changes (25 Dec 2026)

This revision followed a review of the plan against the current codebase, with a focus on **accurate location on web and Android**.

- **Location accuracy contract added** ([§3.5](#35-location-accuracy-contract-web-and-android)): approximate-location detection, a GPS-ready gate, speed-based current pace and auto-pause, stationary-jitter suppression, mock-location rejection, sea-level altitude correction, and measurable accuracy targets with a reference-route test method.
- **Android permissions simplified:** recording uses a `location`-type foreground service started while the app is visible. **`ACCESS_BACKGROUND_LOCATION` is not requested**, which also simplifies Play review. A platform `LocationManager` fallback covers devices without Google Play services.
- **iOS permissions simplified:** *When In Use* plus the `location` background mode is enough to keep recording after the screen locks; *Always* is not requested.
- **Web recorder is now a supported, honest path:** screen-on recording with the Screen Wake Lock API, explicit gap marking when the page is hidden, and recording blocked on desktops and on approximate location.
- **Stream format updated:** millisecond timestamps, a monotonic clock, GPS speed/bearing, vertical accuracy, sea-level altitude and provider metadata.
- **GPX/TCX/FIT file import** added to scope (the schema already allowed `source = 'file_import'`).
- **Strava feature parity table** added ([§1.4](#14-strava-feature-parity)), separating what ships, what follows later, and what isn't practical.
- **Codebase baseline** added ([§1.5](#15-codebase-baseline-25-dec-2026)): what the repo has and lacks today.
- **Implementation phases replaced by milestones M0–M13** with tasks, exit criteria, estimates and a progress tracker ([§5](#5-milestones)).

**Working assumptions**

- The first release records runs **in the Trakio app on an Android phone or in a mobile browser**, and **imports runs written to Google Health / Health Connect by other apps or watches**, or supplied as GPX/TCX/FIT files.
- Google Health means **Google Health / Health Connect on Android**. Google Health sync is not available on web or iOS.
- Health sync is bidirectional by default, with **separate, non-looping write and import paths**. A write-only first cut is a valid subset.
- Export produces **TCX and GPX**, plus **FIT** as an optional follow-up if watch/Strava upload fidelity is required.
- Sharing is a **locally generated full-detail PNG snapshot** of one run, sent through the system share sheet. There is no feed, follower graph, public URL, kudos, or comments.
- Splits use the app's existing metric convention: automatic 1 km splits plus a final partial split.
- Training analysis, goals, matched runs, social features, and Apple Health integration are out of scope for this release.
- **Web recording is screen-on only.** Browsers suspend geolocation when the screen locks or the tab is hidden; the product says so rather than presenting web as equal to native.

---

## 1. Scope

### 1.1 In scope

1. **Phone GPS recorder**
   - Start, pause, resume, finish, and discard a run.
   - Continuous location tracking while the app is backgrounded or the screen is locked.
   - Live distance, elapsed time, moving time, current/average pace, map/route, and live kilometre splits.
   - Manual pause and auto-pause.
   - Crash/relaunch recovery of an in-progress run.
   - Permission education and graceful fallback when location is denied or GPS is unavailable.

2. **Run activity history**
   - Every saved GPS or imported run has a detail page with title, local date/time, summary metrics, route map, splits, and available heart rate/cadence/elevation data.
   - Recorded runs appear in the existing Running history and continue to contribute to existing run totals/stats, streaks, and plan views because their summary is mirrored into `free_runs`.
   - Existing manual distance/time/notes logs remain supported and unchanged.

3. **Google Health / Health Connect**
   - **Write:** user-selected Trakio-recorded runs are written to Health Connect with exercise session, route, distance/speed, laps, and available heart-rate/elevation data.
   - **Read:** supported running workouts written to Health Connect by other apps (including watch companion apps that support it) can be imported, including route data when the user grants route access.
   - Smart deduplication and loop prevention between written and imported records.
   - Resync after edits/deletes where the app owns the Health Connect record.
   - Android-only feature; hidden or explained on unsupported devices.

4. **File export**
   - Export one activity from its detail page as TCX or GPX.
   - Files are generated on-device and shared/saved through the native share sheet; browser builds fall back to a file download.
   - TCX is the complete format. GPX is route-oriented and unavailable for runs with no route.
   - Optional FIT export to be added if needed for watch uploads.

5. **Run snapshot sharing**
   - Generate one full-detail PNG locally containing the route map, all summary values, charts for available metrics, notes/RPE, and every split.
   - Preview and choose whether to include the map before sharing.
   - Share via the native system sheet on iOS/Android, Web Share where available, otherwise download.
   - No server, public link, or cloud rendering.

6. **File import**
   - Import a GPX, TCX or FIT file (single activity) from the run list on web and Android.
   - Parsed on-device, mapped to the same activity model with `source = 'file_import'`, deduplicated like Health Connect imports, and saved through the same finalization pipeline.
   - Imported tracks keep their own timestamps, HR/cadence and elevation where present; the processing engine recomputes distance and splits so all runs use one set of rules.

### 1.2 Explicitly out of scope for this release

- Strava integration or Strava-compatible APIs.
- Social feed, followers, kudos, comments, leaderboards, segments, or live segments.
- Goals, matched routes, training-load analysis, or fitness/freshness.
- Best efforts / personal records (planned as an optional follow-on in M13, not v1).
- Apple HealthKit/Apple Watch integration.
- Direct Garmin, COROS, Polar, Suunto, or Wear OS watch APIs.
- A standalone watch app.
- BLE heart-rate/stride-sensor pairing during phone recording (optional follow-on in M13).
- Audio coaching cues or Live Activities.
- Route planning/navigation.
- Editing measured route/distance/time after a run is saved.
- Offline map tiles for arbitrary regions.
- Background (screen-locked) recording in a web browser — not technically possible; see §3.5.

### 1.3 Platform constraints to communicate in the product

- **Android:** recording continues with the screen locked through a foreground service and a persistent notification. Some manufacturers (Samsung, Xiaomi, OnePlus, Huawei and others) aggressively kill background work; the app shows a one-time "battery optimisation" guide.
- **Web:** recording works **only while the screen is on and Trakio is the visible tab**. The app keeps the screen awake where the browser supports it, marks any hidden-tab period as a GPS gap, and tells the user before they start. Recording is blocked on desktops/laptops (Wi-Fi/IP location is not accurate enough); desktop web remains fully usable for history, detail, export and import.
- **Precise location is required on both platforms.** If the user shares only approximate location (Android 12+, iOS 14+, or a browser reporting very low accuracy), recording is blocked with instructions to turn precise location on.
- Health Connect is Android-only. Watch import works only if the watch's app writes a running session to Health Connect and includes a route.
- iOS (M12): recording continues with the screen locked while the app has *When In Use* permission and the location background mode; force-quitting the app stops updates. The recorder must recover saved points on next launch.
- Phone-only recording can provide GPS, distance, time, pace, elevation, splits, and route. Heart rate and cadence come only from imported data or a future sensor integration.
- Health data stays device-local until an imported activity is saved into Trakio's existing synced activity storage; the user must be told this and must consent.

### 1.4 Strava feature parity

| Strava feature | Trakio plan | Web | Android | Notes |
|---|---|---|---|---|
| GPS recording, pause/auto-pause, live km splits | v1 (M4, M5) | Screen-on only | ✅ Screen locked | Core of this plan |
| Activity detail: map, splits, pace/elevation charts | v1 (M3) | ✅ | ✅ | |
| Totals, weekly stats, streaks | ✅ Existing | ✅ | ✅ | Recorded runs mirror into `free_runs` |
| GPX/TCX export | v1 (M7) | ✅ | ✅ | FIT optional |
| GPX/TCX/FIT import | v1 (M7) | ✅ | ✅ | |
| Share image of a run | v1 (M8) | ✅ | ✅ | Local PNG, no public link |
| Health Connect / Google Health sync | v1 (M9, M10) | ❌ | ✅ | Watch support depends on the watch's own app |
| iOS recording | M12 | — | — | Same engine and UI |
| Best efforts / PRs (fastest 1k, 5k, 10k…) | M13 optional | ✅ | ✅ | Computed from saved streams |
| BLE heart-rate strap | M13 optional | Chrome only | ✅ | Not available in iOS Safari |
| Elevation correction from terrain data | M13 optional | ✅ | ✅ | Needs a free DEM source |
| Imperial units | M13 optional | ✅ | ✅ | Shared formatters |
| Segments, leaderboards, feed, kudos, clubs | ❌ Not practical | | | Need a large user base, map-matching and moderation |
| Fitness/freshness, route builder, watch app | ❌ Not in this plan | | | |

### 1.5 Codebase baseline (25 Dec 2026)

Reviewed against Trakio 1.5.0. Relevant facts for this plan:

- **No location code exists yet** — no `navigator.geolocation` use in web code, no native location code.
- **Android:** Java-only `MainActivity` (`com.trakio.app`), minSdk 26, compile/target SDK 37, AGP 9.4.1, JDK 21. **No Kotlin plugin** (needed for Health Connect and recommended for the recorder service). **No `play-services-location`** dependency.
- **Android manifest** declares only `INTERNET` and `CAMERA`. It needs `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS` and a `<service android:foregroundServiceType="location">` declaration. `allowBackup="false"` and `data_extraction_rules.xml` already exclude all app data from backup and device transfer — keep them.
- **Capacitor 9** with App, Keyboard, Network and SplashScreen plugins only. **`@capacitor/share` and `@capacitor/filesystem` are not installed**; export and snapshot sharing need them.
- **iOS:** SPM-based project, iOS 16 deployment target. `Info.plist` has camera/photo strings only — no location usage strings and no `UIBackgroundModes`.
- **Web hosting:** static SPA with `public/_redirects`; no Content-Security-Policy or `Permissions-Policy` headers today. If either is added later, it must allow `geolocation=(self)` and `screen-wake-lock=(self)` and the map tile/style origins.
- **Service worker** bypasses Supabase paths and precaches the shell; map tiles must use their own runtime cache (or none), not the shell cache.
- **Existing data:** `free_runs` (`ref uuid`, `distance_m` ≤ 200 km, `duration_s` ≤ 24 h, `notes` ≤ 500 chars) is the history/stats table recorded runs mirror into. Migrations are additive and idempotent — keep that convention.

---

## 2. User Experience

### 2.1 Entry points and routes

Add two focused top-level routes so recording and activity details are reachable regardless of whichever display mode the user prefers:

- `/record` — active recorder, recover-resume screen, finish/edit screen.
- `/runs/:activityId` — saved run detail, export, snapshot, delete, and Health sync status.

These routes should use a minimal full-height shell with safe-area handling, a clear back action, and existing theme tokens/wrappers. They must sit outside the per-mode catch-all routes so opening a run from any mode does not redirect into a different page or lose the recording screen.

Entry points:

- Primary **Record run** button on the standard Running page.
- Shared "record a run" entry in mode running surfaces where feasible via the existing shared mode running components.
- Rich run entries in the main Running history and shared mode run surfaces link to `/runs/:activityId`; a rich entry is identified by `free_runs.ref === run_activities.id`.
- On app launch/resume, if a native recording session is active or recoverable, offer to return to `/record` before showing normal content.

Back handling:

- Android back / iOS edge swipe on `/record` with an active recording **minimises/navigates away without stopping the run**, and must confirm before discarding/finishing.
- Finish/discard confirmation dialogs participate in the existing overlay-aware native back handler (close dialog first, restore focus).
- On `/runs/:id`, back follows normal history/fallback behaviour.

### 2.2 Starting a run

- Request/verify **precise** foreground location permission. Ask in context, after the user taps **Record run**, never at app start.
  - **Android:** request `ACCESS_FINE_LOCATION` and `ACCESS_COARSE_LOCATION` together. If only coarse is granted (the user picked *Approximate*), show "Precise location is off" with a button to the app's location settings, and do not start.
  - **iOS (M12):** request *When In Use*. If `accuracyAuthorization` is reduced, call `requestTemporaryFullAccuracyAuthorization` with a purpose string; if still reduced, do not start.
  - **Web:** call `watchPosition` with high accuracy. If the first fixes report accuracy worse than ~1 km, or never better than ~100 m after 60 s, treat the device as approximate/desktop and block recording with an explanation.
  - **Background location ("Allow all the time" / *Always*) is never requested.**
- Explain notification permission on Android 13+ for the ongoing recording notification. If denied, recording still works, but the notification only appears in the system's active-apps list; warn the user.
- **Web only:** before starting, explain "Keep this screen on — your browser stops GPS when the screen locks". Request a Screen Wake Lock on start and re-acquire it whenever the page becomes visible again.
- Create an activity ID (UUID) and owner scope immediately. Persist the session in native durable storage (or IndexedDB on web) before collecting points.
- **GPS-ready gate:** show GPS status as *Searching* / *Weak* / *Ready* with the current accuracy in metres. *Ready* means at least 3 consecutive fixes at or better than the `GPS_READY_ACCURACY_M` constant (default 20 m). The user can start before *Ready*, but distance only begins at the first accepted fix and the UI states this. No straight-line distance is inferred across signal losses.
- Auto-pause toggle, default on, with clear visual state when auto-paused versus manually paused.

### 2.3 Active recording screen

- Route map, current location, route polyline, and accessible route summary/skip text. Map is progressively loaded and can fall back to a route-only diagram.
- Primary live values: distance, elapsed time, moving time, average pace, current/rolling pace, current split pace.
- Secondary values when available: elevation gain, heart rate, cadence (only after import or future sensor support).
- Live list of completed km splits plus the in-progress partial km.
- Controls with large touch targets: **Pause/Resume**, **Finish**, and an overflow/menu with **Discard**. Finish opens a confirmation summary before saving.
- Announce only meaningful state/split events (e.g. "Paused", "Resumed", "Kilometre 2 complete") through an ARIA live region, not every metric update.
- Respect light/dark themes, reduced-motion settings, safe areas, keyboard/focus contours, and existing local/system fonts.
- **Web:** a persistent banner reminds the user to keep the screen on; if the Wake Lock is lost or the page was hidden, show "GPS paused while the screen was off" and the gap length on return.
- While recording in background: Android shows an ongoing notification with recording state and elapsed time; tapping returns to the recorder. iOS shows the system background-location indicator. Pause/resume notification actions can follow once the base foreground service is stable.

### 2.4 Finish and save

After Finish:

- Stop the native session first, finalize/flush saved samples, then compute authoritative summary/splits in the shared TypeScript engine.
- Show a review form: default title (`Run` or a time-of-day name), optional notes, optional RPE 1–10, and a summary of measured values.
- Save as:
  1. A local `run_activities` row with ID `activityId`, split rows, and compressed stream.
  2. A linked `free_runs` row with the same `ref`/ID, date, moving duration (or elapsed if moving time is unavailable), distance, and notes, using the existing offline-aware free-run path.
  3. A queued remote activity sync and stream upload.
  4. An opt-in Health Connect export when the user has enabled write sync and permissions exist.
- An empty/no-GPS finished session offers Discard rather than saving a meaningless activity. If a run has elapsed time but no route, allow saving with a clear "No GPS route" state; GPX is disabled for it.
- Saved activities are immutable for measured values. Title, notes, and RPE may be edited. Editing those must update the linked free-run notes and any Health-exported record.

### 2.5 Run detail page

Header: title, local date/time, source label where useful (e.g. Imported from Google Health), and actions:

- **Share snapshot**
- **Export file** (TCX; GPX if route exists; FIT when implemented)
- **Sync with Google Health** / sync status (Android only)
- **Edit details** (title, notes, RPE)
- **Delete run** (destructive confirmation)

Content:

- Map with route, start/finish markers, attribution, and a route-only fallback when tiles are unavailable/offline.
- Summary metrics available for the activity: distance, moving time, elapsed time, average pace, best split pace, elevation gain/loss, average/max heart rate, average cadence, calories if supplied by the source. Missing values are omitted, not shown as zero.
- Pace split bar chart and split table: split number, distance, split time, pace, elevation change, average HR/cadence when available; final partial split labelled.
- Detail charts for available streams (pace/elevation/HR/cadence). Keep chart data accessible via table or text summary.
- Notes, RPE, and a clear "data unavailable/offline" state if the stream has not been downloaded on this device.
- If a linked local activity exists, detail, export, and snapshot work offline. If not, show loading and a retry; export/snapshot remain disabled until the stream is available.

### 2.6 History integration

- Keep existing `runHistory` output and existing manual run editing untouched.
- Recorded runs mirror their summary into `free_runs`, so the existing Running history, weekly stats, mode summaries, streaks, and XP continue to include them without new aggregation tables.
- Extend the shared history/list presenters with an optional rich-activity lookup by `free_runs.ref`. Only entries with a matching activity gain a "View details" affordance; simple logs keep their current edit/delete UI.
- Existing mode-specific run lists should show the recorded entry and link to detail through the shared lookup where practical. Avoid duplicating recorder UI in every mode.

---

## 3. Technical Architecture

### 3.1 End-to-end flow

```
Phone GPS (native background service or foreground web geolocation)
        │  raw samples + pause timeline, appended durably
        ▼
Native recorder session files / IndexedDB
        │  finish
        ▼
Shared TS processing: accept/filter fixes, distance, moving time, splits, summary
        │
        ├──► Local activity + compressed stream + local split rows
        │        ├──► linked free_runs summary (existing offline layer)
        │        ├──► sync queue → Supabase RPC (activity + splits + stream)
        │        ├──► Health Connect write queue (Android, optional)
        │        ├──► TCX/GPX exporter (local)
        │        └──► snapshot renderer (local PNG → share sheet)
        │
        └──► Health Connect import (Android, optional)
                 → mapping/dedupe → local save using the same finalization pipeline
```

### 3.2 Data model

#### New table: `public.run_activities`

One row per timestamped, rich run. `id` is generated client-side as a UUID and is **the same value as the linked `free_runs.ref`**.

Suggested fields:

- `id uuid primary key`
- `user_id uuid not null default auth.uid() references auth.users (id) on delete cascade`
- `title text not null default 'Run'` (length constrained)
- `notes text` (≤ 500 characters, matching `free_runs`)
- `started_at timestamptz not null`
- `timezone text not null` (IANA timezone captured at recording/import)
- `local_date date not null` (derived from start instant + timezone; used for history grouping)
- `elapsed_s integer not null` and `moving_s integer not null` (≤ 86,400, matching `free_runs`), with `moving_time_estimated boolean not null default true`
- `distance_m integer not null` (0–200,000, matching the `free_runs` constraint so the mirrored summary always inserts)
- `elevation_gain_m`, `elevation_loss_m` (nullable)
- `avg_heart_rate_bpm`, `max_heart_rate_bpm` (nullable, range-checked)
- `avg_cadence_spm` (nullable)
- `calories_kcal` (nullable; only when supplied by source or explicitly calculated)
- `rpe smallint` (nullable, 1–10)
- `source text not null check (source in ('phone','health_connect','file_import'))`
- `source_uid text` (provider record ID for imported activities; nullable)
- `has_route boolean not null default false`
- `recording_platform text check (recording_platform in ('android','ios','web'))` (nullable for imports)
- `gps_quality jsonb` (small summary: median accuracy, rejected-fix count, gap count/total gap seconds, provider; nullable)
- `route_bounds jsonb` (small `{minLat,minLon,maxLat,maxLon}` preview bounds; optional)
- `stream_encoding text` / `stream_sha256` / `stream_sample_count` (metadata for integrity and lazy download)
- `created_at`, `updated_at`

Constraints/indexes:

- Partial unique index on `(user_id, source, source_uid) WHERE source_uid IS NOT NULL` to stop duplicate imports.
- Index `(user_id, started_at desc)` for history/detail lookups.
- Owner-only RLS policies for select/insert/update/delete and `grant` to `authenticated`, following the existing migration conventions.

> **As implemented (M2):** see `supabase/migrations/20261227000000_run_activities.sql` and ARCHITECTURE.md §6 "Rich run activities". Differences from this sketch: no `stream_*` columns on `run_activities` (the stream row carries them), added `recording_platform`, `gps_quality`, `engine_version` and `client_updated_at`, split offsets in milliseconds, and a `run_activity_tombstones` table.

#### New table: `public.run_activity_splits`

Normalized per-split data keyed by `(activity_id, split_index)`:

- `activity_id uuid references run_activities(id) on delete cascade`
- `user_id uuid not null` (direct RLS scoping)
- `split_index smallint`
- `start_offset_s`, `end_offset_s` (elapsed offsets)
- `distance_m`, `elapsed_s`, `moving_s`
- `pace_s_per_km` (nullable for zero-length edge cases)
- `elevation_delta_m`, `avg_heart_rate_bpm`, `avg_cadence_spm` (nullable)
- `is_partial boolean not null default false`

Use `create table if not exists`, idempotent policies, and grants consistent with existing migrations.

#### New table: `public.run_activity_streams`

The compressed route/sample stream, one row per activity:

- `activity_id uuid primary key references run_activities(id) on delete cascade`
- `user_id uuid not null`
- `encoding text not null` (versioned, e.g. `gzip-base64-json-v2`)
- `data text not null` (base64 gzip stream in v1)
- `sample_count integer not null`
- `byte_size integer not null` (compressed byte size before base64)
- `created_at timestamptz not null default now()`

**Why Postgres for streams in v1:** it reuses RLS, cascading deletes, offline replay, and account cleanup without adding a Storage bucket lifecycle. A 1-hour compressed stream should typically be well under ~100 KB; at expected volumes this is acceptable in the existing database. If stream data approaches a meaningful share of the database limit or typical streams exceed the target size, move blobs to a private Supabase Storage bucket while keeping the same metadata/interface. Recheck this threshold after profiling real recordings.

#### Linking to existing tables

- Keep `free_runs`, `marathon_run_logs`, and all existing mode/stat/XP code working.
- For a recorded/imported run, create a `free_runs` row with `ref = run_activities.id`; there is no new FK to avoid circular insert order, and the service layer enforces the pairing.
- Manual logs continue to have no `run_activities` row.
- Deleting a rich run must clean up: local activity, stream, splits, linked free run, local cache entries, queued writes, and the Health Connect record when applicable. Deleting the summary from an existing mode surface must route through the same service, not leave an orphaned detailed activity.

#### Types and generated schema

- Add a migration under `supabase/migrations/` using the existing additive/idempotent style.
- Regenerate `src/types/supabase.ts` with `npm run db:types`.
- Add row/domain types to `src/types/rows.ts` and a new `src/lib/runActivities.ts` (or similarly named module) rather than overloading `runLogs.ts`.
- Update DB/restore checks so the new tables are included in embedded Postgres migration, RLS, and export/restore dry runs.

### 3.3 Stream format

Define a versioned, column-oriented JSON schema compressed with gzip and encoded as base64 for storage:

```
{
  "version": 1,
  "channels": {
    "gps": {
      "t_ms": [0, 1000, 2003, ...],     // ms from started_at (monotonic clock), integer
      "lat": [...], "lon": [...],         // WGS84 degrees, 7 decimal places (accepted fixes as reported)
      "h_acc_m": [...],                   // reported horizontal accuracy (assumed value for imports without one)
      "segment": [0, 0, 0, 1, ...],       // track segment index; increments after a gap, manual resume or relocation
      "speed_mps": [...],                 // optional: GPS Doppler speed; null where missing
      "alt_msl_m": [...],                 // optional: altitude above mean sea level (converted on Android)
      "alt_ellipsoid_m": [...]            // optional: ellipsoid height where sea-level altitude is unavailable
    },
    "baro": { "t_ms": [...], "values": [...] },        // optional: barometric altitude relative to first sample (m)
    "heart_rate": { "t_ms": [...], "values": [...] },  // optional: bpm
    "cadence": { "t_ms": [...], "values": [...] }      // optional: spm
  },
  "pauses": [
    { "startMs": 300000, "endMs": 372000, "kind": "manual" | "auto" }
  ],
  "gaps": [
    { "startMs": 812000, "endMs": 845000, "reason": "acquiring" | "signal" | "hidden_tab" | "process_killed" }
  ],
  "meta": {
    "source": "phone" | "health_connect" | "file_import",
    "platform": "android" | "ios" | "web" | "import",
    "provider": "fused" | "gps" | "browser" | "corelocation" | "import",
    "engineVersion": 1,
    "endMs": 1845000,                     // recording length, needed to re-process the stream
    "movingTimeEstimated": false,
    "rejectedFixes": 42,
    "medianAccuracyM": 4.8
  }
}
```

Encodings: `gzip-base64-json-v1` (default, via `CompressionStream`) and `base64-json-v1` (uncompressed fallback where `CompressionStream` is missing). `stream_sha256` is the SHA-256 of the uncompressed JSON. Implemented in `src/lib/running/streamCodec.ts`; speed/bearing/vertical-accuracy columns beyond those above stay in the native raw capture and are not stored.

Rules:

- **Timestamps are milliseconds from a monotonic clock** (Android `elapsedRealtimeNanos`, iOS/JS `performance.now()`-style offsets anchored to `started_at`). Wall-clock changes, NTP corrections or time-zone changes mid-run must not move samples. Store the wall-clock instant only once, in `started_at`.
- Channels can have different sampling rates/timestamps; missing channels and missing values are omitted or `null`, never filled with fabricated zeros.
- Use a small maintained compression implementation (e.g. `fflate`) or `CompressionStream`/`DecompressionStream` with a tested fallback, so behavior is identical in browser, Android WebView, and iOS WebView.
- Validate decoded data strictly on read; a corrupt stream surfaces a recoverable "data unavailable" state and does not crash the detail page.
- Raw accepted and rejected-fix metadata needed for recalculation can be retained locally during recording; only the finalized, processed stream is stored as the activity stream. `meta.engineVersion` records which processing rules produced the stored values.
- The native recorder uses a raw JSONL/binary capture format internally; conversion to the versioned activity stream happens in the TS finalization engine (or a documented native helper), not in the view layer.

### 3.4 GPS and metric processing

Create a pure TS module, e.g. `src/lib/running/trackProcessing.ts`, with no React/native imports:

1. **Fix acceptance/filtering**
   - Reject invalid lat/lon/timestamps and duplicate timestamps.
   - Drop points whose reported horizontal accuracy exceeds an accuracy threshold, with a documented fallback if all points are low quality.
   - Reject impossible jumps using a plausible maximum running speed over elapsed time; avoid letting one bad fix shift the route or distance.
   - Start a new track segment after a signal gap (e.g. >10–15 seconds or accuracy loss); never draw/count a straight line across a gap.
   - Keep enough raw information to explain "no route/signal lost" states.

2. **Distance**
   - Compute cumulative distance between accepted consecutive fixes using a stable geodesic/haversine helper with unit tests.
   - Do not count movement while manually paused; auto-pause intervals are excluded from moving time and recorded distance according to the same documented rule.
   - Define rounding only at presentation/export boundaries; retain sufficient precision internally.

3. **Pace and summary**
   - Moving pace = moving time / distance.
   - Elapsed time includes pauses; moving time excludes pause intervals (and is marked estimated when imported data does not supply pause/moving information).
   - Rolling/current pace uses GPS speed when available, smoothed over a short window (e.g. ~10–15 seconds); otherwise position-derived speed over ~15–20 seconds. Document both windows.

4. **Splits**
   - Automatic 1 km splits using cumulative distance and interpolate the crossing time between neighbouring fixes.
   - Split 1 starts at 0 m and ends at 1,000 m; final partial split is included and flagged.
   - Split moving time excludes pauses within the split; elapsed time can be shown separately.
   - Derive elevation delta, average HR, and average cadence for samples within the split when present.
   - Live current split and post-run splits use the same thresholds/interpolation code so displayed values agree.

5. **Pause/auto-pause**
   - Manual pause/resume is owned by the native session state and recorded as a pause interval.
   - Auto-pause: when moving speed stays below a documented threshold for a debounce period, enter auto-pause; resume after consecutive fixes exceed a resume threshold. Tune thresholds on real devices; default values should be centralized constants with tests.
   - Store pause kind and offsets so post-processing and exports can build moving time consistently.

6. **Timezone/local date**
   - Capture `started_at` in UTC plus the device's IANA timezone at start. Derive `local_date` from start time in that timezone so runs near midnight appear on the correct local day.
   - Exports include UTC times with correct local offsets where the format requires them.

7. **Accuracy rules (see §3.5 for the full contract)**
   - Current/rolling pace and auto-pause use **GPS speed** (`speed_mps`) when the provider supplies it, because Doppler speed is far steadier than speed derived from successive positions. Fall back to a smoothed position-derived speed when it is missing (common in browsers).
   - Distance uses **positions only**, with stationary-jitter suppression: a new fix adds distance only when the displacement exceeds a threshold scaled by the reported accuracy of both fixes, or while GPS speed is above the moving threshold. This stops distance creeping up at traffic lights.
   - Optional light smoothing (a constant-velocity Kalman filter or a 3–5 point weighted average) may be applied to positions before distance; it must be behind a constant, tested against reference tracks, and recorded in `engineVersion`.
   - Elevation gain/loss uses barometric relative altitude when present, otherwise smoothed sea-level GPS altitude with a hysteresis threshold (e.g. 3–5 m) so noise is not counted as climbing.

8. **Moving time and pause distance rules (as implemented)**
   - Moving time = elapsed − manual pauses − auto-pauses − gaps (union, so overlaps aren't double-counted). Gaps count as not moving because no distance is counted across them; this keeps pace consistent with counted distance. The time before the first usable fix is an `acquiring` gap.
   - Movement while **manually** paused is discarded; resuming starts a new segment.
   - **Auto-pause** only stops the moving clock: the stationary-jitter rule already adds nothing while stopped, and real displacement that ends an auto-pause is kept.
   - Each segment can lose up to one chord plus smoothing lag (a few metres) at its end; this is the price of jitter suppression and is covered by the accuracy tolerances.

All calculations should be deterministic for a given raw stream and version, so exports, detail pages, historical stats, and snapshots agree.

### 3.5 Location accuracy contract (web and Android)

Accurate location is the main quality bar for this feature. These rules apply to every recording path; thresholds live in one `src/lib/running/accuracyConstants.ts` module with unit tests.

#### 3.5.1 What each platform can deliver

| Capability | Android native | Web on a phone (screen on) | Web on desktop/laptop |
|---|---|---|---|
| Location source | Fused provider (GNSS + sensors), fallback to platform GPS provider | Browser geolocation (same phone GNSS) | Wi-Fi/IP — tens of metres to kilometres |
| Typical open-sky accuracy | ~3–10 m | ~3–15 m | Not suitable |
| Screen locked / app in background | ✅ Foreground service | ❌ Updates stop | — |
| GPS speed (Doppler) | ✅ Usually | ⚠️ Often `null` | — |
| Altitude | Ellipsoid → converted to sea level; barometer on many phones | Often missing or noisy | — |
| Recording allowed | ✅ | ✅ With warning | ❌ Blocked |

#### 3.5.2 Fix acceptance

- Reject fixes with invalid coordinates, non-increasing monotonic timestamps, or accuracy worse than `MAX_ACCEPTED_ACCURACY_M` (default 30 m; 50 m only when nothing better has arrived for 20 s, flagged as low quality).
- Reject jumps implying speed above `MAX_RUN_SPEED_MPS` (default 12 m/s) unless confirmed by the next two fixes.
- **Reject mock locations on Android** (`Location.isMock()` on API 31+, `isFromMockProvider()` before) and count them in `meta`.
- Start a new segment after a gap longer than `GAP_MS` (default 10 s) or after accuracy loss; never count or draw a straight line across a gap.

#### 3.5.3 Approximate location

- Android: precise location is required (`ACCESS_FINE_LOCATION` granted). Re-check on every start and on resume during a run; if precise access is withdrawn mid-run, pause recording and alert.
- Web: treat repeated accuracy worse than ~1 km, or never better than ~100 m after 60 s, as approximate/desktop and block recording.
- iOS (M12): `accuracyAuthorization == .fullAccuracy` required; request temporary full accuracy otherwise.

#### 3.5.4 Android specifics

- `FusedLocationProviderClient` with `Priority.PRIORITY_HIGH_ACCURACY`, 1000 ms interval, min update distance 0, and `setWaitForAccurateLocation(false)` (the GPS-ready gate handles warm-up). Request batching off while the screen is on; allow small batching (≤ 5 s max delay) with the screen off if profiling shows battery gains without lost fixes.
- **Fallback:** if Google Play services is missing or out of date (e.g. Huawei), use `LocationManager.GPS_PROVIDER` at 1 s / 0 m. Record `meta.provider`.
- Store `elapsedRealtimeNanos` as the sample clock.
- Convert altitude to mean sea level with `Location.getMslAltitudeMeters()` / `AltitudeConverter` on API 34+ (or the AndroidX compat helper where available); otherwise store ellipsoid height flagged as such and correct during finalization.
- Read the barometer (`Sensor.TYPE_PRESSURE`) at ~1 Hz when present for relative elevation.
- Optional: show satellite count/used-in-fix from `GnssStatus` on the GPS status chip.
- Detect and guide the user through battery optimisation (`PowerManager.isIgnoringBatteryOptimizations`) and known OEM task killers; never require it to start.

#### 3.5.5 Web specifics

- `navigator.geolocation.watchPosition(cb, err, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 })`.
- Requires a secure context (HTTPS) — already true for the deployed site.
- Acquire `navigator.wakeLock.request('screen')` on start; re-acquire on `visibilitychange` → visible. If the Wake Lock API is unavailable, show a persistent "keep screen on" banner.
- On `visibilitychange` → hidden, record a gap start; on visible, close the gap. Never interpolate distance across a hidden-tab gap; show the gap on the map and in the summary.
- Persist each accepted batch to IndexedDB immediately so a reload or tab crash keeps the run.
- Use `position.coords.speed` when non-null; otherwise derive speed from smoothed positions.
- Add `Permissions-Policy: geolocation=(self), screen-wake-lock=(self)` if hosting headers are introduced.

#### 3.5.6 Accuracy targets and how they are measured

Targets are validated in M6 (Android) and M4 (web) on real devices, outdoors, open sky:

| Measure | Android native target | Web (screen on) target |
|---|---|---|
| Distance on a measured route (400 m track × 10 laps, or a certified/measured 5 km) | within ±2% | within ±3% |
| Distance drift while standing still for 5 min | < 20 m | < 30 m |
| Fixes accepted during a 30-min screen-locked run | ≥ 95% of seconds | n/a |
| Median reported horizontal accuracy | ≤ 8 m | ≤ 12 m |
| Elevation gain vs a reference GPS watch on a hilly route | within ±15% | best effort |

- Record each reference run simultaneously with a reference device (GPS watch or an established app) and keep the raw traces as test fixtures under `src/lib/running/__fixtures__/`.
- The processing engine is tested by replaying these fixtures in Vitest; regressions in distance or split times beyond the tolerance fail the build.

### 3.6 Local persistence and offline sync

Extend the existing IndexedDB adapter in `src/lib/offline/storage.ts`:

- Add tables `runActivities`, `runStreams`, and `runOutbox` (or equivalent) to `OfflineTable`.
- Keys are `${userId}::${activityId}`; `clearUser(userId)` must clear all of them.
- Store activity metadata, split JSON, and compressed stream separately so lists do not load large blobs.
- Keep completed-run streams cached locally for offline detail/export/snapshot after a run or after it has been viewed. Evict least-recently used streams if cache size becomes a concern (set a reasonable cap, e.g. a few hundred MB, with clear messages when a stream is not downloaded).

Write flow after finalization:

1. Build and validate activity + splits + compressed stream.
2. Write local activity and stream first (so a crash after save cannot lose the run).
3. Create/update the linked `free_runs` summary through existing functions using the pre-generated `ref`; this reuses existing offline cache updates and mutation queue.
4. Queue remote activity upsert. Persist stream separately; a replay handler loads it from local storage and calls the server RPC. Do not put large stream payloads in generic mutation payloads.
5. On network failure, the run is usable locally and syncs later. Use `client activity UUID` plus a monotonically increasing version or `updated_at` for idempotent upserts. A delete tombstone must prevent a delayed stale upsert from resurrecting a deleted run.
6. On other devices, fetch activity metadata/splits through the normal cache/read-through path and fetch/decompress the stream on demand. Cross-device edits to title/notes/RPE are last-write-wins; measured fields are immutable.

Server-side persistence can be a single RPC that upserts activity + splits + stream in one transaction under `auth.uid()`, ensuring a remote detail page never exists without its stream. The RPC must validate ownership and reject mismatched user IDs. Offline replay calls this RPC; direct reads use normal Supabase queries with RLS.

Account-transition rules:

- Extend `src/lib/accountCleanup.ts` and offline storage cleanup for the new tables/caches.
- An active recording is owner-scoped. Signing out or switching accounts must not silently erase it; prompt to finish/discard, or retain it locked to the original owner until that user signs back in. Completed cached streams for the previous user are cleared on account transition.
- Native recording files are stored under app-private, owner-isolated paths (Android `filesDir`; iOS Application Support) and excluded from OS backups. Android backup is already disabled; iOS files should be excluded from iCloud backup.

### 3.7 Native recorder plugin

Create a local Capacitor plugin, e.g. `TrakioRunRecorder`, in the existing Android and iOS app projects, with a typed TS wrapper in `src/lib/native/runRecorder.ts`.

#### Shared contract (conceptual)

- `checkPermissions()` → `{ location: 'granted' | 'denied' | 'prompt', precise: boolean, notifications: ... }` / `requestPermissions()` (foreground, precise; never background)
- `start({ activityId, ownerId, startedAt, timezone, autoPause })`
- `pause()`, `resume()`, `finish()`, `discard()`
- `getState()` → status (`idle`, `starting`, `recording`, `paused`, `finalizing`, `recoverable`), timestamps, pause intervals, sample counts, GPS status/last fix
- `readSamples({ offset, limit })` or chunked file export → raw sample batches
- Event listeners for state and batched sample/updates while JS is foregrounded; native state remains source of truth while JS may be suspended.

The JS layer must tolerate listener loss during backgrounding and catch up from native state on resume.

#### Native responsibilities

- Own the authoritative location collection and session lifecycle so tracking continues when the WebView is suspended.
- Persist session metadata and append-only sample batches frequently (e.g. every few seconds) with sequence numbers; use atomic metadata writes. On crash/restart, the last complete batch is recoverable and incomplete trailing data is ignored.
- Record pause/resume/manual/auto-pause transitions with wall-clock timestamps.
- Buffer heart-rate samples if/when a native source is added; for this release the native recorder only collects GPS/timing unless import supplies other channels.
- Acquire and release location resources explicitly on finish/discard; update the Android notification and GPS state.
- Avoid duplicate service/state machines in the WebView; JS only displays state and finalizes data.

#### Android details

- Kotlin native plugin/service. Add the Kotlin Gradle plugin to the app module (the project is Java-only today); `MainActivity` can stay Java.
- Dependencies: `com.google.android.gms:play-services-location`, `androidx.core` (already present), and later `androidx.health.connect:connect-client` (§3.8).
- **Permissions:** request `ACCESS_FINE_LOCATION` + `ACCESS_COARSE_LOCATION` at runtime, in context. **Do not request `ACCESS_BACKGROUND_LOCATION`**: a foreground service of type `location`, started while the app is visible and holding while-in-use location access, keeps receiving location after the screen locks. Declare `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` and `POST_NOTIFICATIONS` (Android 13+) in the manifest, and complete the Play Console foreground-service declaration (type: location, user-initiated activity recording).
- Run a foreground service with `android:foregroundServiceType="location"` and a persistent, low-importance notification showing state and elapsed time; tapping it opens `/record`. Start only from a user action in a visible activity (Android 12+ restricts background starts). If notification permission is denied, the service still runs but its notification only appears in the system's active-apps list; warn the user.
- Location: follow §3.5.4 — fused provider at high accuracy, 1 s, 0 m, platform GPS fallback without Play services, mock rejection, monotonic timestamps, sea-level altitude, optional barometer.
- Handle `onTaskRemoved` (user swipes the app away): keep recording and keep the notification; the run is finalized when the user returns. If the process is killed by the OS, the next launch offers resume/finish/discard from the last durable batch, and the gap is recorded with `reason: "process_killed"`.
- Store session files in app-private storage (`filesDir/recordings/<ownerId>/`); do not place raw tracks in world-readable or shared directories. Existing backup exclusions already cover `filesDir`.
- Register the custom plugin in `MainActivity` (`registerPlugin(...)` before `super.onCreate`) and update manifest/build configuration carefully so existing permissions, WebView, edge-to-edge and backup settings stay intact.
- Battery: show a one-time guide when `isIgnoringBatteryOptimizations` is false, with OEM-specific notes; never require it.

#### iOS details (Milestone M12)

- Swift `CLLocationManager` wrapper/plugin, registered with the app's Capacitor bridge.
- Add `NSLocationWhenInUseUsageDescription` and `NSLocationTemporaryUsageDescriptionDictionary` (for temporary full accuracy) to `ios/App/App/Info.plist`, and add `location` to `UIBackgroundModes`. **Do not request *Always***: with *When In Use*, the background mode, `allowsBackgroundLocationUpdates = true` and `showsBackgroundLocationIndicator = true`, updates continue after the screen locks when the run was started in the foreground. On iOS 17+, hold a `CLBackgroundActivitySession` while recording; verify the exact API against the current SDK during implementation.
- `activityType = .fitness`, `desiredAccuracy = kCLLocationAccuracyBest`, `distanceFilter = kCLDistanceFilterNone`, `pausesLocationUpdatesAutomatically = false` (Trakio owns pause logic). Use `CMAltimeter` for relative elevation when available.
- Persist append-only sample files in Application Support (excluded from backup); flush/close files on pause/finish and use a short background task if needed for finalization.
- Handle force-quit or termination by recovering the latest complete session on next launch and offering resume/finish/discard. Do not claim recording continues after the user force-quits the app.
- No HealthKit changes are required for Google Health scope.

#### Web recorder

- A supported recording path for phones, **foreground/screen-on only**. Follow §3.5.5: high-accuracy `watchPosition`, Screen Wake Lock, hidden-tab gap marking, approximate/desktop blocking, IndexedDB persistence of every accepted batch.
- Before the first web recording, show a short explainer: keep the screen on, keep Trakio visible, install the Android app for screen-locked recording.
- After a reload or tab crash, `/record` offers resume/finish/discard from IndexedDB, with the interruption recorded as a gap.
- Use the same routes, UI, processing engine and finalization pipeline as native, so manual testing and analytical tests work in the browser.

### 3.8 Google Health / Health Connect native plugin (Android)

Create a local Capacitor plugin, e.g. `TrakioHealthConnect`, using AndroidX Health Connect client APIs. Introduce Kotlin/coroutines in the Android module if not already configured.

#### Availability and permissions

- Check Health Connect availability/SDK status; handle "not available / update required / permission denied" with clear UI. Hide feature on unsupported devices rather than failing.
- Request granular permissions only for data being read/written, and handle partial grants. Minimum useful set:
  - Write: `WRITE_EXERCISE`, `WRITE_EXERCISE_ROUTE`, distance/speed, heart rate, elevation gained, and other types only when corresponding data exists.
  - Read: `READ_EXERCISE`, reading associated distance/speed/heart-rate/elevation data, plus route access through the dedicated user route-consent flow. Route permission cannot simply be requested like a normal permission; follow the current Health Connect route request contract.
- Add required manifest permission declarations and the Play Console Health Connect declaration/privacy policy/rationale requirements. Do not request permissions at app startup; ask in the sync settings/import context.
- Foreground sync only in v1: run on explicit sync, after saving a run (if enabled), or on app resume/open. No background Health read permission initially.

#### Write path (Trakio → Health Connect)

- Only activities with real timestamps and explicit user opt-in are exported. Imported Health Connect activities are never written back.
- Build records from the stored activity/stream:
  - `ExerciseSessionRecord` for running with start/end, title/notes/RPE, route (if permitted), laps (derived km splits if representable), and metadata marked as actively recorded by the phone.
  - Associated distance/speed/heart-rate/elevation records, chunked/batched where required by Health Connect record limits, using samples/aggregates that actually exist.
  - Do not invent calories, steps, HR, or distance from unavailable data.
- Idempotency:
  - Use Trakio's activity UUID as the Health Connect client record identifier where supported and store returned Health Connect record IDs locally in an account-scoped sync-state store.
  - On edit (title/notes/RPE), update the owned session rather than insert a duplicate. Avoid inadvertently deleting an existing route when updating a session without route permission/data; only include route on updates when safe.
  - On delete, delete records owned by Trakio and remove sync links. If the local link is lost (app data cleared), document that orphaned Health Connect records may remain for the user to remove in Health Connect settings; use client identifiers to reconcile where possible.
- If writing fails because permission was revoked, retain a pending export marker and retry only after permission is granted. Do not lose the Trakio activity or block recording/saving.

#### Import path (Health Connect → Trakio)

- On explicit "Sync from Google Health" or when import sync is enabled on app open/resume, query running-type exercise sessions in the chosen window (e.g. last 30 days initially) using time filters.
- Exclude sessions/records written by Trakio. Read associated metrics using the session's originating app/time window so unrelated concurrent records are not mixed in.
- Route access uses the user consent flow; if route access is absent/denied, import the session without a map and clearly show that route was unavailable.
- Map supported fields to the activity model: session start/end, exercise type, title/notes, RPE, laps if useful, route points, HR samples, distance/speed/elevation aggregates/samples, etc. Use elapsed duration as fallback; mark moving time estimated when unavailable.
- Dedupe:
  - Store Health Connect record metadata ID as `source_uid` when stable.
  - Also perform a soft duplicate check across sources (same start instant ± tolerance, similar duration/distance) to avoid duplicate imports after reinstall/multi-device sync.
  - Never silently overwrite a local activity with an import.
- After mapping, reuse the same finalization path and local storage/supabase sync as phone-recorded activities, with `source='health_connect'`. Create the linked `free_runs` summary for history/stats. If no route exists, store an activity without a stream/map and disable GPX/snapshot-map portions accordingly.
- Keep last-sync state local per device/user. A manual "Sync now" explains how many sessions were imported/skipped/no route. Because Health Connect is device-local, an activity imported on one device syncs to Trakio's backend and appears on other signed-in devices through the normal activity sync.

#### Native/JS structure

- Add `src/lib/native/healthConnect.ts` with availability/permission/sync APIs and a pure mapper module for testability.
- Local sync state stored in IndexedDB (account-scoped), not in the main activity payload; Health Connect record IDs are device-local bookkeeping.
- On Android only; modules must be dynamically imported or platform-gated so web/iOS bundles do not fail if native plugin is absent.

### 3.9 Maps

- Add a lazily loaded map component using MapLibre GL and an open/free vector tile style (e.g. OpenFreeMap) with required attribution and a configurable style URL.
- Lazy-load maps only on record/detail/snapshot paths so the planner's initial bundle/startup remains unaffected.
- Light/dark map styles matching the app theme; route polyline and start/finish markers; follow/current-position behavior on the recorder.
- Offline/unavailable tiles fall back to a route-only diagram (project route geometry into a canvas/SVG frame) rather than an empty black box.
- Do not use raw OpenStreetMap tile servers in production.
- Verify tile server CORS/permissions and WebGL performance in iOS/Android WebViews. Map capture for snapshots must be spiked early because WebGL/CORS behavior can affect the snapshot design.

### 3.10 File export and import

> Implemented in M7. Deviations from the text below (folder layout, XML reader, FIT library, import distance rules) are listed under Revision 2.7.

Create pure formatters under `src/lib/running/export/` taking an `ActivityExportData` object; they must be testable in Node.

#### TCX (primary)

- TCX 2.0 running activity with `Id`, start time, laps corresponding to auto splits/final partial, total time/distance, calories and HR/cadence fields only when present.
- Trackpoints include time, lat/lon, elevation, distance and extensions for HR/cadence when available.
- Valid XML escaping for titles/notes, correct timezone-aware timestamps, finite-number checks, no NaN/undefined values.
- Runs without a route can still export valid summary/laps if format permits; verify with independent tools before enabling.

#### GPX

- GPX 1.1 `trk/trkseg/trkpt` with lat/lon, optional elevation, time, and standard Garmin TrackPointExtension for HR/cadence if available.
- Preserve segment splits at signal gaps; do not join disjoint segments with false straight lines.
- Disabled when the activity has no route; explain why in UI.
- Trim/clean filename and include attribution/creator metadata; route points are the processed points used for Trakio distance.

#### Optional FIT

- Add only if watch uploads/other platforms require it. Use a maintained FIT writer or implement the required message set, validate with the FIT SDK tooling, and test importing on at least two independent platforms. Do not block v1 on FIT.

#### Export delivery

- Generate file content locally from cached/downloaded stream; never upload export files to Trakio servers.
- Write to app temp/cache directory with a safe filename (`trakio-YYYY-MM-DD-HHmm-run.tcx`), then invoke native share/save (Capacitor Share/Filesystem or existing share path). Browser uses Blob/object URL download.
- Clean up temp files after sharing completes or on next launch. Handle permission/file errors with a toast and no data loss.
- Add tests for formatter snapshots/fixture round-trips and XML well-formedness; manually verify import in at least two external tools.

#### File import (GPX, TCX, FIT)

- Entry point: **Import file** on the Running page (web and Android). Android uses the system file picker via the WebView `<input type="file">`; no storage permission is needed.
- Pure parsers under `src/lib/running/import/` (`gpx.ts`, `tcx.ts`, `fit.ts`) produce the same raw-sample shape the recorder produces. Use the browser `DOMParser` for XML; use a maintained FIT decoder library (lazy-loaded) for FIT.
- Accept one activity per file; for multi-activity files, import the first running activity and say so. Non-running activity types are rejected with an explanation.
- Re-run the processing engine on imported points so distance, moving time and splits follow Trakio's rules; keep the file's own HR/cadence/elevation channels.
- Dedupe with `source_uid` = SHA-256 of the normalized file content, plus the same soft start-time/duration/distance check used for Health Connect imports.
- Limits: reject files over 25 MB or 200 km / 24 h (matching `free_runs` constraints) with a clear message.

### 3.11 Snapshot renderer

> Implemented in M8; decisions in Revision 3.0.

Use a pure `SnapshotModel` and a lazy-loaded renderer so the main planner bundle stays small.

- Model includes: activity ID/title/date, summary metrics, notes/RPE, splits, selected stream charts, route geometry, map availability, and attribution string.
- Rendering: Canvas 2D at 1080 px logical width (DPR capped to 2). Let height grow with content, using two/multi-column split layout to keep long runs within iOS/Android canvas limits.
- Layout:
  - Header: Trakio mark, title, local date/time, source if relevant.
  - Map/route block if available and user keeps "Include map" enabled; start/finish markers; map attribution.
  - Summary grid with every available detail (omit missing).
  - Pace/split bar chart with fastest/slowest/average reference.
  - Full split list: all completed splits + final partial, time, pace, elevation delta, HR/cadence where available.
  - Optional line chart for pace/elevation/HR if data exists; concise keyboard/ARIA-readable equivalent in the preview UI.
  - Notes and RPE; footer "Made with Trakio" and proper map data attribution.
- Map capture:
  - Preferred: render map canvas at the snapshot size with MapLibre, wait for idle/tiles, capture via `preserveDrawingBuffer`/canvas API.
  - Require the chosen tile provider to permit CORS canvas export.
  - Fallback when offline/tiles CORS-blocked: route-only vector diagram over a neutral background with an honest note; never leak a tainted canvas.
- Fonts: use bundled/local fonts only; wait for `document.fonts.ready` with a short timeout before drawing so text does not fall back unpredictably. Respect existing theme/brand accent while ensuring contrast on the exported image. No remote fonts, no animations.
- Locale/formatting: reuse existing distance/pace/time/duration formatters; ensure sensible rounding and units.
- Share:
  - Preview dialog before sharing with "Include map" toggle (default on with a privacy note that routes can reveal home/work), accessible labels, Esc/close + focus restoration, and native-back overlay handling.
  - PNG blob/file → Capacitor Share sheet (or Web Share if supported); fallback download. Also generate a text summary for accessibility/share text.
  - Snapshot files go to app cache/temp, not uploaded to any server; remove temp files after share/next launch.
- Failure handling: catch canvas/memory/WebGL/tile errors, offer route-only or text share, and never block the run detail page.
- Test with no-route runs, no splits, 1 split, 42 km, long notes, missing HR/cadence, offline map, light/dark, and long title; verify dimensions and legibility on small/low-memory devices.

### 3.12 Routing and UI integration

- Add `/record` and `/runs/:activityId` routes outside mode catch-alls in `src/App.tsx`; use lazy loading for recorder, map, detail, snapshot, and export modules.
- Add a dedicated focused page wrapper (or existing shared shell variant) with safe-area insets, back navigation, theme tokens, and no bottom nav obstruction on recording controls.
- Add "Record run" to `src/features/running/RunningPage.tsx` and shared mode running UI (`src/modes/ui.tsx` / relevant shared section), avoiding duplicated record buttons in every mode's custom layout.
- Extend `RunEntry`/history presenter with an optional rich-activity marker and detail navigation. Do not change function signatures in a way that breaks current mode callers; use an additive optional lookup or wrapper.
- Reuse existing toast, confirmation, dialog, chart, formatting, theme and focus patterns. If adding a dialog, follow the existing `ExerciseDetail` Escape/focus-restoration pattern and native back overlay selector rules.
- Keep existing screenshot snapshot boot and Service Worker behavior untouched; route transitions must not capture or overwrite a recording session. Update `nativeRuntime`/resume handling only to check for recoverable recordings and sync.

---

## 4. Privacy, Security, and Platform Compliance

- **Data sensitivity:** precise location, routes, timestamps, heart rate, and health records are sensitive. Default activities to private/no sharing; sharing is an explicit per-run snapshot action.
- **RLS:** every new table and RPC must scope to `auth.uid()`; validate user IDs server-side even though the client provides them. Test cross-user read/update/delete attempts.
- **Local isolation:** scope native files and IndexedDB by user; handle sign-out/account switch cleanup with explicit confirmation for active recordings. Exclude recording files from OS/cloud backup.
- **Health Connect consent:** granular permissions, user-revocable at any time; denial of route access still allows route-less import/export; never block core use of the app on Health permission. Add in-app privacy explanation and update privacy policy/data-safety disclosures; complete Google Play Health Connect and background-location declarations.
- **Location consent:** clear in-app disclosure before requesting precise while-in-use location; explain that recording continues with the screen locked (Android foreground service / iOS background mode) and the battery impact. Background ("all the time" / *Always*) location is never requested. If precise location is denied, recording is blocked with a settings link; the rest of the app is unaffected.
- **Exports/snapshots:** generated locally; no analytics or logs containing coordinates/health values; never include raw coordinates in filenames; warn when snapshot includes map. Deletion must remove local caches and remote records and must attempt removal of Health-exported data.
- **Account deletion:** DB cascade removes activity/splits/streams. Local caches/recording files cleared; Health Connect records should be removed best-effort through the native bridge when the user deletes activities or account (Health Connect itself remains the user's data store).
- **Map attribution and terms:** preserve attribution in app, exports/snapshots where required, and Maps UI; verify tile provider usage policy before public release.
- **No new paid service dependency:** Health Connect API, TCX/GPX generation, and snapshot rendering are local/free. Map tiles must use a free/open provider or self-hosted fallback. Existing Supabase storage remains the only hosted data store. Publishing still requires Apple Developer Program and Google Play fees.

---

## 5. Milestones

Estimates are focused developer time for one experienced developer familiar with the codebase; they are not calendar promises. Each milestone ends with the full existing verification suite green (§6.3) plus its own exit criteria.

### 5.1 Release grouping

| Release | Milestones | Contents | Estimate |
|---|---|---|---|
| **R1 — Record & keep** (web + Android) | M0–M7, M11 | Accurate recording on Android and mobile web, detail/history, export and import, release prep | ~9–13 weeks |
| **R2 — Share & sync** (web + Android) | M8–M10 | Snapshot sharing, Health Connect write and import | ~3–5 weeks |
| **R3 — iOS** | M12 | iOS native recorder on the same engine | ~2 weeks |
| **Later (optional)** | M13 | Best efforts/PRs, BLE HR, elevation correction, imperial units | Per item |

### 5.2 Progress tracker

| # | Milestone | Platforms | Estimate | Depends on | Status |
|---|---|---|---|---|---|
| M0 | Foundations and spikes | All | 3–5 d | — | ◐ In progress — spike kit ready, device runs pending |
| M1 | Track-processing engine and accuracy contract | Shared | 5–7 d | M0 | ◐ Code, type-check and synthetic tests done; lint, Vitest run and real fixtures pending |
| M2 | Data model, local storage and sync | Shared | 5–7 d | M1 | ◐ Code, type-check and unit tests done; DB tests, `test:restore` and a live Supabase check pending |
| M3 | Run detail page and history integration | Web, Android | 4–6 d | M2 | ◐ Code, type-check, unit and render tests done; `npm install`, build and browser checks pending |
| M4 | Web recorder (screen-on) | Web | 4–6 d | M1–M3 | ◐ Code, type-check, unit and render tests done; build and field test pending |
| M5 | Android native recorder | Android | 8–12 d | M1–M3 | ◐ Code, TS type-check and tests done; first Gradle build and device runs pending |
| M6 | Android hardening and field accuracy validation | Android | 8–11 d | M5 | ◐ M6a tooling built; field sessions not started |
| M7 | File export and import | Web, Android | 5–7 d | M2, M3 | ◐ Code + tests done; external-tool and device checks pending |
| M8 | Run snapshot sharing | Web, Android | 5–8 d | M3 | ◐ Code + tests done; device checks pending |
| M9 | Health Connect write | Android | 5–8 d (incl. moved spike) | M5 | ◐ Code + tests done; Gradle build and device tests pending |
| M10 | Health Connect import | Android | 6–10 d | M9 | ◐ Code + tests done; real watch app test pending |
| M11 | QA, compliance and release prep | Web, Android | 5–8 d (overlaps) | M0–M7 (R1); M8–M10 (R2) | ◐ Docs, headers and tests done; regression run and store submissions pending |
| M12 | iOS native recorder | iOS | 8–12 d | M5, M6 | ◐ Swift plugin done; Xcode build and iPhone tests pending |
| M13 | Optional Strava-parity extras | Varies | Per item | R1 | ◐ All four extras built; device tests pending |

Update the Status column as work lands (☐ Not started → ◐ In progress → ☑ Done).

### M0 — Foundations and spikes (3–5 days)

Goal: prove the risky parts on real hardware before writing production code.

**Spike kit:** [`spikes/`](spikes/README.md) — a standalone Android test app, two test web pages, and a trace analyzer that scores results against §3.5.6. Protocols, pass criteria and commands are in `spikes/README.md`; spike IDs below match it.

- [ ] **S1** Set up Android toolchain (JDK 21, Android SDK 37) and confirm the main app builds and installs for the first time (`npm run android:sync`, `./gradlew installDebug`) on a physical Android 14+ phone; build the spike app with the same toolchain.
- [ ] **S2** Location foreground service, fused provider at 1 s, screen locked for 30 min, **without `ACCESS_BACKGROUND_LOCATION`**; platform GPS fallback; stationary drift; swipe-away; approximate-only; battery; barometer (tests S2.1–S2.8).
- [ ] **S2.4** Same on an aggressive-OEM device (Samsung or Xiaomi) with default battery settings.
- [ ] **S3** Web `watchPosition` + Screen Wake Lock in Chrome Android and Safari iOS (including home-screen mode); screen lock, tab switch, reload recovery, desktop detection (tests S3.1–S3.7).
- [ ] **S4** MapLibre + OpenFreeMap in Android WebView and mobile browsers; CORS-safe canvas capture; composite PNG; 2D canvas size limits.
- [ ] **S5** Choose and measure reference routes (track and a measured ~5 km loop) and a reference GPS device.
- [ ] **S6** Decide FIT export scope, FIT decoder library, tile provider terms, and starting values for `accuracyConstants.ts`.
- [x] ~~Spike: Health Connect availability and route-consent flow~~ — **moved to the start of M9** (R2 doesn't block R1, and it needs Kotlin, which M5 adds).

**Exit:** S1–S6 results recorded in §10 (spike sign-off and validation tables); passing traces kept as M1 fixtures; no production code beyond throwaway spikes.

### M1 — Track-processing engine and accuracy contract (5–7 days)

Goal: one deterministic, tested TypeScript engine shared by every recording and import path.

**Code:** `src/lib/running/` — `accuracyConstants.ts`, `trackTypes.ts`, `geo.ts`, `elevation.ts`, `autoPause.ts`, `trackProcessing.ts`, `streamCodec.ts`, `spikeTrace.ts`, tests and `__fixtures__/`.

- [x] `accuracyConstants.ts` with all thresholds from §3.4/§3.5 and `TRACK_ENGINE_VERSION`.
- [x] `trackProcessing.ts`: fix acceptance, mock/accuracy/jump rejection (with two-fix relocation confirmation), low-quality fallback, segmentation, haversine distance on accuracy-weighted smoothed positions, stationary-jitter suppression, pause/gap-aware moving time, GPS-speed current pace with position-derived fallback, auto-pause state machine, 1 km splits with interpolation, elevation gain/loss with hysteresis (barometer preferred), GPS status chip, approximate-location detection.
- [x] One incremental processor for live and saved values (`createTrackProcessor`); `processTrack` replays a trace through it, so live, saved, re-processed and exported values agree (tested).
- [x] `streamCodec.ts`: build/restore, encode/decode the v1 stream (§3.3), strict validation, gzip round-trip, uncompressed fallback, SHA-256.
- [x] `spikeTrace.ts`: parser for the spike/recorder JSONL trace format.
- [x] Replay harness: synthetic scenarios over 8 noise seeds (loops, 400 m track, traffic lights, slow runs, hidden tab) plus auto-discovered real recordings in `__fixtures__/*.jsonl` with `*.expect.json`.
- [x] Unit tests for every rule; no React or native imports in the module.
- [x] Type-check with the real TypeScript 5.9.3 compiler and the repo's strict settings (0 errors); tests re-run on real compiler output (Revision 2.3).
- [ ] Run the repo's own `npm test -- --run` and `npm run lint` (Vitest and ESLint are not available in the build sandbox).
- [ ] Add the M0 S2/S3 reference recordings as fixtures and re-tune `accuracyConstants.ts` if they disagree.

**Synthetic results (worst of 8 seeds):**

| Scenario | Distance error | Target |
|---|---|---|
| Android 5 km loop, 3 m/s | +0.5% to +0.9% | ±2% |
| Android 10 km loop, 2.5 m/s | +0.8% to +1.1% | ±2% |
| Android 5 km with 3 traffic lights | +0.6% to +0.9% | ±2% |
| Android 400 m track × 10, 3.5 m/s | −1.1% to +1.0% | ±2% |
| Android 400 m track × 10, 5 m/s | −0.8% to −0.3% | ±2% |
| Web 5 km loop, 3 m/s | +1.1% to +1.7% | ±3% |
| Web 3 km loop, 2.2 m/s | +1.3% to +2.3% | ±3% |
| Web 5 km with 100 s hidden tab | +0.7% to +1.2% | ±3% |
| Web 400 m track × 10, 3.5 m/s | −1.1% to +0.9% | ±3% |
| Standing still 5 min (Android / web) | 0 m / 0 m | < 20 m / < 30 m |
| Moving time with 195 s of stops | within 1 s | — |

**Exit:** fixtures reproduce reference distances within §3.5.6 tolerances; stationary fixture drift below target; `npm test` green. Synthetic part met; real fixtures and the repo's own test run pending.

### M2 — Data model, local storage and sync (5–7 days)

Goal: a run can be saved locally and to Supabase exactly once, offline-first.

**Code:** `supabase/migrations/20261227000000_run_activities.sql`, `src/lib/runActivities.ts` (data layer), `src/lib/offline/runActivityStore.ts` (IndexedDB records), `src/lib/running/activityRecord.ts` (pure build/validate/row mapping), additions to `offline/replay.ts`, `offline/sync.ts`, `offline/mutationTypes.ts`, `offline/storage.ts`, `running.ts`, `types/supabase.ts`, `types/rows.ts`; tests in `tests/db/runActivities.test.ts`, `src/lib/runActivities.test.ts`, `src/lib/running/activityRecord.test.ts`.

- [x] Additive migration: `run_activities`, `run_activity_splits`, `run_activity_streams`, `run_activity_tombstones`; owner-only RLS (split/stream inserts also check the activity is the caller's); grants; indexes; partial unique dedupe index on `(user_id, source, source_uid)`.
- [x] Atomic RPCs: `save_run_activity` (activity + splits + stream + `free_runs` mirror, idempotent, refuses tombstoned ids unless restoring), `update_run_activity_details` (last-write-wins), `delete_run_activity` (cascade + mirror + tombstone).
- [x] Immutable measured values (trigger); `free_runs` triggers so the existing run form only edits notes of a mirrored run and its delete removes the activity. Account deletion cascades without tombstones.
- [x] Row/domain types in `src/types/supabase.ts` (hand-added in the generator's format) and `src/types/rows.ts`.
- [ ] Regenerate `src/types/supabase.ts` with `npm run db:types` against a local Supabase and check the diff.
- [x] IndexedDB tables `runActivities`, `runStreams`, plus `meta` delete markers; `clearUser` coverage; LRU eviction of synced streams above ~200 MB (unsynced streams are never evicted).
- [x] `src/lib/runActivities.ts`: save (local first, then one queued upload), load (local, else download and keep), load stream (`ready` / `none` / `unavailable`), index for history linking (server list merged with unsynced local runs, minus unsynced deletes, pruning runs deleted elsewhere), edit details, delete with Undo backup, restore.
- [x] Replay handlers and temp-ID mapping so queued edits of the mirrored run-list entry resolve to the server id; `sync.ts` knows a queued save creates that local id.
- [x] Account cleanup: covered by the existing per-user IndexedDB wipe (tested). Active-recording guard moved to M4/M5.
- [x] DB tests written (save/replay/restore, rollback on invalid parts, dedupe, LWW edits, immutability, free-run triggers, RLS across users, account deletion); migration list and `test:restore` seed updated.
- [ ] Run `npm run test:db` and `npm run test:restore` (embedded Postgres needs WebAssembly, which the build sandbox blocks; the SQL has not been executed yet).
- [ ] Apply the migration to a Supabase project and smoke-test the three RPCs through PostgREST (named-argument calls, `jsonb` payloads).

**Verified in the build sandbox:** real TypeScript compiler, 0 errors across the new and changed files and tests; 162 tests passing on real compiler output, including the new data-layer suite (18) and record suite (9) and the existing offline replay, data-layer, storage, sync, read-cache and primitives suites unchanged.

**Exit:** fixture activities save offline, sync once on reconnect, appear on a second device; deleting removes all linked rows; existing running stats/XP unchanged. Client side met in unit tests with a mocked backend; database side pending the DB test run.

### M3 — Run detail page and history integration (4–6 days)

Goal: users can open any rich run and see everything the engine computed.

**Code:** `src/features/running/detail/` — `RunDetailPage.tsx` (route, loading/offline/missing states, edit and delete), `RunDetailView.tsx` (presentational page), `RouteDiagram.tsx` (SVG route), `RouteMap.tsx` (lazy MapLibre chunk), `RunCharts.tsx` (split bars, split table, line charts with data tables), `RunDetailDialogs.tsx` (native `<dialog>` edit and delete), `runDetailModel.ts` (pure formatting, metrics, splits, route geometry, chart series), `mapConfig.ts`, `runDetail.css`. History: `features/running/history.ts`, `runningStore.ts`, `RunningPage.tsx`, `modes/data.ts`, `modes/ui.tsx`. Data layer additions in `lib/runActivities.ts` (`loadRunActivityView`, `loadPendingRichFreeRuns`, edits that keep omitted fields).

- [x] Route `/runs/:activityId` in `src/App.tsx`, outside the standard shell and mode catch-alls, lazy-loaded with its own error boundary and loading state. `/record` moves to M4.
- [x] Route shown as an SVG diagram (one path per GPS segment, so gaps are breaks; start/finish markers) that works offline and without WebGL; lazy MapLibre map laid over it when online, with attribution, cooperative gestures, light/dark styles, a 15 s timeout and automatic fallback.
- [x] Summary metrics (missing values omitted), split bars (fastest/slowest highlighted) + split table, pace / elevation / heart-rate charts along distance with data tables, notes and effort, pause/screen-off note, GPS-quality line, source label, local date/time in the run's timezone, "waiting to sync" banner.
- [x] Edit title/notes/effort (measured values locked); delete with confirmation and Undo (route restored); offline "not on this device", "route not downloaded" and "not found" states; refresh after sync.
- [x] Detail links from the standard Running history and the shared mode run list; recorded runs show their own title and a GPS tag. Every mode's run form is safe on recorded runs (only notes change) and every delete keeps Undo.
- [x] Unit tests: view model (17), store integration (8), history links (2), data-layer additions (3). Server-side render smoke test of every page state with real React. Real-compiler type-check of all new and changed files: 0 errors.
- [ ] `npm install` to add `maplibre-gl` to the lockfile, then `npm run build` and check the detail chunk stays out of the initial bundle.
- [ ] Browser check: open a run from history in the standard app and two modes; keyboard, screen reader, light/dark, reduced motion, offline after viewing, Android back closes dialogs first.
- [ ] M0 S4 sign-off for the tile provider (CORS, terms, dark style) before release.

**Exit:** fixture runs open from history in standard and at least two modes, work offline when cached, and pass accessibility checks (keyboard, screen reader labels, reduced motion). Logic and rendering checked in the sandbox; the browser checks above are pending.

### M4 — Web recorder, screen-on (4–6 days)

Goal: accurate recording in a mobile browser while the screen is on.

**Code:** `src/lib/running/recorder.ts` (state machine: warm-up, start, pause/resume, hidden-page gaps, wake lock, persistence, recovery, announcements), `recordedRun.ts` (finished recording → activity + stream), `recordingStatus.ts` (tiny shell status); `src/lib/offline/recordingStore.ts` (IndexedDB session metadata + append-only fix chunks); `src/features/running/record/` (`RecordPage.tsx`, `RecordView.tsx`, `recorderStore.ts`, `browserDeps.ts`, `recordModel.ts`, `record.css`); `src/components/RecordingPill.tsx`; `/record` route and sign-out guard in `App.tsx`; "Record a run" on the Running page and in every mode's running panel. `trackProcessing.ts` gained `replayTrace` and `processor.points()`.

- [x] `/record` UI: GPS chip (Searching / Weak / Ready with ±accuracy), live route, distance, moving and elapsed time, current and average pace, current-km pace, live splits, pause/resume, finish (confirm → review), discard (confirm), auto-pause toggle and indicator, ARIA live announcements (start, pause, resume, auto-pause, each kilometre with pace, screen-off gap, finish).
- [x] Web adapter per §3.5.5: high-accuracy `watchPosition` (`maximumAge: 0`), Screen Wake Lock (re-acquired on return), hidden page and `pagehide` recorded as `hidden_tab` gaps, insecure-page / no-GPS / desktop blocking (desktop allowed in dev builds), denied-permission and approximate-location blocking, flush to IndexedDB every 5 fixes or 5 s and on every state change, reload/crash recovery.
- [x] Pre-run explainer and in-run "keep the screen on" banner (stronger wording when the wake lock is unavailable or lost).
- [x] Finish → review (summary, title placeholder from time of day, notes, effort) → `saveRunActivity` → detail page; time-only runs save without a route; sub-second and over-limit runs offer discard only. The recording stays on the device until the activity is saved.
- [x] Sign-out guard and recorder disposal on account change (no writes after sign-out).
- [x] Tests: recorder (14: warm-up, blocking, distance and splits, pauses, hidden gaps, finish → saveable activity whose stream re-processes to the same distance, time-only run, persistence, recovery with gap, finish-from-recovery, cleanup, no writes after dispose, chunk ordering) and recorder text/adapter (6). Render smoke test of every screen with real React. Real-compiler type-check: 0 errors.
- [ ] `npm install && npx tsc -b && npm test -- --run && npm run lint && npm run build`.
- [ ] Field test: three runs on the reference routes in Chrome Android (and Safari iOS if available); one with a screen lock, one with a reload mid-run.

**Exit:** web distance within ±3% on the reference route with the screen on; a hidden-tab interruption is shown as a gap, not as a straight line; reload mid-run recovers. Logic verified with simulated GPS; the field test is pending.

### M5 — Android native recorder (8–12 days)

Goal: screen-locked recording on Android that matches dedicated running apps.

**Code:** `android/app/src/main/java/com/trakio/app/run/` (`RunRecorderPlugin.java`, `RunRecorderService.java`, `RecordingFiles.java`, `Fix.java`, `RecorderState.java`), `MainActivity.java` (plugin registration), `AndroidManifest.xml` (permissions, service), `app/build.gradle` + `variables.gradle` (`play-services-location 21.3.0`); `src/lib/native/runRecorder.ts` (wrapper, app-start check), `src/features/running/record/androidDeps.ts` (adapter, recovery merge); recorder, store, page and view changes for batched source-timed fixes, lifecycle hooks, Android permissions, notification and battery guidance.

- [x] Location foreground service (type `location`): fused provider 1 s / 0 m / high accuracy, platform GPS fallback without Play services, mock flag, `elapsedRealtimeNanos` timing, sea-level altitude on API 34+, vertical accuracy, ongoing notification with timer (tap opens the app).
- [x] Durable, append-only session file in app-private storage (flush every 5 fixes) plus in-memory copy; atomic session marker; torn last line tolerated.
- [x] Manifest: fine + coarse location, foreground service + foreground service location, post notifications; service declared; backup rules unchanged. **No `ACCESS_BACKGROUND_LOCATION`.**
- [x] Permission flow: precise vs approximate handling with settings link, notification request on Start, battery-optimisation guide.
- [x] Typed TS wrapper, platform-gated; JS polls and catches up on resume, re-syncing its clock; shared recorder state machine unchanged in behaviour for web.
- [x] App-start check shows "Recording · Return" when the service is still recording; `/record` reattaches silently; after an OS kill it offers recovery with the service's fixes.
- [x] Tests: Android adapter with a fake plugin (6: preview polling, full screen-locked recording with clock sync and no duplicates, finish/clear, failure and sign-out, recovery find and merge), recorder native-source tests (3). Render check of the Android screens. Real-compiler type-check of the TypeScript (real Capacitor 9 types): 0 errors. Java written against Capacitor 9.2.1's real plugin API; brace/paren balance checked.
- [ ] **First Gradle build of the Java code** (`npm run android:sync`, then `./gradlew assembleDebug`). No JDK or Android SDK in the build sandbox, so it has not been compiled.
- [ ] Device checklist in `docs/native.md` on a physical Android 14+ phone (30-min screen-locked run, swipe-away, force-stop recovery, approximate location).
- [ ] Kotlin unit tests for the file writer/recovery (deferred with Kotlin to M9; the recovery logic is covered on the JS side).

**Exit:** a 30-min run with the screen locked on a physical Android 14+ phone records ≥ 95% of seconds, saves once, and appears in history/detail; killing the process mid-run recovers without loss or duplication. Logic verified with a simulated service; compile and device runs pending.

### M6 — Android hardening and field accuracy validation (8–11 days)

Goal: prove accuracy and reliability across real devices and conditions. Full protocol, device matrix, routes, scenarios and result tables: [`docs/m6-field-testing.md`](docs/m6-field-testing.md).

- [x] **M6a tooling (2–3 d, first):** field-test mode with event log and *Share trace*; barometer in the production service (§3.5.4); Location-switched-off warning; background-restriction check with per-brand guidance; field fixture replay tests (`__fixtures__/field/` + `fieldTraces.test.ts`); `npm run tune` sweep and single-trace report; anonymiser; screen-off batching flag. **Pending:** Gradle build of the Java changes and a one-run check on a phone (event log, *Share trace*, barometer elevation, Location off).
- [ ] **M6b baseline (2 d):** routes A–F (track, measured road, stationary, hilly, urban/trees, stop-start) and reliability scenarios R1–R14 on the primary phone (P1, Pixel), with a reference watch.
- [ ] **M6c device matrix (2–3 d):** P2 Samsung, P3 aggressive OEM (Xiaomi/OnePlus), P4 API 26–30 budget phone, P5 no Play services.
- [ ] **M6d tune and fix (1–2 d):** threshold changes only when no route class gets worse (> 0.3 pp) across all field fixtures; each change bumps `TRACK_ENGINE_VERSION`; fix reliability failures and re-run them.
- [ ] **M6e sign-off (½ d):** results in §10, ≥ 10 trimmed field fixtures committed, OEM battery guidance written from observed R6 results, battery target confirmed (proposed ≤ 6 %/h on P1, ≤ 10 %/h elsewhere, screen off) and the batching decision (B2) recorded.

**Exit:** all Android §3.5.6 targets met on P1 and P2 (each of 3 runs per route within target); R1–R14 pass on P1 and the core set on P2; no lost or duplicated runs on any device; field fixtures replay green in CI.

### M7 — File export and import (5–7 days)

Goal: get runs out of and into Trakio in standard formats.

- [x] Add `@capacitor/share` and `@capacitor/filesystem` (and `fit-file-parser`) to `package.json`. **Pending:** `npm install` and `npm run android:sync` on a developer machine.
- [x] TCX and GPX formatters (§3.10) with well-formedness and structure tests; gap-aware GPX segments; TCX laps = Trakio splits; time-only TCX trackpoints keep heart rate for runs without a route. Sample exports checked for schema element order and required fields.
- [x] Export dialog on the detail page (TCX/GPX with reasons when unavailable, route privacy note); Android share sheet via Filesystem + Share; browser download or Web Share; cache cleanup on next launch.
- [x] GPX/TCX/FIT import (`.gz` too), content-based format detection, 25 MB / 200 km / 24 h limits, non-running and route-only files rejected with clear messages, multi-activity note, preview with title edit, duplicate detection (same file blocked, similar run warned), saved through the M2 pipeline as `source = 'file_import'`.
- [x] Real-device files: a Garmin GPS + HR run imports at exactly the watch's 4 835 m; a Garmin foot-pod run without GPS keeps 10 249 m, timer time, HR and cadence; a Garmin cycling file is rejected (fixtures in `src/lib/running/files/__fixtures__/`).
- [ ] Validate exports by importing into at least two independent tools (Strava and Garmin Connect); validate imports with files from at least two watch brands (Garmin covered by fixtures; add a Coros/Suunto/Polar/Apple Watch export).
- [ ] Try on Android: Import file (Downloads/Drive), Export → Drive/Gmail/Strava.

**Exit:** export → re-import round-trip preserves route, laps and available metrics within rounding (tests: TCX distance ±2 m, split ends ±2 s, HR ±1 bpm; GPX distance within 3%); imported runs show in history/detail/stats. Code-level exit met; external-tool checks pending.

### M8 — Run snapshot sharing (5–8 days)

Goal: a legible full-detail PNG of any run, generated on the device.

- [x] Snapshot model and Canvas renderer per §3.11; map capture with route-only fallback; local fonts (waits for the self-hosted DM Sans / Oswald / DM Mono, 2.5 s timeout); 1–3 column split list for long runs.
- [x] Preview dialog with Include map and route toggle and privacy note; native back/Escape and focus restoration (shared `DetailDialog`).
- [x] Share via Capacitor Share on Android, Web Share where available, download otherwise; text share when the image fails.
- [x] Layout tests (fake canvas: every coordinate finite and inside the image, light/dark, no route, 600 m, 3 km, marathon, long title and notes, pixel-ratio limits) and visual checks in development.
- [ ] On devices: map capture with OpenFreeMap tiles in Chrome Android, the Android WebView and Safari (M0 S4 covers the CORS question); share to WhatsApp/Instagram/Gmail; a low-memory phone with a marathon; light/dark.

**Exit:** any saved run produces a complete, legible PNG offline on Android and mobile/desktop browsers; failures degrade to route-only or text share. Code-level exit met; device checks pending.

### M9 — Health Connect write (4–7 days)

Goal: Trakio-recorded runs appear in Google Health / Health Connect.

- [ ] Spike on an Android 14+ device or emulator: availability, permission and route flows; record findings in §10. **Needs a device (your Phase 9).**
- [x] `TrakioHealthConnect` Kotlin plugin (built-in Kotlin, AGP 9), availability check, granular permissions, manifest declarations, rationale / permission-usage activity; Play declaration and privacy text drafted in `docs/store-and-privacy.md`.
- [x] Activity → session + route + laps + pauses, distance per lap, speed/HR series (chunked), elevation gained; client record ids and versions; update and delete; pending-retry states (`permission`, `stream_needed`, `error`).
- [x] Opt-in setting (Google Health screen) and per-run status line on the detail page.
- [x] Unit tests for mapping, chunking and the queue (fake plugin). **Pending:** Gradle build; device tests for grant/deny/revoke/update/delete.

**Exit:** opted-in Android users see recorded runs with routes in Health Connect; edits/deletes resync without duplicates; denial never affects normal use. Code-level exit met; device checks pending.

### M10 — Health Connect import (6–10 days)

Goal: runs recorded by other apps and watches appear in Trakio.

- [x] Session querying (30 days), origin filtering (exclude Trakio), route access via the read-routes permission, mapping, `hc:<id>` + soft dedupe, last-import state.
- [x] Google Health screen: connect, permission status, Sync now, optional import on app open, import summary.
- [x] Reuses the M1 engine (import profile, device distance) and the M2/M7 save pipeline; no-route and partial-metric sessions handled.
- [ ] Test with a real watch app that writes routes (e.g. Garmin Connect, Fitbit, Samsung Health) on a device.

**Exit:** imported runs appear in history/detail with available route/metrics, can be exported/snapshotted, and never loop back into Health Connect. Code-level exit met; device checks pending.

### M11 — QA, compliance and release prep (5–8 days, overlapping)

- [ ] Full regression per `docs/release-checklist.md` §2 (web, Android, iOS).
- [x] RLS/security review checklist; cross-user and duplicate-import database tests (run with `npm run test:db`).
- [x] Privacy policy sections, Play Data safety, foreground-service and Health Connect declarations, App Store labels and review notes drafted (`docs/store-and-privacy.md`). **Pending:** publish and submit.
- [x] Web: `public/_headers` with `Permissions-Policy`; service-worker test that tiles are never cached.
- [x] Docs: README, `docs/native.md`, in-app **Recording runs** help page.
- [ ] Play internal → closed → staged production rollout; TestFlight → phased release.

**Exit:** §9 acceptance criteria for the release are all checked.

### M12 — iOS native recorder (8–12 days)

- [x] Swift `CLLocationManager` plugin with the Android plugin's interface; When In Use + `location` background mode; temporary full accuracy; `CMAltimeter`.
- [x] Info.plist strings and background mode; recording files in Application Support excluded from backup; Xcode project updated.
- [x] Termination/force-quit recovery through the shared JS recovery path (session files + `recoverable`). **Pending:** Xcode build; device tests on a physical iPhone with the M6 method.
- [x] App Store privacy labels and location review notes drafted.

**Exit:** iOS meets the Android §3.5.6 distance targets on reference routes; screen-locked runs record reliably. Device checks pending.

### M13 — Optional Strava-parity extras (after R1)

- [x] **Best efforts / PRs** — 400 m to marathon from the stream (moving time), PR/2nd/3rd among runs seen on the device, on the detail page; PR badges in the run history list.
- [x] **BLE heart-rate strap** — Web Bluetooth in Chrome; native GATT client on Android (Nearby devices permission). Device tests pending.
- [x] **Elevation correction** — terrain lookup for runs without a barometer, display-only; check the service's terms.
- [x] **Imperial units** — km/mi switch for all shared formatters, mile splits on the detail page and images. Charts' distance axis stays in km.

---

## 6. Testing and Verification Strategy

### 6.1 Automated tests

- **Pure TS unit tests** (`vitest`):
  - GPS filtering, invalid points, accuracy rejection, speed jumps, gaps, pauses, auto-pause math.
  - Haversine/distance, pacing, split boundary interpolation, partial splits, zero/tiny/long runs.
  - Stream encode/decode round-trip, version rejection, corrupt data handling.
  - Summary/free-run mapping and dedupe/fingerprint rules.
  - TCX/GPX formatter snapshots, XML escaping, optional fields, no-route cases, well-formed XML checks.
  - Snapshot layout model/formatting and canvas-independent layout calculations.
  - Recorder state machine/recovery reducer; health payload mapper/builders.
- **Integration/offline tests**:
  - Save finalized run offline → local detail/export/snapshot/summary available → reconnect → queued activity/stream/free-run syncs once; retry idempotency; delete-before-upload and delete-after-upload; late stale upsert cannot resurrect.
  - Account switch cleanup and active-session isolation.
  - Read-through cache for remote detail; missing stream behavior.
  - Health import dedupe against Trakio writes and repeat sync; route unavailable; permission denial.
- **DB tests** (`npm run test:db`, embedded PGlite):
  - Migration applies cleanly/re-runs safely.
  - Constraints, cascade deletes, unique dedupe index, RLS owner select/insert/update/delete, cross-user isolation, RPC authorization.
  - Update `npm run test:restore` dry run for new tables/row counts and retain audio schema cleanup assertion.
- **Native tests**:
  - Android Kotlin unit tests for sample file writer/recovery, health mapper/batching, permission state logic; instrumentation/emulator flows where available.
  - iOS XCTest for file writer/recovery/state transitions and plugin bridge smoke tests.
  - Keep native bridge mocks usable in JS tests (`vi.mock` plugin modules).
- **Regression:** all existing Vitest suites, typecheck, lint, production build, offline tests, DB/restore checks; verify existing mode routes/history and planner startup unaffected.

### 6.2 Manual device test matrix

Minimum before release:

- At least two Android 14+ devices (one Pixel, one Samsung or other aggressive-OEM device), one older Android (API 26–30), and one phone each with Chrome Android and Safari iOS for web recording. One recent iPhone for R3; the project's iOS deployment target is 16.
- Background/lock: 10+ minute run with screen locked; app backgrounded; switch apps; pause/resume from background; finish and return.
- Permissions: deny, grant approximate only (must block), grant precise while-in-use (must record screen-locked on Android), notification permission denied, revoke mid-run (if OS allows), Health Connect unavailable/update required, partial health grants, route consent denied.
- **Location accuracy (web and Android):** reference-route runs against a reference device (§3.5.6); 5-min stationary drift test; approximate-location denial path; desktop browser blocked; mock-location app rejected (Android); phone without Play services uses the GPS fallback; web hidden-tab and screen-lock gaps shown correctly; Wake Lock unavailable banner.
- Reliability: airplane mode/GPS off, tunnel/out-and-back, poor accuracy, stationary periods (auto-pause), stop/go traffic lights, battery saver/Doze, app process killed/relaunch, force-quit recovery, reboot (Android if service restarts), long run (2+ hours), simultaneous notifications/phone calls.
- Data: save/relaunch offline → sync; second device sees activity detail; delete/update/undo flows; duplicate prevention; Health Connect round-trip with another app/watch writing a run.
- Export: open TCX/GPX in independent validators/importers; verify route, all split/lap and optional metrics, timestamps/timezone, no route.
- Snapshot: verify preview, map include/exclude, share sheet, saved image text legibility, light/dark, no map/offline, missing data, 1 km, race distance, very long run/long notes, low-memory device, accessibility labels/back/focus behaviour.
- Existing app: no regressions to planner startup/snapshot boot, offline queue, running plans, stats/XP, mode navigation/routes, native back handling, safe areas, or service worker gating.

### 6.3 Build/verification commands

Expected verification after implementation:

```bash
npx tsc -b
npm test -- --run
npm run lint
npm run build
npm run test:db
npm run test:restore
npm run native:sync
```

Plus native builds/tests on configured toolchains (Gradle Android unit/instrumentation; `xcodebuild` iOS + device runs). Do not mark done based solely on typecheck/unit tests: background GPS, Health Connect, share sheets, and WebView map capture require physical-device verification.

---

## 7. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Background GPS killed/throttled by OS; battery drain | Lost/inaccurate runs | Native foreground service/location manager; durable frequent batches; state recovery; adaptive accuracy; real-device battery tests; document force-quit limitation |
| App Store / Play review rejects the location foreground service or Health Connect use | Release delay | No background-location permission requested; clear in-app rationale/permission copy; Play foreground-service (location) and Health Connect declarations; privacy policy; request permissions in context |
| Watch/Health Connect route/metric coverage varies | "Watch sync" promise missed | Clearly state supported path is Health Connect, not vendor direct; show partial imports; test with actual watch apps; file import/export as fallback |
| GPS noise/gaps cause wrong distance/splits | Trust loss | Accuracy filtering, jump rejection, gap segments, auto-pause debounce, deterministic shared engine, device/edge-case tests |
| Map tiles/CORS/WebGL break snapshot export | Sharing broken | Early MapLibre CORS/memory spike; route-only fallback; provider configurable; offline fallback |
| Duplicate summaries/activities/XP or sync loops | Data corruption | Activity UUID = free_runs.ref; single finalize coordinator; outbox/tombstones; origin filtering for Health Connect; fingerprint dedupe; RLS/unique constraints |
| Offline/outbox stream upload is large or fails | Missing route on other devices | Stream kept locally; upload as separate queue item; RPC atomic server write; idempotent retries; clear pending status; size monitoring |
| Cross-user data leakage on shared device or account switch | Privacy incident | Owner-scoped storage, cleanup hooks, account-switch audit, no shared raw files, RLS + cross-user tests |
| Health Connect records orphaned after app data clear/uninstall | User-visible duplicates/privacy issue | Persist link IDs; use clientRecordId reconciliation; document Health Connect settings remediation; never auto-delete data from other apps |
| Canvas/memory limits for huge runs | Snapshot failure | Multi-column compact split layout, DPR cap, height limits; graceful text/route-only fallback; test long runs |
| Postgres stream growth | Cost/limits | Versioned compression; monitor sizes; documented migration path to private Storage blobs |
| Mode-specific routes redirect or hide new flows | Feature inaccessible/confusing | Top-level routes outside catch-alls; shared entry component; tests for preferred mode redirects and back behavior |
| Existing running data/XP regression | Core app breakage | Mirror summaries into existing tables; additive query changes; no replacement of `free_runs`/`marathon_run_logs`; full regression suite + DB/restore checks |
| User grants only approximate location | Kilometre-level errors, useless routes | Detect and block recording with a settings deep link (§3.5.3); re-check on resume |
| Web GPS stops when the screen locks or tab is hidden | Gaps in web runs | Wake Lock, gap marking, honest pre-run explainer, Android app recommended for screen-locked runs |
| OEM battery managers kill the Android service | Lost minutes mid-run | Foreground service, durable batches, recovery with `process_killed` gaps, battery-optimisation guide, OEM device tests in M6 |
| Mock-location apps or spoofed GPS | Fake runs/stats | Reject mock fixes on Android; record counts in stream metadata |
| Devices without Google Play services | No fused provider | Platform `LocationManager` GPS fallback, recorded as `meta.provider` |
| GPS altitude noise | Inflated elevation gain | Sea-level conversion, barometer where available, hysteresis smoothing; optional terrain correction (M13) |
| `run_activities` bounds exceed `free_runs` constraints (200 km / 24 h / 500-char notes) | Mirror insert fails | Use the same bounds in the new tables; reject longer runs/imports with a clear message |

---

## 8. Files and Modules Expected to Change / Be Added

**Database**

- New migration(s) under `supabase/migrations/` for activity/splits/streams, RLS, RPC.
- Generated `src/types/supabase.ts`, row types in `src/types/rows.ts`.
- DB tests and `scripts/db/export-restore-dry-run.mjs` updates as needed.

**Core/runtime**

- New: `src/lib/runActivities.ts` (or `src/lib/running/activities.ts`) — CRUD, cache, finalization coordination.
- New: `src/lib/running/trackProcessing.ts`, `streamCodec.ts`, export formatters, snapshot model.
- Update: `src/lib/offline/storage.ts` (new tables), `src/lib/offline/mutationTypes.ts`, `src/lib/offline/replay.ts`, `src/lib/offline/sync.ts`, `src/lib/accountCleanup.ts`.
- Update: `src/lib/running.ts` / `src/features/running/runningStore.ts` only additively for linked ref/summary and delete/restore coordination.
- New: `src/lib/native/runRecorder.ts`, `src/lib/native/healthConnect.ts`, plus web fallback and mocks.

**UI**

- New: `src/features/running/RunRecorderPage.tsx`, `RunActivityPage.tsx`, map/route components, recorder/snapshot dialogs, snapshot renderer/share helpers.
- Update: `src/App.tsx` routes, `src/main.tsx`/native startup restore hook only if needed, `src/features/running/RunningPage.tsx`, history/lookup helpers, `src/modes/ui.tsx` shared running entry/detail link, relevant `runHistory` consumers/tests.
- Reuse existing dialogs/toasts/formatting/theme/focus patterns; update CSS with scoped files.

**Native**

- Android: custom plugin classes/service under `android/app/src/main/java/com/trakio/app/...`, `MainActivity` registration, `AndroidManifest.xml` permissions/activity/service declarations, `android/app/build.gradle` dependencies/Kotlin configuration as needed.
- iOS: Swift plugin/recorder classes added to the App target/project, `Info.plist` usage strings/background modes, Xcode capabilities/project settings.
- `capacitor.config.ts` only if plugin settings require it; preserve current SystemBars/Splash/Keyboard/edge-gesture/back behavior.
- `assets/` not affected.

**Docs**

- Update `README.md`, `docs/native.md`; add a dedicated document for run recording/Health Connect/export/snapshot behavior, permissions, device support, privacy, and test checklist.

**Added in revision 2**

- Throwaway: `spikes/` (M0 spike kit; excluded from lint, build and tests; delete after M0 sign-off).

- New: `src/lib/running/accuracyConstants.ts`, `src/lib/running/recorders/webRecorder.ts`, `src/lib/running/import/{gpx,tcx,fit}.ts`, `src/lib/running/__fixtures__/` (reference traces).
- Android: `android/app/src/main/java/com/trakio/app/run/RunRecorderPlugin.kt`, `RunRecorderService.kt`, `LocationSource.kt` (fused + platform fallback), `SampleBatchWriter.kt`; Kotlin plugin in `android/app/build.gradle`; `play-services-location` dependency.
- Dependencies: `@capacitor/share`, `@capacitor/filesystem`, `maplibre-gl` (added in M3), `fflate`, a FIT decoder (lazy-loaded).
- Docs: user-facing "Recording runs" help page.

---

## 9. Acceptance Criteria

### R1 — Record & keep (web + Android)

- [ ] On a physical Android 14+ device, a user can start, pause/resume, lock the screen, and finish a GPS run; the run survives backgrounding, swiping the app away and process death (recovering its last durable state without duplication or loss). No background-location permission is requested.
- [ ] In a mobile browser with the screen on, a user can record and save a run; hidden-tab/screen-lock periods are shown as gaps, never as straight lines; desktop browsers and approximate location are blocked with an explanation.
- [ ] Accuracy targets in §3.5.6 are met and recorded for Android (two devices) and mobile web.
- [ ] Live and saved distance, moving/elapsed time, pace, map/route, and km splits are computed by one documented engine and match on record, detail and export.
- [ ] Finishing saves a full activity locally first and mirrors a summary into existing running history/stats; offline runs sync later exactly once; cross-device detail loads work.
- [ ] Run detail shows all available metrics, route, splits, charts, notes/RPE, and works offline when the activity/stream is cached.
- [ ] The user can export a saved run as valid TCX (and GPX when a route exists) and import GPX/TCX/FIT files; round-trips keep details intact.
- [ ] Existing planner, running plans/stats, modes, offline queue, auth/account cleanup, native back/safe-area behavior, and all existing tests remain green.
- [ ] Privacy/consent copy, Play Data safety and foreground-service declarations, documentation, and physical-device QA checklist are complete.

### R2 — Share & sync

- [ ] The user can generate and share a legible full-detail PNG snapshot locally, with optional map, all splits and available metrics/charts, and a graceful route-only/offline fallback.
- [ ] On Android, a user can opt in to write selected Trakio runs to Health Connect/Google Health with route and available records; edits/deletes resync; permission denial/revocation leaves the app fully functional.
- [ ] On Android, a user can explicitly import running sessions from Health Connect written by other apps, including routes when consent is granted; imports dedupe against Trakio-written records and never loop back; unsupported watches/no-route cases are explained clearly.
- [ ] Play Health Connect declaration approved.

### R3 — iOS

- [ ] A physical iPhone records a screen-locked run with *When In Use* permission only, meets the §3.5.6 distance target, and recovers after termination.

---

## 10. Open Decisions

Resolved in revision 2:

- **Background location permission:** not requested on Android or iOS; foreground service / background mode with while-in-use access is used instead.
- **Web recording:** supported on phones, screen-on only; blocked on desktop and approximate location.
- **File import:** in scope for R1 (GPX, TCX, FIT).
- **Platform order:** Android and web first (R1/R2); iOS in R3.
- **Stream timestamps:** milliseconds from a monotonic clock.
- **Position smoothing (M1):** on by default — causal 3-point accuracy-weighted average, distance in chords of ≥ 1.5 × accuracy while moving. Longer chords or 5-point smoothing reduce noise further but cut corners on a 400 m track by up to ~2%. Revisit with M6 field data.

Still open (defaults chosen above):

1. **Health sync direction:** both write and import are planned; if only Trakio → Google Health is wanted initially, M10 (import) can be deferred without changing the data model.
2. **Export formats:** TCX + GPX are required; FIT export is optional and added only if watch upload workflows need it (decide in M0).
3. **Snapshot output:** one full-detail PNG; PDF or multiple-page output is not planned.
4. **Watch support:** limited to what Health Connect exposes and to file import; no direct vendor integrations or Apple Health.
5. **Units:** metric kilometre splits only, matching the existing app; imperial units are an M13 option.
6. **Auto-pause:** included with test-tuned defaults; if field testing shows reliability/battery problems, ship manual pause first while keeping the pause model compatible.
7. **Map tile provider:** confirm the free provider's usage policy and CORS behaviour in M0.

### Spike sign-off (M0)

| Spike | Device(s) / browser(s) | Date | Result | Key finding / decision |
|---|---|---|---|---|
| S1 Android toolchain | | | ☐ | |
| S2 Screen-locked recording, no background permission | | | ☐ | |
| S2.4 Aggressive-OEM device | | | ☐ | |
| S3 Web GPS (screen on) | | | ☐ | |
| S4 Map render + capture | | | ☐ | |
| S5 Reference routes | | | ☐ | |
| S6 Decisions (FIT, tiles, thresholds) | | | ☐ | |

### Spike and validation results

_Record M0 spike measurements and M4/M6 accuracy measurements here. `node spikes/analyze/analyze-trace.mjs <trace> --reference-km <km> --row` prints a ready-made row. M6 also uses the accuracy, reliability and battery tables in [`docs/m6-field-testing.md` §9](docs/m6-field-testing.md#9-results-tables-copy-into-plan-10-as-they-fill); copy them here as they fill._

| Date | Device / browser | Route / label | Reference distance | Trakio distance | Error | Notes |
|---|---|---|---|---|---|---|
| | | | | | | |
