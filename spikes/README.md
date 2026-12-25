# M0 spikes — throwaway test kit

**Not production code.** Nothing here is imported by the app, built by `npm run build`, or shipped. It exists to answer the M0 questions in [PLAN.md §5](../PLAN.md#m0--foundations-and-spikes-35-days) on real devices before M1 starts. Delete the folder (or keep only the traces) once M0 is signed off.

| Folder | What it is | Spike |
|---|---|---|
| `android-gps/` | Standalone Android app (Java, no Capacitor): location foreground service, fused provider + platform GPS fallback, barometer, screen/battery/kill logging, WebView map test | S1, S2, S4 (WebView) |
| `web-gps/` | Single HTML page: high-accuracy `watchPosition`, Screen Wake Lock, hidden-tab gap logging, trace + GPX download | S3 |
| `map-capture/` | Single HTML page: MapLibre + OpenFreeMap render, CORS-safe canvas capture, composite PNG, canvas size limits | S4 |
| `analyze/analyze-trace.mjs` | Node script (no dependencies) that scores traces from both recorders against PLAN §3.5.6. Try it: `node spikes/analyze/analyze-trace.mjs spikes/analyze/sample-web-trace.jsonl` (a 2-minute simulated web trace with a hidden-tab gap) | all |

Both recorders write the same **JSONL trace format**, which becomes the M1 test fixtures:

```
{"type":"header","platform":"android"|"web","device":"…","mode":"fused"|"gps"|"browser","preciseGranted":true,"backgroundLocationGranted":false,…}
{"type":"fix","t_ms":1000,"wall":1766700001000,"lat":51.5,"lon":-0.15,"acc":4.2,"speed":3.1,"bearing":87,"alt":31.2,"altEllipsoid":78.4,"vAcc":3,"mock":false,"provider":"fused"}
{"type":"baro","t_ms":1000,"hPa":1012.8}
{"type":"event","t_ms":60000,"name":"screen_off"}     // also screen_on, hidden, visible, frozen, wakelock_*, task_removed, battery, heartbeat, stop …
```

`t_ms` is milliseconds since the start on a **monotonic clock** (Android `elapsedRealtimeNanos`, browser `performance.now()`), as PLAN §3.3 requires. A trace with no `stop` event means the process or tab was killed.

---

## S1 — Android toolchain (½ day)

1. Install **JDK 21** and **Android Studio** with **SDK Platform 37** (matches `android/variables.gradle`). Set `ANDROID_HOME`, or let Android Studio create `local.properties`.
2. Prove the **main app** builds for the first time (it never has — see `docs/native.md`):
   ```bash
   npm install
   npm run android:sync
   cd android && ./gradlew assembleDebug && ./gradlew installDebug
   ```
3. Build and install the **spike app** (uses the same Gradle wrapper and AGP version as the main app):
   ```bash
   cd spikes/android-gps
   ./gradlew installDebug
   ```
   If the wrapper JAR is missing, run `gradle wrapper` once or open the folder in Android Studio.

**Pass:** both apps install and launch on a physical Android 14+ phone. Record any toolchain fixes in PLAN §10.

## S2 — Android screen-locked recording without background location (1–2 days)

Open **Trakio GPS spike** on the phone.

1. Tap **1. Request…**. Choose **Precise** and **While using the app**. Allow notifications. The status shows `Background location: not granted (expected)` — the app doesn't even declare that permission.
2. Go outdoors with open sky. Type a label, tap **2a. Start — fused**, wait for the notification, then **lock the screen** and put the phone in a pocket.
3. Run or walk the tests below, unlock, tap **3. Stop**.
4. Pull the trace (the screen lists file names) and analyse it:
   ```bash
   adb exec-out run-as com.trakio.spike.gps cat files/traces/<name>.jsonl > <name>.jsonl
   node spikes/analyze/analyze-trace.mjs <name>.jsonl --reference-km 5 --row --gpx <name>.gpx
   ```
   Open the GPX in any GPX viewer to eyeball the route.

| Test | How | Pass |
|---|---|---|
| S2.1 Screen-locked 30 min (fused) | Reference route (see S5), screen locked throughout | Screen-off coverage ≥ 95%, clean stop, median accuracy ≤ 8 m, distance within ±2% |
| S2.2 Platform GPS provider | Same route, **2b** button | Same targets; compare with S2.1 to size the no-Play-services fallback |
| S2.3 Stationary 5 min | Stand still in open sky, screen locked | `--stationary`: filtered drift < 20 m |
| S2.4 Aggressive OEM | S2.1 on Samsung/Xiaomi/OnePlus with **default** battery settings, then again after allowing unrestricted battery | Note coverage drop and any kill (no `stop` event) |
| S2.5 Swipe away | Start, swipe the app out of Recents, walk 5 min, reopen, stop | `task_removed` logged, fixes continue after it |
| S2.6 Approximate only | In App settings set location to Approximate, record 2 min | Record what accuracy values arrive — this sizes the "approximate" detection in §3.5.3 |
| S2.7 Battery | 60 min run, screen off, start ≥ 80% charge, not charging | Report `%/h`; target set in M6 |
| S2.8 Barometer | Any hilly route | Compare GPS vs barometer elevation gain in the report |

## S3 — Web GPS with the screen on (1 day)

Geolocation needs a secure context.

- **Chrome on Android (USB):** `npx vite spikes/web-gps --port 5174`, then `adb reverse tcp:5174 tcp:5174` and open `http://localhost:5174` on the phone (localhost counts as secure).
- **Safari on iPhone / any phone without USB:** host the folder over HTTPS — e.g. drag `spikes/web-gps` onto Netlify Drop for a temporary URL. Delete the site afterwards.

| Test | How | Pass |
|---|---|---|
| S3.1 Screen on, 20 min | Reference route, Start, keep the page visible | Visible coverage ≥ 95%, median accuracy ≤ 12 m, distance within ±3%, `wakelock_acquired` logged |
| S3.2 Screen lock | During S3.1, lock the screen for 2 min | `hidden` event + a gap marked "page hidden"; **no straight-line distance** across it |
| S3.3 Tab switch | Switch to another app for 1 min | As S3.2; note whether Chrome logs `frozen` |
| S3.4 Home-screen mode (iOS) | Add to Home Screen, repeat S3.1 | Note whether the wake lock holds (historically buggy on older iOS) |
| S3.5 Desktop | Open on a laptop | Desktop banner shows; accuracy values recorded for §3.5.3 |
| S3.6 Stationary 5 min | Phone still, screen on | `--stationary`: drift < 30 m |
| S3.7 Reload | Reload mid-run | "RECOVERED interrupted trace" message; trace downloads |

Download the `.jsonl` and run the analyzer with `--target web`.

## S4 — Map render and snapshot capture (½ day)

- **Browsers:** serve `spikes/map-capture` the same way as S3 (`npx vite spikes/map-capture --port 5175`) and open it in Chrome Android, Safari iOS and a desktop browser.
- **Android WebView:** in the spike app tap **S4: Map capture test in WebView**. It serves the page from an `https://` app origin, like Capacitor does. Use `chrome://inspect` on the desktop for console output.

**Pass:** style and tiles settle in < 10 s on mobile data; `toDataURL` and the composite PNG succeed (not tainted); the captured map is not blank; note the largest 2D canvas height that works (decides the snapshot's multi-column layout). Use **Copy results** and paste the output into PLAN §10.

Known by design: the attribution control and DOM markers are HTML, not canvas, so the snapshot renderer must draw markers as map layers and draw attribution text itself (the composite does both).

## S5 — Reference routes and device (½ day)

Choose two routes and keep them for M4/M6/M12:

1. **Track:** a 400 m track, 10 laps in lane 1 = 4.00 km (GPS usually reads slightly long — that's what we measure).
2. **Loop:** a ~5 km loop measured with a measuring wheel or a certified course, or the average of 3 recordings from a dedicated GPS watch.

Record every reference run **simultaneously** with the reference device and keep both files. Traces that pass become fixtures in `src/lib/running/__fixtures__/` in M1.

## S6 — Decisions to record in PLAN §10

- FIT export in v1? (Default: no; FIT **import** stays in scope.)
- FIT decoder for import — candidates: Garmin's official JavaScript FIT SDK (`@garmin/fitsdk`) or `fit-file-parser`; check licence, bundle size and lazy-loading.
- Map tile provider: confirm OpenFreeMap's usage terms and attribution text, or pick another free provider. Keep the style URL configurable.
- Starting values for `accuracyConstants.ts` (accuracy cut-off, jitter thresholds, auto-pause speeds) from S2/S3 traces.

## Moved out of M0

- **Health Connect availability and route-consent spike** now opens **M9** (release R2). R1 doesn't depend on it, and it needs Kotlin in the app module, which M5 adds anyway.

## Distance rules in the analyzer

> **Superseded by M1.** The production engine is `src/lib/running/trackProcessing.ts` (tuned values differ, e.g. 1.5× accuracy chords and a 15 s browser speed window). Use the analyzer for quick field checks; for the real score, copy traces into `src/lib/running/__fixtures__/` (see its README) and run the replay test.

`analyze-trace.mjs` and `web-gps/index.html` contain the same copy of a small prototype of the M1 engine (`SPIKE_RULES`, `createDistanceTracker`): accuracy and jump rejection, gap segmentation, accuracy-weighted 3-point smoothing, "moving" from GPS speed (or from the smoothed track over 10 s in browsers), short chords while moving and a large threshold while stopped. On synthetic noisy traces it gave ~1% error on Android-like data, ~2% on browser-like data, and no drift when stationary with GPS speed available. These numbers are from simulated noise only; the real calibration is what S2/S3 are for. If you change the rules, change both copies.
