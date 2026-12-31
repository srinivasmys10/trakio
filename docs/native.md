# Native apps (Phase 1)

Trakio's existing Vite/React app is wrapped with Capacitor for Android and iOS.
The web/PWA build is unchanged: the native shell shares the same React code,
CSS, offline IndexedDB storage, Supabase backend and OCR pipeline.

Phase 1 covers the shell, native projects, runtime lifecycle, back handling,
safe areas, icons/splash screens and bundled offline/OCR assets. Native auth
deep links / OAuth (custom URL schemes and universal links) are **Phase 2** and
are intentionally not wired yet.

## Project layout

| Path | Purpose |
| --- | --- |
| `capacitor.config.ts` | App ID `com.trakio.app`, `dist` web dir, Android `https` scheme, SystemBars, splash, keyboard and App plugin settings |
| `android/` | Generated Android project (Java 21, `compileSdk`/`targetSdk` 37) |
| `ios/` | Generated iOS project using Swift Package Manager (`ios/App/CapApp-SPM`) |
| `assets/icon.svg` | Source icon/splash artwork for `@capacitor/assets` |
| `src/lib/native/platform.ts` | Platform detection and service-worker registration guard |
| `src/lib/native/runtime.ts` | System bar theme sync, iOS keyboard style, splash hide, app-resume sync and network monitor startup/readiness |
| `src/lib/native/navigation.ts` | Eager back/edge-gesture registration and precedence: close overlay → router back → Android exit |
| `src/lib/connectivity.ts` | Capacitor Network bridge that emits the existing `online`/`offline` window events |
| `src/components/NativeBackHandler.tsx` | Hands the mounted React Router `navigate(-1)` to the native back handler |
| `src/main.tsx` | Starts the native runtime, registers back handling early, waits for native status before sync, skips the service worker on native |

Generated native web assets (`android/app/src/main/assets/public`,
`ios/App/App/public`) and generated `capacitor.config.json` files are ignored
by git and recreated by `cap sync`.

## Commands

```bash
# Regenerate native icons and splash screens from assets/icon.svg
npm run mobile:assets

# Build the web app and copy dist + config/plugins into both projects
npm run native:sync
npm run android:sync
npm run ios:sync

# Open the native projects (requires Android Studio / Xcode)
npm run android:open
npm run ios:open
```

`mobile:assets` is intentionally limited to `--ios --android` so it does not
emit stray PWA icons into `public/`.

## Runtime behaviour

- **Service worker:** registration is guarded by
  `shouldRegisterServiceWorker()` and skipped inside the native shell. The
  bundled WebView already loads the app shell locally. `dist/sw.js` is still
  copied for the web/PWA build, but is never registered on native.
- **Offline data:** IndexedDB caches, queued mutations, drafts and the draft
  publish confirmation are unchanged. `isDeviceOffline()` now also reads the
  Capacitor Network plugin status, and the native monitor dispatches the same
  `online`/`offline` window events the existing sync code already handles.
  Native startup waits (bounded to 500 ms) for the first Network plugin status
  before initial sync/prefetch, so a stale WebView `navigator.onLine` is not
  used to decide whether to hit the network. A stopped or failed monitor can
  be restarted (the memoized promise is cleared).
- **Resume / foreground sync:** `App`'s `appStateChange` listener refreshes
  chrome, offline status and queued sync when the app becomes active; existing
  `focus`/`visibilitychange` handling remains for browsers and Android.
- **Safe areas / system bars:** the app already uses `viewport-fit=cover` and
  `env(safe-area-inset-*)`. Capacitor's `SystemBars` handles Android
  edge-to-edge insets (`insetsHandling: 'native'`, initial hint `cover`) and
  `applyNativeChrome()` updates system bar icon tone from the active
  `theme-color`/`data-theme`, plus the iOS keyboard style. The page background
  fills behind the transparent bars.
- **Back / gestures:** Android back and predictive back (API 34+) and the iOS
  left-edge swipe are registered at startup, before React mounts. Edge
  gestures are enabled at runtime (`toggleEdgeGestureHandler`) only after the
  JS listener is attached, so Capacitor's default Android back handler stays
  active during early startup and if listener registration fails; `backButton`
  remains the fallback on API < 34 and when the edge listener is unavailable.
  Navigation falls back to `window.history.back()` until the router mounts,
  then uses React Router's `navigate(-1)`. An open overlay is closed first
  (native `<dialog>` via `cancel`, menus/sheets/alert dialogs via Escape),
  then history goes back, then Android exits the app at the root. iOS does
  nothing at the root. The library draft publish confirmation handles Escape
  and restores focus to its trigger.
- **Splash:** the launch splash auto-hides with a short fade and is also
  explicitly hidden after React's first committed screen.
- **Keyboard:** `resize: 'body'` with automatic backdrop colour; the obsolete
  `resizeOnFullScreen` option is omitted because native inset handling is on.
- **Permissions / app data:** Android declares `CAMERA` for WebView camera/file
  capture. `android:allowBackup="false"` plus `dataExtractionRules`
  (`android/app/src/main/res/xml/data_extraction_rules.xml`) excludes the
  WebView session and offline/training data from Auto Backup and Android 12+
  device-to-device transfer. iOS
  `Info.plist` includes camera and photo-library usage descriptions for the
  OCR scan picker. OCR worker, WASM core variants and English training data are
  emitted under `/ocr` and copied into both native bundles, so OCR runs from
  local assets with no third-party requests.

## Run recorder (Android, milestone M5)

Screen-locked GPS recording uses a local Capacitor plugin and a foreground service in the app module (no npm plugin):

| Path | Purpose |
| --- | --- |
| `android/app/src/main/java/com/trakio/app/run/RunRecorderPlugin.java` | JS bridge `TrakioRunRecorder`: status and permissions, preview, start/stop, `readSamples`, `clearSession`, settings links |
| `.../run/RunRecorderService.java` | `location` foreground service: fused provider at 1 s (platform GPS fallback without Play services), mock flag, monotonic fix times, sea-level altitude on API 34+, ongoing notification with a timer |
| `.../run/RecordingFiles.java`, `Fix.java`, `RecorderState.java` | App-private session files (`filesDir/recordings/`), fix format, shared in-memory state |
| `src/lib/native/runRecorder.ts` | Typed wrapper and the app-start "still recording" check |
| `src/features/running/record/androidDeps.ts` | Feeds the service's fixes into the shared recorder state machine (`src/lib/running/recorder.ts`) |

How it works:

- **Permissions:** precise while-in-use location (`ACCESS_FINE_LOCATION` + `ACCESS_COARSE_LOCATION`), asked on the record screen. `ACCESS_BACKGROUND_LOCATION` is **not** declared: a location foreground service started from the visible app keeps receiving fixes with the screen locked. Approximate-only is blocked with a settings link. Notification permission (Android 13+) is asked when you tap Start; recording works without it.
- **Warm-up:** opening `/record` starts the service in preview mode ("Getting GPS ready" notification) so the GPS chip shows accuracy before Start. Leaving the screen stops it.
- **Recording:** fixes are timed from the session start on `elapsedRealtimeNanos`, kept in memory and appended to `filesDir/recordings/<session>.jsonl` (flushed every 5 fixes). JS polls them about once a second while visible and catches up in one batch when the app returns to the foreground, re-syncing its clock to the service's session time. Pauses, auto-pause, splits and saving stay in the JS engine, the same code as the web recorder.
- **App closed or WebView recreated mid-run:** the service keeps recording; on reopening, the shell shows "Recording · Return" and `/record` reattaches with every fix.
- **Process killed by the OS:** the service is `START_NOT_STICKY` (Android 14 doesn't let a location service restart itself from the background). Reopening Trakio offers Keep recording / Finish and save / Discard from the saved file; the lost time is a gap.
- **Battery:** when the app is battery-optimised, the record screen shows a short guide with a link to the battery settings. It's never required.
- Files live in `filesDir`, which `data_extraction_rules.xml` already excludes from backup and device transfer.

**Play Console before release:** declare the foreground service type *location* (user-initiated activity recording) with a short video, and list precise location in Data safety.

### Device checklist (M5 exit; M6 widens the device matrix — see `docs/m6-field-testing.md`)

1. `npm run android:sync`, then build and install a debug build on an Android 14+ phone.
2. Open Running → Record a run: allow precise location "While using the app"; the chip reaches "GPS ready".
3. Start; allow notifications; lock the screen; run 30 min with the phone in a pocket. Unlock: distance and time are right, and the route has no straight-line gaps.
4. Mid-run, swipe Trakio away from Recents, run 5 more min, reopen: "Recording · Return" shows and the run continues with every fix.
5. Force-stop Trakio from settings mid-run, reopen: "Unfinished run" is offered; Keep recording shows a gap for the stopped time.
6. Choose "Approximate" in app location settings: recording is blocked with "Precise location is off".
7. On a phone without Google Play services (if available), recording still works (provider `gps`).

## File export and import (milestone M7)

- **Plugins:** `@capacitor/share` and `@capacitor/filesystem` (both 9.x). After `npm install`, run `npm run android:sync` so Gradle picks them up. No new permissions: export writes to the app cache, import uses the WebView file picker (system document picker), which grants access to the one picked file.
- **Export:** run detail → *Export file* → TCX or GPX → *Share or save*. The file is written to `cache/exports/` and handed to the share sheet through the existing `${applicationId}.fileprovider` (`res/xml/file_paths.xml` already exposes `cache-path`). Files stay until the next launch so apps that read attachments late (Gmail drafts) still work; `cleanUpSharedFiles()` empties the folder at startup.
- **Import:** Running page → *Import file*. The picker is deliberately unfiltered on Android: Capacitor maps `accept` extensions through Android's MIME table, which doesn't know `.gpx`, `.tcx` or `.fit`, and an empty list would hide every file.
- **iOS (M12):** the same code works; check the share sheet and the Files picker on a device.

### Device checklist (M7)

1. Export a recorded run as TCX → share to Google Drive; open it on a computer and upload to Strava and Garmin Connect. Distance, laps, HR match the detail page.
2. Export as GPX → share to Gmail as an attachment; send; the attachment opens.
3. Import a FIT file from Downloads (e.g. `src/lib/running/files/__fixtures__/garmin-run-gps-hr.fit`, copied to the phone): preview shows 4.84 km; save; it appears in the run list and detail.
4. Import the same file again: *You've already imported this file*, with *Open it*.
5. Import a `.gpx.gz` from a Strava bulk export.
6. Cancel the share sheet: no error, no toast.

## Google Health / Health Connect (milestones M9, M10)

- Kotlin plugin `android/app/src/main/java/com/trakio/app/health/TrakioHealthConnectPlugin.kt`, registered in `MainActivity`. Kotlin is built into AGP 9 (no `kotlin-android` plugin); dependencies `androidx.health.connect:connect-client:1.1.0` and `kotlinx-coroutines-android:1.10.2` (`variables.gradle`).
- Manifest: `android.permission.health.*` read/write permissions, a `<queries>` entry for `com.google.android.apps.healthdata`, and `HealthPermissionsRationaleActivity` for the permission rationale (and Android 14+ permission usage). It opens `trakio_privacy_url` (`res/values/strings.xml`): set it to the published privacy policy.
- Nothing is requested at start-up. Running → **Google Health** (`/health`) connects, turns on saving and import-on-open, and runs **Sync now**.
- Device checklist: connect, deny, then grant; record a run → it appears in Health Connect with route; edit the title → updated, not duplicated; delete → removed; revoke write → run shows "Not sent…" and is sent after re-granting; import a watch run (with and without route access); confirm Trakio's own runs are never imported back.
- **Strength write (Phase 3D, opt-in):** the Google Health screen has a separate off-by-default switch for finished strength workouts. Only completed sessions with at least one logged set and positive duration are sent, as one `ExerciseSessionRecord` with type strength training and client id `trakio:<sessionId>:strength` (title, time range, timezone offset, notes; never sets/weights/bodyweight). The Kotlin plugin exposes `writeStrengthWorkout`; `deleteRun` also recognises the `strength` id kind. Queue/link state lives at `healthConnect:strengthLinks` and retries after permission denial or transient failures.
- Strength device checklist: finish a workout with strength export on → appears once; edit name → replaced not duplicated; delete → removed; revoke exercise write permission → link remains pending and sends after re-granting; confirm no strength record appears while the toggle is off; confirm sets/weights do not appear in Health Connect. **Verification status:** debug Kotlin compilation and APK assembly passed locally (`./gradlew :app:compileDebugKotlin :app:assembleDebug` with Temurin JDK 21.0.13.1+2 and Android SDK API 37). The release build/Android lint and the physical-device checklist above have **not** been run; run `npm run android:sync && (cd android && ./gradlew assembleRelease lint)` and the checklist on a physical Android device before claiming Phase 3D native completion.

## iOS run recorder (milestone M12)

- `ios/App/App/TrakioRunRecorderPlugin.swift` (same interface as Android) is registered by `TrakioBridgeViewController` (`CapacitorView.swift` uses it). Both files are in the Xcode project.
- Info.plist: `NSLocationWhenInUseUsageDescription`, `NSLocationTemporaryUsageDescriptionDictionary` (`RunRecording`), `NSMotionUsageDescription`, `UIBackgroundModes` = `location`. No "Always" permission.
- Files: Application Support/`recordings/` (excluded from backup). Recovery after a force-quit uses the same path as Android.
- Device checklist: the M6 routes A–C on a physical iPhone with the screen locked; force-quit mid-run → recovery; reduced accuracy → temporary full-accuracy prompt; Low Power Mode; elevation on a hilly route (barometer).

## Bluetooth heart-rate straps (milestone M13)

- Android: native GATT client (`HeartRateMonitor.java`) in the app process, kept alive by the recording service. Permissions `BLUETOOTH_SCAN` (with `neverForLocation`) and `BLUETOOTH_CONNECT` on Android 12+; older versions use location. The strap reconnects automatically if it drops.
- Browsers: Web Bluetooth (Chrome on Android/desktop). The Android WebView and iOS don't support it; iOS straps are not supported yet.
- Strap heart rate is kept in memory during the run (not in the recovery file).

## Run images (milestone M8)

- *Share image* on a run writes a PNG to `cache/exports/` and opens the share sheet (same path as M7 exports, cleaned on the next launch). No permissions.
- The map picture is an off-screen MapLibre map in the WebView; it needs WebGL and CORS-enabled tiles (M0 S4). Otherwise the image shows the route without a map.
- Device checks: share to WhatsApp, Instagram and Gmail; a marathon on a low-memory phone; airplane mode (route-only); light and dark theme.

## Field-test mode (milestone M6)

- Hidden diagnostics: on the record screen tap **"Before you start"** seven times → `/diagnostics`. Turn on *Keep raw recordings for export*.
- Files (app-private, excluded from backup): `files/recordings/<id>.jsonl` (fixes), `<id>.baro.jsonl` (barometer, ~1 Hz), `<id>.events.jsonl` (screen, Doze, power saver, Location switch, fused availability, battery, heartbeat, swipe-away, stop). With field-test mode on they move to `files/diagnostics/<id>/` instead of being deleted (newest 20).
- *Share trace* writes `cache/exports/trakio-diagnostics-<date>-<id8>.jsonl` (spike trace format) and opens the share sheet. The file contains the exact route.
- Developer shortcut: `adb exec-out run-as com.trakio.app ls files/diagnostics`.
- No new permissions: the barometer and battery level need none; Location-switch and screen broadcasts are registered at runtime with `RECEIVER_NOT_EXPORTED`.
- Protocol and commands: [`docs/m6-field-testing.md`](m6-field-testing.md).

## Platform requirements

- **Android:** JDK 21, Android SDK with API 37 build tools, and Android Studio
  or Gradle for building/running (`android/variables.gradle` sets minSdk 26,
  compile/target 37). The local machine used for Phase 1 had no Java runtime or
  Android SDK, so the Android Gradle build/APK was not executed here.
- **iOS:** Xcode with iOS 16+ deployment target. The project uses Swift Package
  Manager only; CocoaPods is not required. Signing/team must be configured in
  Xcode or CI before installing on a device or App Store.

## Verification (local snapshot, 2026-12-31)

Run from the repo root:

```bash
npx tsc -b
npm test -- --run
npm run lint
npm run build
npm run native:sync
npm run test:db
npm run test:restore
```

Results:

- Typecheck, lint, full Vitest suite (136 files / 1104 tests) and Vite
  production build pass.
- `npm run test:db` passes (94 database tests across 11 files on embedded PGlite).
- `npm run test:restore` passes (34 migrations; 21 rows across 25 public tables
  verified, audio schema cleanup verified).
- `npm run native:sync` rebuilt `dist` and synced both Android and iOS; both
  generated `capacitor.config.json` files contain the expected plugin list
  (App, Keyboard, Network, SplashScreen; SystemBars comes from core).
- Both native bundles contain `index.html` matching `dist/index.html` and the
  8 OCR files under `ocr/` (`worker.min.js`, three core JS/WASM pairs and
  `lang/eng.traineddata.gz`, ~22 MB total).
- iOS generic device build succeeds without signing:
  `xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build`.

Not verified locally:

- **Native CI pipeline:** `.github/workflows/native.yml` now builds Android
  (debug on PRs; signed release APK/AAB with `apksigner` verification when
  signing secrets are configured) and iOS (simulator on PRs; signed archive/IPA
  on release with signing secrets). Those jobs require GitHub-hosted runners
  and protected signing secrets and have not been executed in this local
  environment; `android/app/build.gradle` reads signing material only from
  environment/Gradle properties.
- **No local Android native build/run** — Java and the Android SDK are absent.
- **No simulator/device run** — `xcrun simctl` has no installed simulator
  runtime on this machine. Safe-area insets, native keyboard behaviour, back
  gestures, splash visuals, offline launch and on-device OCR should be checked
  on real Android/iOS hardware before release.
- **iOS OCR worker caveat:** Capacitor iOS serves the app from the
  `capacitor://` custom scheme. Service workers are skipped by design, but the
  tesseract.js Web Worker also needs a device smoke test to confirm the custom
  scheme can load `ocr/worker.min.js` and its core/WASM assets on the targeted
  iOS versions. All assets are bundled locally, so no network is needed.

## Suggested device checklist

1. Fresh install with airplane mode on: app launches offline to the shell;
   cached planner/run data, queued edits and draft exercises remain available.
2. Toggle connectivity off/on: offline pill updates and queued writes replay
   when online; resume the app from background to trigger foreground sync.
3. On Android and iOS: verify status/navigation bar contrast in light and dark
   themes and mode-specific themes, plus rotation, notch/Dynamic Island and
   gesture-bar insets.
4. Open a mode dialog, nested publish confirmation, user menu and week picker;
   hardware/gesture back closes the overlay first, then navigates back, then
   exits (Android) or stays put (iOS).
5. Take/choose a workout-list photo with the device offline and confirm OCR
   completes from bundled `/ocr` assets (and test cancel/retry/error states).
6. Confirm splash/icon rendering on light and dark launch backgrounds.
