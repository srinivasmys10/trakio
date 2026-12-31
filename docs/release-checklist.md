# Release checklist (M11)

Use with PLAN §9 (acceptance criteria). Everything here needs a developer machine, real devices or store consoles — none of it can be checked by the automated tests alone.

## 1. Build and automated checks

```bash
npm install
npx tsc -b
npm test -- --run            # unit + field-trace replay
npm run lint
npm run build
npm run test:db              # 30 migrations, RLS (two users), RPCs/triggers/limits
npm run test:restore         # export/restore dry run (30 migrations)
npm run test:load            # synthetic large-table query budget check
npm run test:e2e             # Playwright browser smoke (needs Chrome/Chromium)
node scripts/check-built-headers.mjs
npm audit --omit=dev --audit-level=high
npm run test:integration     # RLS through PostgREST, local Supabase stack
npm run android:sync && (cd android && ./gradlew assembleRelease lint)
npm run ios:sync             # then Product → Archive in Xcode
```

## 2. Regression (manual, per platform)

| Area | Web (phone + desktop) | Android | iOS |
|---|---|---|---|
| Planner: days, copy/clear, completion, undo, OCR scan | ☐ | ☐ | ☐ |
| Strength: start from day/template, log sets/RPE/rest, finish offline, resume draft | ☐ | ☐ | ☐ |
| Strength templates: apply to week (confirmation on non-empty week), unmatched shown | ☐ | ☐ | ☐ |
| Strength analytics: PRs, volume, muscle sets, history; progression suggestions manual | ☐ | ☐ | ☐ |
| Strength import (Hevy/Strong CSV): preview, map unmatched, re-import skips already imported | ☐ | ☐ | ☐ |
| Data restore: preview counts, merge idempotent, replace requires confirmation; export/restore with gym places | ☐ | ☐ | ☐ |
| Workout share image: light/dark, notes off by default/toggle on, share/download, text fallback | ☐ | ☐ | ☐ |
| Gym places: create/edit/delete offline, place filters (strict off/on), plate calculator uses selected place | ☐ | ☐ | ☐ |
| Body measurements: all metrics, sides, blood-pressure diastolic, offline sync | ☐ | ☐ | ☐ |
| Running plans, free runs, stats, streaks, Arcade XP | ☐ | ☐ | ☐ |
| All 17 modes open and run lists link to run detail | ☐ | ☐ | ☐ |
| Offline: airplane mode edits sync once on reconnect | ☐ | ☐ | ☐ |
| Native back button closes dialogs before leaving pages | — | ☐ | — |
| Safe areas / notch, light and dark themes | ☐ | ☐ | ☐ |
| Service worker only on web production builds | ☐ | — | — |
| Record → save → detail → edit → delete → undo | ☐ | ☐ | ☐ |
| Export TCX/GPX, import GPX/TCX/FIT, share image | ☐ | ☐ | ☐ |
| Google Health: connect, run export/import, revoke, strength opt-in/write/edit/delete resync | — | ☐ | — |
| Sign-out during a recording asks first; data cleared | ☐ | ☐ | ☐ |

## 3. Security review

- [ ] RLS: every new table (`run_activities`, splits, streams, tombstones, `feature_requests`, `user_mode_state` revisions, `body_measurements`, `strength_sessions`, `strength_session_exercises`, `strength_sets`, `strength_session_tombstones`, `strength_progression_rules`, `gym_places`) — covered by DB tests; re-run against the production schema.
- [ ] Import/restore untrusted files are parsed on-device with size/row/schema caps and unsafe-key rejection; restore never deletes without explicit confirmed replace; share cards exclude body/health data unless explicitly allowed (currently never included) and notes are off by default.
- [ ] RPCs check `auth.uid()`; owner-limited security-definer RPCs (`delete_my_account`, `list_feature_requests`, `save_user_mode_state`, `delete_user_mode_state`, `save_run_activity`, `moderate_delete_feature_request`, `save_strength_session`, `delete_strength_session`) are tested for cross-user denial. `moderate_delete_feature_request` is executable only by `service_role`; strength session child tables revoke direct writes.
- [ ] Sign-out with an unfinished strength workout draft or active run recording warns first and clears local drafts on confirm.
- [ ] Feature requests expose `mine` instead of creator UUIDs through `list_feature_requests`; direct selects are limited to `id, body, created_at`.
- [ ] Production response includes the `public/_headers` CSP/security headers; inline boot-script hashes match `snapshotBoot.ts` (`tests/unit/securityHeaders.test.ts` + `scripts/check-built-headers.mjs`).
- [ ] Error telemetry is off unless `VITE_TELEMETRY_ENDPOINT` is intentionally set; payload scrubbing tests pass and no route/user/token data is sent.
- [ ] Field-test diagnostics off by default; exported traces only via the user's share sheet.
- [ ] Backup/PITR and Supabase alerts configured per `docs/runbook.md` and `docs/observability.md`; RPO/RTO acknowledged.

## 4. Field validation sign-off

- [ ] M6 accuracy, reliability and battery tables complete (`docs/m6-field-testing.md`).
- [ ] M4 web accuracy on two phones.
- [ ] M12 iOS on a physical iPhone: same routes as M6 (track A, road B, stationary C), screen locked; force-quit recovery; Low Power Mode.
- [ ] M8 map capture with the production tile provider (CORS) and M0 S4 sign-off.

## 5. Store submissions

- [ ] Privacy policy published with the sections in `docs/store-and-privacy.md`; URL in `trakio_privacy_url`.
- [ ] In-app account deletion (`Settings → Delete account`) tested on a disposable account; confirm rows are removed and the app returns to the auth gate.
- [ ] Shared exercise-library retention after account deletion matches the privacy policy.
- [ ] Play: Data safety, foreground-service (location) declaration with video, Health Connect declaration (R2).
- [ ] Play: internal testing → closed testing (≥ 2 weeks, 12+ testers if the account requires it) → staged production rollout 10% → 50% → 100%, watching crash-free rate and ANRs.
- [ ] App Store: privacy labels, review notes, TestFlight external testing, phased release.

## 6. Rollback

- Web: redeploy the previous build (the service worker updates on next load).
- Mobile: halt the staged rollout; recording data stays on the device until the next good build syncs it.
- Database: take a backup/PITR checkpoint before migrating. Prefer forward fixes over downgrades; never edit applied migrations. The M7 dedupe migration only replaces a function and can be reverted by re-applying the earlier definition. See `docs/runbook.md` for restore and incident steps.
