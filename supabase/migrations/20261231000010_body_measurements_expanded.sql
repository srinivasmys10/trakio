-- ─────────────────────────────────────────────────────────────────────────────
-- Expanded body measurements (GYM_PLAN Phase 2D). Widens the Phase 1D metric
-- constraint with common tape measurements, optional blood pressure and pulse.
-- Values stay canonical (kg / cm / % / mmHg / bpm). Existing rows remain valid.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.body_measurements drop constraint if exists body_measurements_metric_valid;
alter table public.body_measurements
  add constraint body_measurements_metric_valid
  check (metric in (
    'bodyweight', 'neck', 'shoulders', 'chest', 'upper_arm', 'forearm',
    'waist', 'hips', 'thigh', 'calf', 'body_fat', 'blood_pressure', 'resting_pulse'
  ));

alter table public.body_measurements drop constraint if exists body_measurements_unit_valid;
alter table public.body_measurements
  add constraint body_measurements_unit_valid
  check (unit in ('kg', 'cm', '%', 'mmHg', 'bpm'));

alter table public.body_measurements drop constraint if exists body_measurements_metric_unit_valid;
alter table public.body_measurements
  add constraint body_measurements_metric_unit_valid
  check (
    (metric = 'bodyweight' and unit = 'kg')
    or (metric in ('neck', 'shoulders', 'chest', 'upper_arm', 'forearm', 'waist', 'hips', 'thigh', 'calf') and unit = 'cm')
    or (metric = 'body_fat' and unit = '%')
    or (metric = 'blood_pressure' and unit = 'mmHg')
    or (metric = 'resting_pulse' and unit = 'bpm')
  );

alter table public.body_measurements drop constraint if exists body_measurements_value_range;
alter table public.body_measurements
  add constraint body_measurements_value_range
  check (
    (metric = 'bodyweight' and value between 20 and 500)
    or (metric in ('neck', 'shoulders', 'chest', 'upper_arm', 'forearm', 'waist', 'hips', 'thigh', 'calf') and value between 5 and 300)
    or (metric = 'body_fat' and value between 1 and 75)
    or (metric = 'blood_pressure' and value between 60 and 260)
    or (metric = 'resting_pulse' and value between 20 and 250)
  );

alter table public.body_measurements drop constraint if exists body_measurements_secondary_value_range;
alter table public.body_measurements
  add constraint body_measurements_secondary_value_range
  check (
    (metric = 'blood_pressure' and secondary_value is not null and secondary_value between 30 and 180)
    or (metric <> 'blood_pressure' and (secondary_value is null or (secondary_value > 0 and secondary_value <= 500)))
  );
