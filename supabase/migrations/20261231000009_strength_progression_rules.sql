-- ─────────────────────────────────────────────────────────────────────────────
-- Strength progression rules (GYM_PLAN Phase 2F). One optional rule per
-- user/exercise. Built-in workout templates live in code (Phase 2E), so no
-- workout_templates table is needed in v1. Owner-only RLS CRUD with shape and
-- size checks; suggestions are computed client-side and never applied.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.strength_progression_rules (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exercise_id  bigint not null references public.exercise_library (id) on delete cascade,
  kind         text not null check (kind in ('linear', 'double', 'volume', 'amrap')),
  config       jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint strength_progression_rules_user_exercise_unique unique (user_id, exercise_id),
  constraint strength_progression_rules_config_object
    check (jsonb_typeof(config) = 'object' and octet_length(config::text) <= 2000),
  constraint strength_progression_rules_config_keys
    check (
      config - array['increment_kg', 'min_reps', 'max_reps', 'target_sets', 'target_reps', 'rationale', 'deload_percent'] = '{}'::jsonb
    )
);

create index if not exists strength_progression_rules_user_idx
  on public.strength_progression_rules (user_id);

alter table public.strength_progression_rules enable row level security;

drop policy if exists "strength_progression_rules_select_own" on public.strength_progression_rules;
create policy "strength_progression_rules_select_own" on public.strength_progression_rules
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "strength_progression_rules_insert_own" on public.strength_progression_rules;
create policy "strength_progression_rules_insert_own" on public.strength_progression_rules
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "strength_progression_rules_update_own" on public.strength_progression_rules;
create policy "strength_progression_rules_update_own" on public.strength_progression_rules
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "strength_progression_rules_delete_own" on public.strength_progression_rules;
create policy "strength_progression_rules_delete_own" on public.strength_progression_rules
  for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.strength_progression_rules to authenticated;
