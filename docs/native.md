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

## Platform requirements

- **Android:** JDK 21, Android SDK with API 37 build tools, and Android Studio
  or Gradle for building/running (`android/variables.gradle` sets minSdk 26,
  compile/target 37). The local machine used for Phase 1 had no Java runtime or
  Android SDK, so the Android Gradle build/APK was not executed here.
- **iOS:** Xcode with iOS 16+ deployment target. The project uses Swift Package
  Manager only; CocoaPods is not required. Signing/team must be configured in
  Xcode or CI before installing on a device or App Store.

## Verification (2026-12-25)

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

- Typecheck, lint, full Vitest suite (55 files / 433 tests) and Vite
  production build pass.
- `npm run test:db` passes (31 database tests on embedded PGlite).
- `npm run test:restore` passes (15 rows across 13 public tables verified,
  audio schema cleanup verified).
- `npm run native:sync` rebuilt `dist` and synced both Android and iOS; both
  generated `capacitor.config.json` files contain the expected plugin list
  (App, Keyboard, Network, SplashScreen; SystemBars comes from core).
- Both native bundles contain `index.html` matching `dist/index.html` and the
  8 OCR files under `ocr/` (`worker.min.js`, three core JS/WASM pairs and
  `lang/eng.traineddata.gz`, ~22 MB total).
- iOS generic device build succeeds without signing:
  `xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build`.

Not verified here:

- **No Android native build/run** — Java and the Android SDK are absent.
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
