-- ─────────────────────────────────────────────────────────────────────────────
-- Generic running (additive only):
--   * running_enrollments: which prebuilt plan a user is following, from which
--     Monday. One active enrolment per user; earlier ones are archived.
--   * free_runs: runs logged without a plan.
-- Existing marathon progress is kept: users with sub-3-30 history get an active
-- enrolment that starts on the plan's original date and keeps the 'sub-3-30'
-- progress key, so marathon_completions and marathon_run_logs need no changes.
-- Nothing existing is altered or dropped. Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Plan enrolments ──────────────────────────────────────────────────────────
create table if not exists public.running_enrollments (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plan_id      text not null check (length(btrim(plan_id)) between 1 and 40),
  start_date   date not null check (extract(isodow from start_date) = 1),
  -- Key used as plan_id in marathon_completions / marathon_run_logs for this run of the plan.
  progress_key text not null check (length(progress_key) between 1 and 64),
  status       text not null default 'active' check (status in ('active', 'archived')),
  created_at   timestamptz not null default now(),
  archived_at  timestamptz,
  unique (user_id, progress_key)
);

create unique index if not exists running_enrollments_one_active_idx
  on public.running_enrollments (user_id)
  where status = 'active';

alter table public.running_enrollments enable row level security;

drop policy if exists "running_enrollments_select_own" on public.running_enrollments;
create policy "running_enrollments_select_own" on public.running_enrollments
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "running_enrollments_insert_own" on public.running_enrollments;
create policy "running_enrollments_insert_own" on public.running_enrollments
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "running_enrollments_update_own" on public.running_enrollments;
create policy "running_enrollments_update_own" on public.running_enrollments
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update on public.running_enrollments to authenticated;

-- Carry existing marathon progress over as an active enrolment.
insert into public.running_enrollments (user_id, plan_id, start_date, progress_key, status)
select history.user_id, 'sub-3-30', date '2026-10-05', 'sub-3-30', 'active'
from (
  select user_id from public.marathon_completions where plan_id = 'sub-3-30'
  union
  select user_id from public.marathon_run_logs where plan_id = 'sub-3-30'
) as history
on conflict do nothing;

-- 2. Free runs ────────────────────────────────────────────────────────────────
-- `ref` is a stable id kept when a deleted run is restored (Undo), so Arcade XP
-- for it is never paid twice.
create table if not exists public.free_runs (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ref         uuid not null default gen_random_uuid(),
  run_date    date not null,
  distance_m  integer check (distance_m is null or distance_m between 0 and 200000),
  duration_s  integer check (duration_s is null or duration_s between 0 and 86400),
  notes       text check (notes is null or length(notes) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint free_runs_has_measure check (distance_m is not null or duration_s is not null),
  unique (user_id, ref)
);

create index if not exists free_runs_user_date_idx
  on public.free_runs (user_id, run_date desc);

alter table public.free_runs enable row level security;

drop policy if exists "free_runs_select_own" on public.free_runs;
create policy "free_runs_select_own" on public.free_runs
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "free_runs_insert_own" on public.free_runs;
create policy "free_runs_insert_own" on public.free_runs
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "free_runs_update_own" on public.free_runs;
create policy "free_runs_update_own" on public.free_runs
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "free_runs_delete_own" on public.free_runs;
create policy "free_runs_delete_own" on public.free_runs
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.free_runs to authenticated;

-- Identity columns create sequences; let the API role use the new ones.
grant usage, select on all sequences in schema public to authenticated;
