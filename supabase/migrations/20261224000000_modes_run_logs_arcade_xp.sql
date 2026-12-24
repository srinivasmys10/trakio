-- ─────────────────────────────────────────────────────────────────────────────
-- Modes, marathon run logs and the Arcade XP ledger (additive only).
--   * user_profiles.preferred_mode: the mode Trakio opens in by default
--   * marathon_run_logs: distance, duration and notes for a marathon session
--   * arcade_xp_events: append-only XP ledger for Arcade Quest
-- Nothing existing is altered or dropped. Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Default mode ─────────────────────────────────────────────────────────────
alter table public.user_profiles
  add column if not exists preferred_mode text;

alter table public.user_profiles drop constraint if exists user_profiles_preferred_mode_check;
alter table public.user_profiles
  add constraint user_profiles_preferred_mode_check
  check (preferred_mode is null or preferred_mode in ('arcade', 'paper', 'atlas', 'blueprint', 'kinetic'));

-- 2. Marathon run logs ────────────────────────────────────────────────────────
-- One log per user, plan and session date. Logging a run also ticks the date in
-- marathon_completions (done by the client), so existing progress keeps working.
create table if not exists public.marathon_run_logs (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plan_id     text not null check (length(btrim(plan_id)) between 1 and 64),
  date        date not null,
  distance_m  integer check (distance_m is null or distance_m between 0 and 200000),
  duration_s  integer check (duration_s is null or duration_s between 0 and 86400),
  notes       text check (notes is null or length(notes) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, plan_id, date)
);

alter table public.marathon_run_logs enable row level security;

drop policy if exists "marathon_run_logs_select_own" on public.marathon_run_logs;
create policy "marathon_run_logs_select_own" on public.marathon_run_logs
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "marathon_run_logs_insert_own" on public.marathon_run_logs;
create policy "marathon_run_logs_insert_own" on public.marathon_run_logs
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "marathon_run_logs_update_own" on public.marathon_run_logs;
create policy "marathon_run_logs_update_own" on public.marathon_run_logs
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "marathon_run_logs_delete_own" on public.marathon_run_logs;
create policy "marathon_run_logs_delete_own" on public.marathon_run_logs
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.marathon_run_logs to authenticated;

-- 3. Arcade XP ledger ─────────────────────────────────────────────────────────
-- Append-only: authenticated users may read and insert their own rows but there
-- are no update or delete policies, so earned XP can never be revoked or edited
-- from the client. (user_id, ref_key) makes every reward payable once. Each kind
-- has a fixed XP value; change the check constraint if the rules ever change.
create table if not exists public.arcade_xp_events (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ref_key    text not null check (length(ref_key) between 1 and 160),
  kind       text not null,
  xp         integer not null,
  earned_on  date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, ref_key),
  constraint arcade_xp_events_kind_xp_check check (
    (kind = 'strength_slot' and xp = 25) or
    (kind = 'strength_day'  and xp = 50) or
    (kind = 'run_session'   and xp = 80) or
    (kind = 'long_run'      and xp = 40) or
    (kind = 'phase_cleared' and xp = 150) or
    (kind = 'race_finished' and xp = 500)
  )
);

create index if not exists arcade_xp_events_user_earned_idx
  on public.arcade_xp_events (user_id, earned_on);

alter table public.arcade_xp_events enable row level security;

drop policy if exists "arcade_xp_events_select_own" on public.arcade_xp_events;
create policy "arcade_xp_events_select_own" on public.arcade_xp_events
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "arcade_xp_events_insert_own" on public.arcade_xp_events;
create policy "arcade_xp_events_insert_own" on public.arcade_xp_events
  for insert to authenticated
  with check (user_id = auth.uid());

grant select, insert on public.arcade_xp_events to authenticated;
