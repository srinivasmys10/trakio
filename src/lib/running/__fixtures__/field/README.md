# Field traces (milestone M6)

Real recordings that every engine change is replayed against
(`fieldTraces.test.ts`). They come from the app's field-test diagnostics
(*Share trace*, see `docs/m6-field-testing.md`), **anonymised** with
`node scripts/trim-trace.mjs` before they are committed.

1. Anonymise: `node scripts/trim-trace.mjs raw.jsonl src/lib/running/__fixtures__/field/p1-track-a1.jsonl`
2. Add an entry to `manifest.json`:

```json
{
  "file": "p1-track-a1.jsonl",
  "kind": "track",
  "device": "Pixel 8 · Android 16",
  "platform": "android",
  "referenceM": 4000,
  "notes": "Lane 1, 10 laps, arm band, clear sky"
}
```

`kind` is one of `track`, `road`, `stationary`, `hilly`, `urban`, `trees`,
`stop_start`, `other`. `track` and `road` need `referenceM`. Optional:
`tolerancePct` (default 2 Android / 3 web), `maxDriftM` (stationary; default
20 / 30), `referenceElevationGainM` and `elevationTolerancePct` (default 15).

The test fails when a trace misses its target, so a trace that *documents a
known problem* (e.g. an urban canyon run) should use kind `urban`/`trees`/
`other` without a reference, or a tolerance that records today's result.

Don't use **manual pause** in field-test runs: pauses live in the app, not in
the native trace, so a replay would count the paused time. Auto-pause is
recomputed by the engine and is fine.

Only anonymised traces belong here: the raw export contains your exact route.
