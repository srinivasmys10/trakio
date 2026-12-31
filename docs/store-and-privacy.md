# Store, privacy and compliance (milestones M11, M12)

Drafts for the Play Console, App Store Connect and the privacy policy. They describe what the code in this repository does as of PLAN Revision 3.1; re-check them against the build you submit. **Not legal advice** — have the final privacy policy reviewed.

## 1. What Trakio collects

| Data | When | Where it goes | Why |
|---|---|---|---|
| Precise location (GPS fixes, route) | Only while the user records a run, or warms up GPS on the record screen | Saved with the run to the user's Trakio account (Supabase, RLS per user); on the device until synced | Distance, pace, splits, route map |
| Barometer pressure | While recording, on phones that have one | Stored with the run (relative elevation) | Elevation gain |
| Heart rate, cadence | Imported files, Health Connect imports (and BLE straps, M13) | Stored with the run | Run detail, charts |
| Run details (title, notes, effort) | User input | Account | — |
| Health Connect exercise data | Only after the user connects on the Google Health screen and turns on each opt-in | Read runs are saved to the account like any run; Trakio runs and finished strength workouts (when their separate opt-in is on) are written to Health Connect on the device | User-requested sync |
| Exercise library entries (names, descriptions, structured muscles, equipment, difficulty, instructions, aliases) | When a user adds or edits a library exercise | Shared library in the account (Supabase, RLS per user for writes; readable by signed-in users) | Planner and day builders |
| Strength workout logs (session name, timestamps, timezone/local date, notes, deload flag, exercise names, sets, reps, weight, RPE/RIR, rest, set notes) | User input while logging a workout | Saved in the user's Trakio account (`strength_sessions`, `strength_session_exercises`, `strength_sets`, owner-only RLS; writes only through owner-scoped RPCs); local draft on the device until finished | Set-by-set strength logging, history, PRs and progression suggestions |
| Gym places and equipment profiles (name, equipment, plates, bar weight, dumbbells) | User input | Saved in the user's Trakio account (`gym_places`, owner-only RLS) and cached on the device | Exercise filtering, plate and warm-up calculators |
| Body measurements (bodyweight, neck, shoulders, chest, upper arm, forearm, waist, hips, thigh, calf, body fat, blood pressure, resting pulse; optional side and note) | User input | Saved in the user's Trakio account (`body_measurements`, owner-only RLS); on the device until synced | Personal tracking and trend charts — informational, not medical advice |
| Data export file (JSON) | Only when the user chooses **Export my data** | Generated on the device and written only to the user's chosen share/download destination; never uploaded by Trakio | User-controlled backup of profile, planner, owned library entries, splits, optional mode data, body measurements, strength workout history and gym places |
| Workout import files (Hevy/Strong CSV) and restore files (Trakio JSON) | Only when the user chooses a file on the Import or Data screen | Read on the device and never uploaded by Trakio; parsed workouts/restored rows are saved to the user's account | Importing history and restoring a backup |
| Offline cache and pending changes | While the app is used or offline | Device storage (IndexedDB): cached planner/library/body/strength data, local exercise drafts, the unfinished strength workout draft and queued changes; cleared on sign-out/account cleanup | Offline use and sync |
| Diagnostics traces (field-test mode) | Only when a tester turns on hidden field-test mode | Stays on the device; shared only by the user | Accuracy testing |
| Crash/error telemetry (optional) | Only when the build sets `VITE_TELEMETRY_ENDPOINT`; scrubbed error name/message/stack, pathname, app version, time, online flag | Sent to the configured error collector; never includes user ids, emails, tokens, query strings, notes or route geometry | Reliability |

Not collected: background location, location when not recording, advertising IDs, contacts. Body measurement values, set/rep/note text and export contents are never placed in telemetry or logs. No data is sold or used for advertising. Exports (JSON, GPX/TCX) and images are generated on the device and never uploaded.

## 2. Privacy policy sections to add

- **Location.** Trakio uses your precise location only while you record a run (including the GPS warm-up on the record screen). It isn't used in the background otherwise and Trakio never requests "Allow all the time". Recorded routes are stored in your account so they appear on your other devices; delete a run to delete its route.
- **Health Connect (Android).** If you connect Trakio to Health Connect, Trakio can write the runs you record (session, route, distance, speed, heart rate, elevation gained) and read running sessions recorded by other apps (session, route if you allow it, distance, speed, heart rate, elevation, calories, cadence) from the last 30 days, only when you open Trakio or tap Sync now. Data read from Health Connect is saved to your Trakio account as runs. A separate, off-by-default opt-in can also write finished strength workouts to Health Connect as strength-training exercise sessions: the workout name, start/end time, timezone offset and session notes only — never sets, weights, bodyweight or body measurements. Editing a workout replaces that Health Connect record by its stable Trakio client record id; deleting a Trakio workout (including when you delete one already saved) removes it from Health Connect on that phone. Trakio does not use Health Connect data for advertising, does not sell it, and does not share it with third parties. You can revoke access in Health Connect at any time; runs already imported stay in Trakio until you delete them.
- **Motion and fitness (iPhone).** The barometer is used to measure elevation while recording.
- **Strength workouts.** Sessions you log, including exercises, sets, reps, weights, RPE/RIR, rest, set notes and deload flags, are stored in your Trakio account so they sync across your devices, and are visible only to you. They are used for your workout history, personal records and optional progression suggestions; they are not shared with third parties or used for advertising, and logging a workout does not by itself change your planner or Arcade XP. You can edit or delete individual workouts in the app, and deleting your account removes all of them. An unfinished workout draft stays on the device until you finish or discard it.
- **Body measurements and training library.** Bodyweight, tape measurements, body-fat percentage and optional blood pressure or resting pulse you enter (including left/right side and notes) are stored in your Trakio account so they sync across your devices, and are shown only to you. They are used for personal tracking and trends only; they are not medical advice, not shared with third parties and not used for advertising. You can edit or delete any entry in the app, and deleting your account removes all of them. Custom exercise-library entries you create are readable by other signed-in users, are not linked to your account after deletion, and include the structured metadata you enter (muscles, equipment, instructions, aliases).
- **Retention and deletion.** Runs are kept until you delete them or your account. Deleting a run deletes its route, splits and samples from our servers; if it was saved to Health Connect, Trakio also deletes it there from that phone. Deleting a strength workout removes its exercises and sets, records a deletion marker so a delayed offline copy cannot restore it, and removes the matching record from Health Connect if strength export was on for that device. Gym places are yours alone and are removed with your account. You can delete your account in the app under **Settings → Delete account**; this removes your sign-in account and all of your workouts, strength sessions and progression rules, gym places, runs, routes, mode data, body measurements, feature requests and profile from the live database, and clears the app's local copy and offline caches on that device. Shared exercise-library entries you created are kept for other users without your account link. Backup copies expire with the hosting provider's backup retention window.
- **Exports and images.** Created on your device; Trakio doesn't upload them. The **Settings → Tools & data → Export my data** JSON export includes your profile, planner slots and completions, owned exercise-library entries, saved splits, optional saved mode data, body measurements, your strength workout history and gym places. Optional sections are omitted with a warning when the file would exceed the size cap. **Restore from backup** validates a Trakio JSON file on the device before writing; merging adds missing rows without deleting existing data, while replacing deletes the restorable rows only after you confirm. CSV imports (Hevy/Strong) are parsed on the device; unmatched exercises are reviewed before anything is saved, and re-importing the same file skips already-imported workouts. Exported files can contain personal training and body data, so share them only with destinations you trust. GPX/TCX run exports can contain your route.
- **Workout share images.** Session share cards are drawn on your device and only go to the app or destination you choose. They include workout details and optional PR badges; notes are excluded unless you turn them on, and bodyweight or health data is never included.
- **Offline storage.** Planner, library, body-measurement, strength-workout and gym-place caches, local exercise drafts, the unfinished strength workout draft and pending offline changes are stored on your device until they sync or you sign out/delete your account.

Set the URL in `android/app/src/main/res/values/strings.xml` (`trakio_privacy_url`): Health Connect opens it from its permission screen.

## 3. Google Play

### Data safety form

| Data type | Collected | Shared | Optional | Purpose | Encrypted in transit | Deletable |
|---|---|---|---|---|---|---|
| Location → Precise location | Yes | No | Yes (only when recording) | App functionality | Yes | Yes |
| Health and fitness → Fitness info | Yes | No | Yes | App functionality | Yes | Yes |
| Health and fitness → Health info (heart rate) | Yes | No | Yes | App functionality | Yes | Yes |
| Health and fitness → Fitness info (user-entered bodyweight, tape measurements, body fat, blood pressure/pulse) | Yes | No | Yes | App functionality (personal tracking/trends; not medical) | Yes | Yes |
| Health and fitness → Fitness info (workout logs: exercises, sets, reps, weight, RPE) | Yes | No | Yes | App functionality (workout history, PRs, progression) | Yes | Yes |
| Health and fitness → Fitness info (strength workouts optionally written to Health Connect: name, time range, notes) | Yes | No | Yes | App functionality (user-requested Health Connect sync) | Yes | Yes |
| App activity → Other user-generated content (custom exercise entries, planner notes, workout notes) | Yes | No | Yes | App functionality | Yes | Yes |
| Personal info → Email (existing account) | Yes | No | No | Account management | Yes | Yes |

Location is processed "in the foreground" from Play's point of view (while-in-use permission with a foreground service started from the visible app).

### Foreground service (location) declaration

- Type: `location` (`FOREGROUND_SERVICE_LOCATION`).
- Use: *Run recording.* "The user starts recording a run from the record screen. The service collects GPS fixes while the run is recorded so it continues when the screen is locked. A notification is shown for the whole recording; it stops when the user finishes or discards the run. No location is collected otherwise."
- Video: record a short screen capture: open Record → wait for GPS → Start → lock screen → notification visible → unlock → Finish.

### Health Connect declaration

- Permissions requested: write exercise, exercise route, distance, speed, heart rate, elevation gained; read exercise, exercise routes, distance, speed, heart rate, elevation gained, total calories burned, steps cadence. No background read, no history read beyond the default window (Trakio reads the last 30 days).
- Justification per permission: writing shows the user's Trakio runs in their health data and, when the separate strength opt-in is on, completed strength workouts as strength-training exercise sessions; reading imports runs recorded by their watch/other apps into their training log. Each permission maps to a field on the run detail page or strength session. Strength write reuses `exercise_write`; set/weight detail is not written to Health Connect.
- Permission rationale screen: `HealthPermissionsRationaleActivity` (opens the privacy policy) for `ACTION_SHOW_PERMISSIONS_RATIONALE` and, on Android 14+, `VIEW_PERMISSION_USAGE`.

### Permissions in the manifest and why

`ACCESS_FINE_LOCATION`/`ACCESS_COARSE_LOCATION` (record), `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_LOCATION` (screen-locked recording), `POST_NOTIFICATIONS` (recording notification), `CAMERA` (existing workout-list scanning), `android.permission.health.*` (opt-in sync). Not declared: `ACCESS_BACKGROUND_LOCATION`.

## 4. App Store (M12)

### Privacy labels ("App Privacy")

- **Precise Location** — Linked to the user; App Functionality; not used for tracking.
- **Fitness** (route, distance, elevation) — Linked to the user; App Functionality.
- **Health** (heart rate from imported files) — Linked to the user; App Functionality.
- **Fitness** (user-entered bodyweight, body measurements and workout logs) — Linked to the user; App Functionality; not used for tracking; not medical advice.
- **User Content** (custom exercise entries, planner notes and workout notes) — Linked; App Functionality.
- **Contact Info → Email** — Linked; App Functionality (account).
- Tracking: **No**.

### App Review notes (location)

"Trakio records runs. Location is requested 'While Using the App' and is used only while the user records a run from the Record screen. The `location` background mode keeps recording when the screen locks during a run; iOS shows the location indicator for the whole recording and updates stop when the run is finished. To test: sign in with the demo account, tap Running → Record a run, wait for 'GPS ready', tap Start, lock the device, walk for a minute, unlock, tap Finish."

Info.plist keys added: `NSLocationWhenInUseUsageDescription`, `NSLocationTemporaryUsageDescriptionDictionary` (`RunRecording`), `NSMotionUsageDescription`, `UIBackgroundModes` = `location`. Recording files live in Application Support with `isExcludedFromBackup`.

## 5. Web

- HTTPS is required for geolocation (already the case for the deployed site).
- `public/_headers` sets a strict Content-Security-Policy (self-hosted scripts with SHA-256 hashes for the inline snapshot boot script, no `unsafe-eval`; `style-src 'unsafe-inline'` is still required by inline React styles), HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy: strict-origin-when-cross-origin` and `Permissions-Policy: geolocation=(self), screen-wake-lock=(self), bluetooth=(self), camera=(self), microphone=(), payment=(), usb=()` for hosts that read it (Netlify, Cloudflare Pages); set the same header elsewhere. `tests/unit/securityHeaders.test.ts` and `node scripts/check-built-headers.mjs` fail if the CSP hashes drift from `src/lib/snapshotBoot.ts`.
- Error telemetry is off unless the deployment sets `VITE_TELEMETRY_ENDPOINT`; when enabled, payloads are allowlisted and scrubbed before sending (`src/lib/telemetry.ts`, `docs/observability.md`).
- Data exports are generated in the browser and downloaded through the user's normal browser download/share flow; no export bytes are sent to a Trakio server.
- The service worker ignores cross-origin requests, so map tiles, styles and glyphs are never put in the shell cache (tested in `serviceWorkerTiles.test.ts`).
