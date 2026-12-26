# M6 — Android hardening and field accuracy validation

Plan and protocol for milestone M6 ([PLAN.md §5](../PLAN.md#m6--android-hardening-and-field-accuracy-validation-811-days)).
The goal is evidence: every §3.5.6 Android target measured on real phones,
outdoors, against a known distance, plus a reliability checklist with no lost
or duplicated runs. Web (M4) uses the same routes and tooling where it applies.

**Prerequisites:** M5 builds and installs (`./gradlew installDebug` passes, PLAN §10 S1), and the M5 device checklist in `docs/native.md` has been run once on one phone. M6 does not start on a build that has never recorded a run.

---

## 1. Phases

| Phase | What | Who / where | Effort |
|---|---|---|---|
| **M6a Tooling** | Field-test mode (raw trace + event log + export), barometer in the service, location on/off and background-restriction detection, fixture replay tests, tuning sweep script, trace trimming | Code (sandbox + dev machine) | 2–3 d |
| **M6b Baseline field sessions** | Accuracy routes A–E on the primary phone; reliability scenarios R1–R14 | Outdoors, primary phone + reference watch | 2 d (spread over a week) |
| **M6c Device matrix** | Repeat the core set on the other phones | Outdoors | 2–3 d |
| **M6d Tune and fix** | Sweep engine thresholds against the collected traces, fix reliability failures, re-run what failed | Code + 1 field day | 1–2 d |
| **M6e Sign-off** | Results tables filled in, fixtures committed, PLAN §10 and §5.2 updated | Desk | ½ d |

The estimate grows from 5–8 d to roughly **8–11 d** because the tooling has to come first. Weather and travel to routes are the usual schedule risk; cluster sessions.

---

## 2. M6a — tooling (built; needs a Gradle build and one phone check)

| # | Change | Status | Where |
|---|---|---|---|
| T1 | **Field-test mode.** Off by default. Open it by tapping **"Before you start"** on the record screen **7 times** (Android app) → *Field-test diagnostics* (`/diagnostics`). Every recording now writes an event log next to its fixes: `session_start` (device, Android version, permissions, battery-optimisation, power saver, background restriction, barometer present, provider), `provider`, `screen_on/off`, `power_save_on/off`, `device_idle_on/off` (Doze), `location_on/off`, `fused_availability`, `battery` (`pct`, `charging`, `tempC`; at start, on change, at least every 5 min), `heartbeat` (every 60 s, with fix count), `batching`, `task_removed`, `service_destroyed`, `stop`. With field-test mode on, the raw files are kept after the run is saved or discarded (newest 20). | ✅ code, ☐ device | `RunRecorderService`, `Diagnostics.java`, `RecordingFiles` |
| T2 | **Share trace.** The diagnostics page lists kept recordings; *Share trace* writes one JSONL in the spike format (header from `session_start`, then fixes, barometer and events in time order) to the app cache and opens the share sheet. | ✅ code, ☐ device | `exportDiagnostics`, `DiagnosticsPage.tsx` |
| T3 | **Barometer** in the production service at ~1 Hz (`<id>.baro.jsonl`, kept for recovery). The app polls it with the fixes and adds it at Finish as `baroRelAltM`, so saved runs use barometric elevation when the phone has a barometer. | ✅ code + tests, ☐ device | Service, plugin `readSamples`, `androidDeps.ts`, `recorder.ts` |
| T4 | **Location switched off:** detected from `PROVIDERS_CHANGED` (and every heartbeat). The notification changes to "Location is off"; the record screen blocks Start, or shows a warning during a run. Nothing is counted across the gap (the engine already starts a new segment). | ✅ code + tests, ☐ device | Service, plugin, `recordModel.ts`, `RecordView.tsx` |
| T5 | **Background restriction:** `isBackgroundRestricted()` (Android 9+) and the manufacturer in `getStatus`; a "Restricted" battery setting shows a strong warning before Start. | ✅ code + tests, ☐ device | Plugin, `oemGuidance.ts` |
| T6 | **Field fixture replay:** `src/lib/running/__fixtures__/field/` (+ `manifest.json`, README); `fieldTraces.test.ts` replays every entry in `npm test` and fails on a target miss. Empty until M6b. | ✅ | `fieldTrace.ts`, `fieldTraces.test.ts` |
| T7 | **`npm run tune`:** sweep of engine settings over all field traces with a per-kind table and the §8 accept/reject verdict; single-trace report with `TRACE=… REF_KM=… npm run tune`. Grid via `TUNE_GRID='{"smoothingWindow":[1,3,5]}'`. | ✅ | `tuning.ts`, `tests/tune/tuning.tune.ts`, `vitest.tune.config.ts` |
| T8 | **Anonymiser:** `node scripts/trim-trace.mjs in.jsonl out.jsonl` shifts every longitude by one random offset — distances, pace and splits are **exactly unchanged** — moves wall-clock times to 1 Jan 2000 and drops the session id. `--trim-m N` additionally drops fixes near start/finish (changes distance; no reference for such traces). | ✅ | `scripts/lib/tracePrivacy.mjs` |
| T9 | **Battery guidance per brand** (Samsung, Xiaomi/Redmi/POCO, OnePlus/OPPO/realme, Huawei/Honor, vivo, Pixel) on the record screen, with *App settings* and *Battery optimisation* buttons. **Provisional wording**: every path is marked `verified: false` until R6 confirms it on a phone. | ✅ code, ☐ R6 | `oemGuidance.ts` |
| T10 | **Screen-off batching experiment:** a diagnostics toggle (field-test mode only) lets fused deliver fixes up to 5 s late while the screen is off; logged as `batching` events. | ✅ code, ☐ B2 | Service |

**Known limit:** manual pauses live in the app, not in the native trace, so a shared trace replays as if the run was never paused. Don't use manual pause in field-test runs (auto-pause is recomputed and fine).

## 3. Device matrix

minSdk is 26 (Android 8.0). Borrowed or second-hand phones are fine; record the exact model and OS build.

| Slot | Example devices | Why | Must pass |
|---|---|---|---|
| **P1 Primary** (reference) | Pixel 8 / 9 (Android 15–16), ideally dual-frequency GNSS | Cleanest Android; all targets tuned here | Everything |
| **P2 Samsung** | Galaxy A35/A55 or S2x (One UI 6–7) | Largest market share; "Put unused apps to sleep", adaptive battery | Accuracy core set + all reliability |
| **P3 Aggressive OEM** | Xiaomi / Redmi / POCO (HyperOS) or OnePlus/Oppo | Most aggressive background killing | Reliability R1–R6, R9; accuracy A + C |
| **P4 Old / budget** | API 26–30 device (Android 8–11), single-frequency GNSS, 3–4 GB RAM | Oldest supported OS; slow WebView; no `getMslAltitudeMeters` | Accuracy A + C, R1–R4, battery B1 |
| **P5 No Play services** | Huawei (HMS), or a de-Googled phone (GrapheneOS without sandboxed Play / LineageOS) | Exercises the `GPS_PROVIDER` fallback | Accuracy A, C; R1, R2 |

**Exit requires P1 and P2 passing all targets** (PLAN M6 exit: two devices). P3–P5 results are recorded; failures there become known limitations or fixes, not blockers, unless a run is lost.

---

## 4. Reference routes and equipment

Pick public places; never use home or work as start or finish.

| Route | Description | Reference distance | Tests |
|---|---|---|---|
| **A Track** | Standard 400 m outdoor track, run in **lane 1** (400 m at 30 cm from the kerb), 10 laps | 4 000 m exactly | Distance ±2%, splits, auto-pause off |
| **B Measured open road** | ~5 km loop or out-and-back in open sky, measured with a measuring wheel, or a certified course (AIMS/World Athletics; a parkrun course is acceptable as "approximate") | Measured | Distance ±2%, coverage |
| **C Stationary** | Phone on the ground in open sky, 5 min, then 5 min held in the hand standing still | 0 m | Drift < 20 m |
| **D Hilly** | A route with ≥ 60 m total climb and a known profile | Elevation from the reference watch (barometric) and a DEM (e.g. the elevation profile from a mapping site) | Elevation gain ±15% |
| **E Hard conditions** | Urban streets with tall buildings, plus a section under dense tree cover | Measured on a map (route planner) — treat as ±1% | Jitter, jumps; recorded and reported, no hard target |
| **F Stop-start** | Route B or a city loop with ≥ 5 stops of 20–60 s (traffic lights) | — | Auto-pause timing: moving time vs reference watch within ±10 s per stop |

**Equipment:** the phone under test (arm band or the same pocket every time, recorded in the notes); a reference GPS watch (dual-frequency if possible) recording at 1 s; for B, a measuring wheel or the certified course map; a power bank is **not** used during battery tests.

**Reference data flows through M7:** export the watch's FIT and import it into Trakio on a test account, so both runs sit side by side in the app and in `analyze-trace.mjs`.

---

## 5. Accuracy protocol (targets from PLAN §3.5.6)

Per session:

1. Field-test mode on (record screen → tap "Before you start" 7 times). Phone charged ≥ 80%, not charging. Note case, carry position, weather, sky (open / partial / urban). No manual pause.
2. Open Record, wait for **GPS ready**, start the watch and Trakio within 2 s of each other.
3. Lock the screen and pocket the phone (except where a test says otherwise). For the "keep screen on" variant, see B3.
4. At the finish stop both and save. On the diagnostics page, **Share trace** for that run (to Drive or your computer). Download the watch FIT.
5. On a computer:
   ```bash
   TRACE=raw.jsonl REF_KM=4.0 npm run tune                                    # Trakio's distance and pass/fail (production engine)
   node spikes/analyze/analyze-trace.mjs raw.jsonl --reference-km 4.0 --row   # coverage, accuracy, gaps, battery %/h
   ```
   The analyzer's own distance uses the throwaway M0 rules; **pass/fail uses the `npm run tune` distance**, which equals the saved run's distance. Paste both into the results table.
6. For route A/B/C/D runs, and any run that shows a bug: `node scripts/trim-trace.mjs raw.jsonl src/lib/running/__fixtures__/field/<name>.jsonl`, then add a manifest entry (see the folder README). Never commit the raw file.

| ID | Measure | Route | Runs per device | Pass (Android) |
|---|---|---|---|---|
| A1 | Distance error, track | A | 3 | Each run within ±2% (±80 m) |
| A2 | Distance error, open road | B | 3 | Each run within ±2% |
| A3 | Stationary drift | C | 2 (one on ground, one in hand) | < 20 m each |
| A4 | Screen-locked coverage | B (30 min, screen off throughout) | 3 | ≥ 95% of seconds with an accepted fix |
| A5 | Median reported accuracy | all of A/B | — | ≤ 8 m |
| A6 | Elevation gain | D | 2 | Within ±15% of the reference watch |
| A7 | Hard conditions | E | 2 | Recorded: error, rejected jumps, gaps. Fix anything that adds > 5% |
| A8 | Auto-pause | F | 2 | Moving time within ±10 s per stop of the watch; no pause while running slowly (≥ 2.0 m/s) |
| A9 | Splits | A | (from A1) | Every km split ends within ±3 s of the true crossing (lap counter × 400 m) |

A run that fails is repeated once; two failures on the same device are a bug to investigate with the trace, not a retry.

---

## 6. Reliability scenarios

Every scenario ends with: the run is saved **exactly once**, appears in history and detail, and the distance matches what was recorded before and after the event. Record pass/fail and the trace for each.

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| R1 | Long screen-locked run | 60 min, screen locked, phone in pocket | Coverage ≥ 95%; notification chronometer correct; no gaps except real signal loss |
| R2 | Doze | Start, lock, leave the phone still on a table 30 min (Doze kicks in), then walk 5 min | Fixes continue (foreground service is exempt); `device_idle` events logged; stationary part adds < 20 m |
| R3 | Battery saver | Turn on Battery Saver mid-run | Recording continues; event logged; note any interval change |
| R4 | Swipe from Recents | Swipe the app away mid-run, run 5 min, reopen | Recording continued; record screen reattaches; distance includes the 5 min |
| R5 | Force stop | Settings → Force stop mid-run, reopen | Recovery offered; run up to the kill is kept; a `process_killed` gap is shown; saved once |
| R6 | OEM default settings | R1 on P2/P3 with **factory battery settings**, then with unrestricted battery | Record whether the OEM kills it and after how long; T9 guidance confirmed to fix it |
| R7 | Reboot mid-run | Reboot the phone during a run, reopen | Recovery offers the run up to the reboot; saved once |
| R8 | Phone call | Take a 2-min call mid-run (and a VoIP call) | Recording continues |
| R9 | Location switched off | Quick Settings → Location off for 60 s, then on | Notification warns (T4); gap labelled; recording resumes; nothing counted across the gap |
| R10 | Airplane mode | Airplane mode 5 min (GPS still works without network) | Fixes continue (fused may degrade to GPS); event logged |
| R11 | Precise location revoked | Settings → Location → Approximate while recording | Process killed by Android; recovery; next Start is blocked by the precise-location check |
| R12 | Low battery | Start at ≤ 15%, run until the phone warns | No crash; run saved |
| R13 | Offline save | Airplane mode at the finish, save, reconnect later | Saved locally, syncs once on reconnect, no duplicate |
| R14 | Two quick runs | Finish, save, start a second run within 30 s | Two separate runs, no mixed fixes |

---

## 7. Battery

| ID | Test | Pass |
|---|---|---|
| B1 | 60-min run, screen off, start ≥ 80%, not charging, Wi-Fi/mobile data as normal | P1 ≤ **6 %/h**, other phones ≤ **10 %/h** (reference: dedicated running apps typically use 5–10 %/h on recent phones; confirm the target after the first P1 run and record it here) |
| B2 | B1 with batching (T10) on | Adopt batching only if battery improves ≥ 15% **and** A4 coverage and A2 distance are unchanged |
| B3 | 30-min run with the screen kept on (record screen visible) | Recorded for reference only |

Battery is read from the `battery` events in the diagnostics trace (`analyze-trace.mjs` already reports `%/h`).

---

## 8. Tuning rules (M6d)

- Tune on **P1 traces first**, then confirm P2 traces still pass. Never tune to a single run.
- A threshold change is accepted only if, across all field fixtures, **no route class gets worse** by more than 0.3 percentage points and at least one improves — the `npm run tune` table is the evidence; paste it into PLAN §10.
- Candidates, in this order: `movingChordAccuracyFactor`, `stationaryAccuracyFactor`, `smoothingWindow`, auto-pause speeds/delays, `maxAcceptedAccuracyM`/low-quality window, `gapMs`.
- Every accepted change bumps `TRACK_ENGINE_VERSION` (saved runs keep their numbers; streams from older engines can be re-processed later) and adds or updates fixtures.
- Synthetic fixtures (M1) must keep passing; if a real trace contradicts a synthetic assumption, change the generator and say why in the commit.

---

## 9. Results tables (copy into PLAN §10 as they fill)

### Accuracy

| Date | Device | Route | Ref (m) | Trakio (m) | Error | Coverage | Median acc | Drift / elev | Pass |
|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | |

### Reliability

| Date | Device | Scenario | Result | Notes / trace |
|---|---|---|---|---|
| | | | | |

### Battery

| Date | Device | Test | Duration | Start % → end % | %/h | Notes |
|---|---|---|---|---|---|---|
| | | | | | | |

---

## 10. Exit checklist

- [ ] A1–A6 pass on **P1 and P2**; A7–A9 recorded and any > 5% problem fixed.
- [ ] R1–R14 pass on P1; R1–R6, R9, R13 pass on P2; R6 outcome recorded for P3.
- [ ] B1 recorded on every device; target confirmed; B2 decision recorded.
- [ ] ≥ 10 anonymised field traces committed with manifest entries; `fieldTraces.test.ts` green.
- [ ] OEM guidance (T9) written from observed R6 results.
- [ ] PLAN §5.2 tracker, §10 results and the M6 section updated; any threshold changes listed with the tuning table.
