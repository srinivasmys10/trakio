# Release checklist (M11)

Use with PLAN §9 (acceptance criteria). Everything here needs a developer machine, real devices or store consoles — none of it can be checked by the automated tests alone.

## 1. Build and automated checks

```bash
npm install
npx tsc -b
npm test -- --run            # unit + field-trace replay
npm run lint
npm run build
npm run test:db              # migrations, RLS (two users), save/dedupe RPCs
npm run test:restore
npm run test:integration     # RLS through PostgREST, local Supabase stack
npm run android:sync && (cd android && ./gradlew assembleRelease lint)
npm run ios:sync             # then Product → Archive in Xcode
```

## 2. Regression (manual, per platform)

| Area | Web (phone + desktop) | Android | iOS |
|---|---|---|---|
| Planner: days, copy/clear, completion, undo, OCR scan | ☐ | ☐ | ☐ |
| Running plans, free runs, stats, streaks, Arcade XP | ☐ | ☐ | ☐ |
| All 17 modes open and run lists link to run detail | ☐ | ☐ | ☐ |
| Offline: airplane mode edits sync once on reconnect | ☐ | ☐ | ☐ |
| Native back button closes dialogs before leaving pages | — | ☐ | — |
| Safe areas / notch, light and dark themes | ☐ | ☐ | ☐ |
| Service worker only on web production builds | ☐ | — | — |
| Record → save → detail → edit → delete → undo | ☐ | ☐ | ☐ |
| Export TCX/GPX, import GPX/TCX/FIT, share image | ☐ | ☐ | ☐ |
| Google Health: connect, export, edit/delete resync, import, revoke | — | ☐ | — |
| Sign-out during a recording asks first; data cleared | ☐ | ☐ | ☐ |

## 3. Security review

- [ ] RLS: every new table (`run_activities`, splits, streams, tombstones) — covered by `tests/db/runActivities.test.ts` cross-user cases; re-run against the production schema.
- [ ] RPCs are `security invoker` and check `auth.uid()`; `save_run_activity` refuses another user's id.
- [ ] No route data in logs, analytics or crash reports.
- [ ] Field-test diagnostics off by default; exported traces only via the user's share sheet.

## 4. Field validation sign-off

- [ ] M6 accuracy, reliability and battery tables complete (`docs/m6-field-testing.md`).
- [ ] M4 web accuracy on two phones.
- [ ] M12 iOS on a physical iPhone: same routes as M6 (track A, road B, stationary C), screen locked; force-quit recovery; Low Power Mode.
- [ ] M8 map capture with the production tile provider (CORS) and M0 S4 sign-off.

## 5. Store submissions

- [ ] Privacy policy published with the sections in `docs/store-and-privacy.md`; URL in `trakio_privacy_url`.
- [ ] Play: Data safety, foreground-service (location) declaration with video, Health Connect declaration (R2).
- [ ] Play: internal testing → closed testing (≥ 2 weeks, 12+ testers if the account requires it) → staged production rollout 10% → 50% → 100%, watching crash-free rate and ANRs.
- [ ] App Store: privacy labels, review notes, TestFlight external testing, phased release.

## 6. Rollback

- Web: redeploy the previous build (the service worker updates on next load).
- Mobile: halt the staged rollout; recording data stays on the device until the next good build syncs it.
- Database: migrations are additive; the M7 dedupe migration only replaces a function and can be reverted by re-applying the earlier definition.
