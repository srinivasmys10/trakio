-- ─────────────────────────────────────────────────────────────────────────────
-- Mode-native data saved with the account (additive only).
--   user_mode_state: one small JSON object per (user, mode), e.g. the Field Lab
--   notebook or Gauge check-ins. Each mode owns its own row so data stays
--   isolated per mode and can be deleted without touching the others.
-- Owner-only RLS; never readable by another account or unauthenticated users.
-- Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.user_mode_state (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mode_id     text not null check (
                mode_id in (
                  'arcade', 'paper', 'atlas', 'blueprint', 'kinetic',
                  'camp', 'score', 'matchday', 'tminus', 'cadence', 'allotment',
                  'loom', 'microclimate', 'gauge', 'fieldlab', 'relay', 'longgame'
                )
              ),
  payload     jsonb not null default '{}'::jsonb check (
                jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 65536
              ),
  updated_at  timestamptz not null default now(),
  primary key (user_id, mode_id)
);

alter table public.user_mode_state enable row level security;

drop policy if exists "user_mode_state_select_own" on public.user_mode_state;
create policy "user_mode_state_select_own" on public.user_mode_state
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "user_mode_state_insert_own" on public.user_mode_state;
create policy "user_mode_state_insert_own" on public.user_mode_state
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "user_mode_state_update_own" on public.user_mode_state;
create policy "user_mode_state_update_own" on public.user_mode_state
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "user_mode_state_delete_own" on public.user_mode_state;
create policy "user_mode_state_delete_own" on public.user_mode_state
  for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.user_mode_state to authenticated;
