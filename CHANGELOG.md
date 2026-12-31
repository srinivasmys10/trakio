# Changelog

All notable changes to Trakio are recorded here, grouped by release. The
Features page (`/features`) reads this file and shows the newest release first.

## Unreleased

- Added offline calculators for estimated 1RM, plate loading, warm-up ramp, RPE load, BMI and DOTS/Wilks on a lazy `/tools` page with kg/lb and cm/in display units.
- Added on-device versioned JSON data export (`/settings/data`) with an explicit field allowlist, size-cap fallback and privacy warning.
- Added optional structured exercise metadata (muscles, equipment, difficulty, instructions, aliases), library filters/search, legacy fallbacks and read-only starter rows.
- Added bodyweight and basic body measurements (`/body`): canonical kg/cm/% storage, history, SVG trend, edit/delete confirmation and offline queued sync.
- Updated privacy/store documentation for exports, exercise metadata and body measurements.
- Added strength session logging (`/strength`): start from a planned day, template or blank workout; sets with weight, reps, optional RPE, set kind, notes and rest seconds; offline draft recovery; finish/delete queueing and history detail/edit.
- Added rest timer with per-exercise default, pause/resume/skip/+15s and audio/vibration cue.
- Added strength analytics and PRs (`/strength/progress`): Epley 1RM, heaviest weight and e1RM records, volume, sets by muscle group, exercise history/trends and bodyweight-relative strength.
- Added built-in workout templates with library matching, unmatched reporting, Start template and confirmed Apply to a week through normal planner slots.
- Added per-exercise progression rules (linear, double, volume, AMRAP), explainable suggestions and deload prompts; suggestions and deloads are never applied automatically.
- Expanded body measurements to the full common set (neck, shoulders, upper arm, forearm, thigh, calf, blood pressure with diastolic, resting pulse) with optional sides and notes.
- Strength workout history is included in the on-device JSON export as an optional section.
- Added workout import (`/strength/import`): on-device preview and exercise mapping for Hevy and Strong CSV exports, validated size/row caps, deterministic source ids for idempotent re-import, and imported/skipped reporting.
- Added Trakio JSON backup restore (`/settings/data`) with strict validation, preview counts, idempotent merge and confirmed replace; gym places are now included in export/restore.
- Added workout share images from session detail (lazy dialog): on-device Canvas 2D summary card, optional notes (off by default), PR badges, native share/browser download and text fallback; no bodyweight or health data is included.
- Added gym places and equipment profiles (`/places`): owner-only table with RLS/validation/limits, offline queueing, place filtering in the library/builder (strict mode opt-in) and selected-place plate/warm-up calculators.
- Added opt-in Health Connect strength export on Android: finished sessions write as strength-training exercise sessions (session-level fields only), with edit resync, delete and permission-retry queue semantics and privacy copy. Kotlin debug compilation and debug APK assembly passed; physical-device verification remains required.
- Privacy/store docs updated for imports/restore, share cards, gym places and Health Connect strength writes.

## 1.5.0 — 2026-12-27

- Added feature requests from the user menu and the Features page.
- Added a weekly progress graph with a run/walk filter and week detail dialog.
- Added route replay to the run detail page with play/pause, scrubbing, 1× / 2× / 4× speed and a moving marker that skips pauses and signal gaps.
- Added a Features page with every submitted feature request and this release changelog.
- Added a full-screen live run screen with a live MapLibre map and mode-aware theming.
- Added walk logging alongside runs across the recorder and history.
- Added the animated mode switcher and shared mode theming for the standard pages.
