-- ─────────────────────────────────────────────────────────────────────────────
-- Expand saved default modes to every registered mode (forward-only fix).
-- `20261224000000_modes_run_logs_arcade_xp.sql` only allowed the five original
-- modes and may already be applied on existing deployments, so its constraint
-- is replaced here instead of editing history. Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.user_profiles drop constraint if exists user_profiles_preferred_mode_check;
alter table public.user_profiles
  add constraint user_profiles_preferred_mode_check
  check (
    preferred_mode is null or preferred_mode in (
      'arcade', 'paper', 'atlas', 'blueprint', 'kinetic',
      'camp', 'score', 'matchday', 'tminus', 'cadence', 'allotment',
      'loom', 'microclimate', 'gauge', 'fieldlab', 'relay', 'longgame'
    )
  );
