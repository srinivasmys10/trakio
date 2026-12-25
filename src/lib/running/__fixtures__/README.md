# Track engine fixtures

Regression data for `src/lib/running/` (milestone M1, PLAN.md §3.5.6).

- `syntheticTraces.ts`: seeded generators for noisy loop runs and 400 m track laps, with stops, hidden tabs, dropouts, pauses, outliers, mock fixes, hills, barometer and heart rate. They prove the logic, not the thresholds.
- `*.jsonl` + `*.expect.json`: **real recordings**, replayed by `replay.test.ts`. None yet; they come from the M0 spikes (S2/S3) and M6 field runs.

## Adding a real recording

1. Record with the spike app or page (`spikes/README.md`), on a route with a known distance, ideally alongside a reference GPS watch.
2. Copy the trace here with a descriptive name, e.g. `android-pixel8-track-10laps.jsonl`.
3. Add `android-pixel8-track-10laps.expect.json`:

   ```json
   { "referenceKm": 4.0, "tolerancePct": 2, "referenceElevationGainM": 0 }
   ```

   For a stand-still test use `{ "stationary": true, "maxDriftM": 20 }`. `tolerancePct` defaults to 2 for Android and 3 for web traces.
4. Run `npx vitest run src/lib/running/replay.test.ts`.

A recording without an `.expect.json` fails the "has fixture expectations" test on purpose.

**Privacy:** real traces contain precise locations. Use routes you're happy to commit (a public track or park), or shift the coordinates first; distances are unaffected by a constant offset of a few hundred metres.

If a change to `accuracyConstants.ts` makes a real fixture fail, fix the rule rather than loosening the tolerance, and bump `TRACK_ENGINE_VERSION` when stored results change.
