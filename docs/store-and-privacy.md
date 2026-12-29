# Store, privacy and compliance (milestones M11, M12)

Drafts for the Play Console, App Store Connect and the privacy policy. They describe what the code in this repository does as of PLAN Revision 3.1; re-check them against the build you submit. **Not legal advice** — have the final privacy policy reviewed.

## 1. What Trakio collects for runs

| Data | When | Where it goes | Why |
|---|---|---|---|
| Precise location (GPS fixes, route) | Only while the user records a run, or warms up GPS on the record screen | Saved with the run to the user's Trakio account (Supabase, RLS per user); on the device until synced | Distance, pace, splits, route map |
| Barometer pressure | While recording, on phones that have one | Stored with the run (relative elevation) | Elevation gain |
| Heart rate, cadence | Imported files, Health Connect imports (and BLE straps, M13) | Stored with the run | Run detail, charts |
| Run details (title, notes, effort) | User input | Account | — |
| Health Connect exercise data | Only after the user connects on the Google Health screen | Read runs are saved to the account like any run; Trakio runs are written to Health Connect on the device | User-requested sync |
| Diagnostics traces (field-test mode) | Only when a tester turns on hidden field-test mode | Stays on the device; shared only by the user | Accuracy testing |
| Crash/error telemetry (optional) | Only when the build sets `VITE_TELEMETRY_ENDPOINT`; scrubbed error name/message/stack, pathname, app version, time, online flag | Sent to the configured error collector; never includes user ids, emails, tokens, query strings, notes or route geometry | Reliability |

Not collected: background location, location when not recording, advertising IDs, contacts. No data is sold or used for advertising. Exports (GPX/TCX) and images are generated on the device and never uploaded.

## 2. Privacy policy sections to add

- **Location.** Trakio uses your precise location only while you record a run (including the GPS warm-up on the record screen). It isn't used in the background otherwise and Trakio never requests "Allow all the time". Recorded routes are stored in your account so they appear on your other devices; delete a run to delete its route.
- **Health Connect (Android).** If you connect Trakio to Health Connect, Trakio can write the runs you record (session, route, distance, speed, heart rate, elevation gained) and read running sessions recorded by other apps (session, route if you allow it, distance, speed, heart rate, elevation, calories, cadence) from the last 30 days, only when you open Trakio or tap Sync now. Data read from Health Connect is saved to your Trakio account as runs. Trakio does not use Health Connect data for advertising, does not sell it, and does not share it with third parties. You can revoke access in Health Connect at any time; runs already imported stay in Trakio until you delete them.
- **Motion and fitness (iPhone).** The barometer is used to measure elevation while recording.
- **Retention and deletion.** Runs are kept until you delete them or your account. Deleting a run deletes its route, splits and samples from our servers; if it was saved to Health Connect, Trakio also deletes it there from that phone. You can delete your account in the app under **Settings → Delete account**; this removes your sign-in account and all of your workouts, runs, routes, mode data, feature requests and profile from the live database, and clears the app's local copy on that device. Shared exercise-library entries you created are kept for other users without your account link. Backup copies expire with the hosting provider's backup retention window.
- **Exports and images.** Created on your device; Trakio doesn't upload them. Shared files can contain your route.

Set the URL in `android/app/src/main/res/values/strings.xml` (`trakio_privacy_url`): Health Connect opens it from its permission screen.

## 3. Google Play

### Data safety form

| Data type | Collected | Shared | Optional | Purpose | Encrypted in transit | Deletable |
|---|---|---|---|---|---|---|
| Location → Precise location | Yes | No | Yes (only when recording) | App functionality | Yes | Yes |
| Health and fitness → Fitness info | Yes | No | Yes | App functionality | Yes | Yes |
| Health and fitness → Health info (heart rate) | Yes | No | Yes | App functionality | Yes | Yes |
| Personal info → Email (existing account) | Yes | No | No | Account management | Yes | Yes |

Location is processed "in the foreground" from Play's point of view (while-in-use permission with a foreground service started from the visible app).

### Foreground service (location) declaration

- Type: `location` (`FOREGROUND_SERVICE_LOCATION`).
- Use: *Run recording.* "The user starts recording a run from the record screen. The service collects GPS fixes while the run is recorded so it continues when the screen is locked. A notification is shown for the whole recording; it stops when the user finishes or discards the run. No location is collected otherwise."
- Video: record a short screen capture: open Record → wait for GPS → Start → lock screen → notification visible → unlock → Finish.

### Health Connect declaration

- Permissions requested: write exercise, exercise route, distance, speed, heart rate, elevation gained; read exercise, exercise routes, distance, speed, heart rate, elevation gained, total calories burned, steps cadence. No background read, no history read beyond the default window (Trakio reads the last 30 days).
- Justification per permission: writing shows the user's Trakio runs in their health data; reading imports runs recorded by their watch/other apps into their training log. Each permission maps to a field on the run detail page.
- Permission rationale screen: `HealthPermissionsRationaleActivity` (opens the privacy policy) for `ACTION_SHOW_PERMISSIONS_RATIONALE` and, on Android 14+, `VIEW_PERMISSION_USAGE`.

### Permissions in the manifest and why

`ACCESS_FINE_LOCATION`/`ACCESS_COARSE_LOCATION` (record), `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_LOCATION` (screen-locked recording), `POST_NOTIFICATIONS` (recording notification), `CAMERA` (existing workout-list scanning), `android.permission.health.*` (opt-in sync). Not declared: `ACCESS_BACKGROUND_LOCATION`.

## 4. App Store (M12)

### Privacy labels ("App Privacy")

- **Precise Location** — Linked to the user; App Functionality; not used for tracking.
- **Fitness** (route, distance, elevation) — Linked to the user; App Functionality.
- **Health** (heart rate from imported files) — Linked to the user; App Functionality.
- **Contact Info → Email** — Linked; App Functionality (account).
- Tracking: **No**.

### App Review notes (location)

"Trakio records runs. Location is requested 'While Using the App' and is used only while the user records a run from the Record screen. The `location` background mode keeps recording when the screen locks during a run; iOS shows the location indicator for the whole recording and updates stop when the run is finished. To test: sign in with the demo account, tap Running → Record a run, wait for 'GPS ready', tap Start, lock the device, walk for a minute, unlock, tap Finish."

Info.plist keys added: `NSLocationWhenInUseUsageDescription`, `NSLocationTemporaryUsageDescriptionDictionary` (`RunRecording`), `NSMotionUsageDescription`, `UIBackgroundModes` = `location`. Recording files live in Application Support with `isExcludedFromBackup`.

## 5. Web

- HTTPS is required for geolocation (already the case for the deployed site).
- `public/_headers` sets a strict Content-Security-Policy (self-hosted scripts with SHA-256 hashes for the inline snapshot boot script, no `unsafe-eval`; `style-src 'unsafe-inline'` is still required by inline React styles), HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy: strict-origin-when-cross-origin` and `Permissions-Policy: geolocation=(self), screen-wake-lock=(self), bluetooth=(self), camera=(self), microphone=(), payment=(), usb=()` for hosts that read it (Netlify, Cloudflare Pages); set the same header elsewhere. `tests/unit/securityHeaders.test.ts` and `node scripts/check-built-headers.mjs` fail if the CSP hashes drift from `src/lib/snapshotBoot.ts`.
- Error telemetry is off unless the deployment sets `VITE_TELEMETRY_ENDPOINT`; when enabled, payloads are allowlisted and scrubbed before sending (`src/lib/telemetry.ts`, `docs/observability.md`).
- The service worker ignores cross-origin requests, so map tiles, styles and glyphs are never put in the shell cache (tested in `serviceWorkerTiles.test.ts`).
