# Release checklist (M11)

Use with PLAN §9 (acceptance criteria). Everything here needs a developer machine, real devices or store consoles — none of it can be checked by the automated tests alone.

## 1. Build and automated checks

```bash
npm install
npx tsc -b
npm test -- --run            # unit + field-trace replay
npm run lint
npm run build
npm run test:db              # 34 migrations, RLS (two users), RPCs/triggers/limits
npm run test:restore         # export/restore dry run (34 migrations, 21 rows / 25 public tables)
npm run test:load            # synthetic large-table query budget check
npm run test:e2e             # mocked Playwright desktop + mobile viewports
npm run test:e2e:pwa         # production-build manifest/service-worker offline launch
node scripts/check-built-headers.mjs
npm run check:pwa
npm run check:docs
npm audit --omit=dev --audit-level=high
npm run test:integration     # live RLS/RPC/restore through PostgREST (local or test project)
npm run test:e2e:real        # live-backend Playwright (auth, offline replay, restore, deletion)
npm run android:sync && (cd android && ./gradlew assembleRelease lint)
npm run ios:sync             # then Product → Archive in Xcode / Native builds workflow
```

## 2. Deployment and recovery evidence (external/protected environments)

These steps require protected repository environments and external project/host
access; CI workflows and scripts are checked in, but each item must be executed
and recorded per release.

- [ ] Protected GitHub `production` environment has required reviewers and
      secrets configured per `docs/runbook.md` §8 (`PRODUCTION_URL`,
      `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`, `SUPABASE_DB_URL`, staging smoke
      secrets, Android/iOS signing secrets).
- [ ] `Deploy web` workflow completes; `scripts/ci/smoke-web.mjs` verifies live
      CSP/HSTS/frame/content-type headers, SPA fallback, manifest and service
      worker against the deployed URL. Record run URL/commit.
- [ ] `Rollback web` workflow redeploys a known-good tag and its smoke test
      passes; record tag, run URL and service-worker update observation.
- [ ] `Apply database migrations` workflow dry-run, pre-migration backup
      checkpoint artifact, applied migration list and post-migration object
      verification pass. Record artifact/run URL.
- [ ] Supabase backup tier/retention and PITR status recorded; restore drill
      into a fresh project/branch completed and verified within the documented
      RTO/RPO.
- [ ] Supabase and host alert destinations confirmed with a delivered test
      alert; synthetic `/` monitor active.
- [ ] `Native builds` workflow produces signed Android APK/AAB (apksigner
      verified) and iOS archive/IPA; install both on real hardware and record
      device/OS/build hash plus the `docs/native.md` device checklist results.
- [ ] Telemetry endpoint configured to an approved collector, or off-state
      explicitly accepted with alternative monitoring documented.

## 3. Regression (manual, per platform)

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

## 4. Security review

- [ ] RLS: every new table (`run_activities`, splits, streams, tombstones, `feature_requests`, `user_mode_state` revisions, `body_measurements`, `strength_sessions`, `strength_session_exercises`, `strength_sets`, `strength_session_tombstones`, `strength_progression_rules`, `gym_places`) — covered by DB tests; re-run against the production schema.
- [ ] Import/restore untrusted files are parsed on-device with size/row/schema caps and unsafe-key rejection; restore never deletes without explicit confirmed replace; share cards exclude body/health data unless explicitly allowed (currently never included) and notes are off by default.
- [ ] RPCs check `auth.uid()`; owner-limited security-definer RPCs (`delete_my_account`, `list_feature_requests`, `save_user_mode_state`, `delete_user_mode_state`, `save_run_activity`, `moderate_delete_feature_request`, `save_strength_session`, `delete_strength_session`) are tested for cross-user denial. `moderate_delete_feature_request` is executable only by `service_role`; strength session child tables revoke direct writes.
- [ ] Sign-out with an unfinished strength workout draft or active run recording warns first and clears local drafts on confirm.
- [ ] Feature requests expose `mine` instead of creator UUIDs through `list_feature_requests`; direct selects are limited to `id, body, created_at`.
- [ ] Production response includes the `public/_headers` CSP/security headers; inline boot-script hashes match `snapshotBoot.ts` (`tests/unit/securityHeaders.test.ts` + `scripts/check-built-headers.mjs`).
- [ ] Error telemetry is off unless `VITE_TELEMETRY_ENDPOINT` is intentionally set; payload scrubbing tests pass and no route/user/token data is sent.
- [ ] Field-test diagnostics off by default; exported traces only via the user's share sheet.
- [ ] Backup/PITR and Supabase alerts configured per `docs/runbook.md` and `docs/observability.md`; RPO/RTO acknowledged.
- [ ] Local `.env` contains only the anon key (no service-role secret), is mode
      `0600`/ignored, and any previously exposed service-role key has been
      rotated/revoked and audited.

## 5. Field validation sign-off

- [ ] M6 accuracy, reliability and battery tables complete (`docs/m6-field-testing.md`).
- [ ] M4 web accuracy on two phones.
- [ ] M12 iOS on a physical iPhone: same routes as M6 (track A, road B, stationary C), screen locked; force-quit recovery; Low Power Mode.
- [ ] M8 map capture with the production tile provider (CORS) and M0 S4 sign-off.

## 6. Store submissions

- [ ] Privacy policy published with the sections in `docs/store-and-privacy.md`; URL in `trakio_privacy_url`.
- [ ] In-app account deletion (`Settings → Delete account`) tested on a disposable account; confirm rows are removed and the app returns to the auth gate.
- [ ] Shared exercise-library retention after account deletion matches the privacy policy.
- [ ] Play: Data safety, foreground-service (location) declaration with video, Health Connect declaration (R2).
- [ ] Play: internal testing → closed testing (≥ 2 weeks, 12+ testers if the account requires it) → staged production rollout 10% → 50% → 100%, watching crash-free rate and ANRs.
- [ ] App Store: privacy labels, review notes, TestFlight external testing, phased release.

## 7. Rollback

- Web: run the `Rollback web` workflow with the previous known-good tag; smoke
  test verifies headers/manifest/service worker (the service worker updates on
  next load).
- Mobile: halt the staged rollout; recording data stays on the device until the next good build syncs it.
- Database: take a backup/PITR checkpoint before migrating. Prefer forward fixes over downgrades; never edit applied migrations. The M7 dedupe migration only replaces a function and can be reverted by re-applying the earlier definition. See `docs/runbook.md` for restore and incident steps.
