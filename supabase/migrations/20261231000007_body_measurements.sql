-- ─────────────────────────────────────────────────────────────────────────────
-- Body measurements (GYM_PLAN Phase 1D). Owner-only rows with canonical units
-- (kg / cm / %) and value ranges. v1 metrics: bodyweight, waist, chest, hips,
-- body_fat. secondary_value is reserved for future paired readings (e.g. blood
-- pressure) and side is optional for unilateral measurements.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.body_measurements (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_on         date not null,
  metric              text not null,
  value               numeric(10, 3) not null,
  secondary_value     numeric(10, 3),
  unit                text not null,
  side                text,
  note                text,
  client_mutation_id  text,
  created_at          timestamptz not null default now(),
  constraint body_measurements_metric_valid
    check (metric in ('bodyweight', 'waist', 'chest', 'hips', 'body_fat')),
  constraint body_measurements_unit_valid
    check (unit in ('kg', 'cm', '%')),
  constraint body_measurements_metric_unit_valid
    check (
      (metric = 'bodyweight' and unit = 'kg')
      or (metric in ('waist', 'chest', 'hips') and unit = 'cm')
      or (metric = 'body_fat' and unit = '%')
    ),
  constraint body_measurements_value_range
    check (
      (metric = 'bodyweight' and value between 20 and 500)
      or (metric in ('waist', 'chest', 'hips') and value between 10 and 300)
      or (metric = 'body_fat' and value between 1 and 75)
    ),
  constraint body_measurements_secondary_value_range
    check (secondary_value is null or (secondary_value > 0 and secondary_value <= 500)),
  constraint body_measurements_side_valid
    check (side is null or side in ('left', 'right')),
  constraint body_measurements_note_length
    check (note is null or length(note) <= 500),
  constraint body_measurements_measured_on_range
    check (measured_on between date '1900-01-01' and date '2100-01-01'),
  constraint body_measurements_client_mutation_length
    check (client_mutation_id is null or length(client_mutation_id) between 1 and 64)
);

create index if not exists body_measurements_user_metric_date_idx
  on public.body_measurements (user_id, metric, measured_on desc);

create unique index if not exists body_measurements_client_mutation_idx
  on public.body_measurements (user_id, client_mutation_id)
  where client_mutation_id is not null;

alter table public.body_measurements enable row level security;

drop policy if exists "body_measurements_select_own" on public.body_measurements;
create policy "body_measurements_select_own" on public.body_measurements
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "body_measurements_insert_own" on public.body_measurements;
create policy "body_measurements_insert_own" on public.body_measurements
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "body_measurements_update_own" on public.body_measurements;
create policy "body_measurements_update_own" on public.body_measurements
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "body_measurements_delete_own" on public.body_measurements;
create policy "body_measurements_delete_own" on public.body_measurements
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.body_measurements to authenticated;
