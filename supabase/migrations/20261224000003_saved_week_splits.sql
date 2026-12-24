-- ─────────────────────────────────────────────────────────────────────────────
-- Named Build-my-week splits (additive only).
--   saved_week_splits: up to 12 named splits per user ("Strength block",
--   "Race week"…). The split currently in use stays in user_profiles.week_split;
--   these are templates the user loads from. Owner-only CRUD. Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.saved_week_splits (
  -- Client-generated so a deleted split can be restored (Undo) with the same id.
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 40),
  days        jsonb not null check (jsonb_typeof(days) = 'object' and octet_length(days::text) <= 4096),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Names are unique per user, ignoring case and surrounding spaces.
create unique index if not exists saved_week_splits_user_name_idx
  on public.saved_week_splits (user_id, lower(btrim(name)));

-- At most 12 per user.
create or replace function public.saved_week_splits_limit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (select count(*) from public.saved_week_splits where user_id = new.user_id) >= 12 then
    raise exception 'You can save up to 12 splits.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists saved_week_splits_limit on public.saved_week_splits;
create trigger saved_week_splits_limit
  before insert on public.saved_week_splits
  for each row execute function public.saved_week_splits_limit();

alter table public.saved_week_splits enable row level security;

drop policy if exists "saved_week_splits_select_own" on public.saved_week_splits;
create policy "saved_week_splits_select_own" on public.saved_week_splits
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "saved_week_splits_insert_own" on public.saved_week_splits;
create policy "saved_week_splits_insert_own" on public.saved_week_splits
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "saved_week_splits_update_own" on public.saved_week_splits;
create policy "saved_week_splits_update_own" on public.saved_week_splits
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "saved_week_splits_delete_own" on public.saved_week_splits;
create policy "saved_week_splits_delete_own" on public.saved_week_splits
  for delete to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.saved_week_splits to authenticated;
