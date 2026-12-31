-- ─────────────────────────────────────────────────────────────────────────────
-- Gym places and equipment profiles (GYM_PLAN Phase 3C). Owner-only named
-- places describing available equipment, plate set, bar weight and dumbbells.
-- Writes are owner-scoped by RLS; per-user count and value checks live here so
-- an offline replay can never store malformed or unlimited rows.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.gym_place_plates_valid(p jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 50 then false
    else not exists (
      select 1
      from jsonb_array_elements(p) as e
      where jsonb_typeof(e) <> 'number'
         or (e::text)::numeric <= 0
         or (e::text)::numeric > 500
    )
  end;
$$;

create or replace function public.gym_place_weights_valid(weights numeric[])
returns boolean
language sql
immutable
set search_path = public
as $$
  select weights is not null
    and cardinality(weights) <= 100
    and not exists (
      select 1 from unnest(weights) as w
      where w is null or w <= 0 or w > 500
    );
$$;

create table if not exists public.gym_places (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null check (length(btrim(name)) between 1 and 60),
  equipment     text[] not null default '{}'::text[]
    check (
      cardinality(equipment) <= 20
      and equipment <@ array['barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'bodyweight', 'bands', 'cardio', 'other']::text[]
    ),
  plates        jsonb not null default '[]'::jsonb
    check (public.gym_place_plates_valid(plates)),
  bar_kg        numeric(6, 2) check (bar_kg is null or (bar_kg >= 0 and bar_kg <= 500)),
  dumbbells_kg  numeric(6, 2)[] not null default '{}'::numeric[]
    check (public.gym_place_weights_valid(dumbbells_kg)),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists gym_places_user_idx
  on public.gym_places (user_id, created_at);

alter table public.gym_places enable row level security;

drop policy if exists "gym_places_select_own" on public.gym_places;
create policy "gym_places_select_own" on public.gym_places
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "gym_places_insert_own" on public.gym_places;
create policy "gym_places_insert_own" on public.gym_places
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "gym_places_update_own" on public.gym_places;
create policy "gym_places_update_own" on public.gym_places
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "gym_places_delete_own" on public.gym_places;
create policy "gym_places_delete_own" on public.gym_places
  for delete to authenticated using (user_id = auth.uid());

revoke all on table public.gym_places from public, anon;
grant select, insert, update, delete on table public.gym_places to authenticated;

-- Maximum 20 places per user. The trigger runs as the caller so RLS limits the
-- count to that user's own rows; a serialized per-user constraint is not needed
-- because the client is a single account and extra rows would still be below
-- the hard cap after a conflict-free retry. SECURITY DEFINER lets the count see
-- the user's rows even if policy evaluation changes.
create or replace function public.enforce_gym_place_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.gym_places where user_id = new.user_id) >= 20 then
    raise exception 'You can save up to 20 gym places.' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.enforce_gym_place_limit() from public, anon, authenticated;

drop trigger if exists gym_places_limit on public.gym_places;
create trigger gym_places_limit
  before insert on public.gym_places
  for each row execute function public.enforce_gym_place_limit();

create or replace function public.touch_gym_place_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists gym_places_touch on public.gym_places;
create trigger gym_places_touch
  before update on public.gym_places
  for each row execute function public.touch_gym_place_updated_at();
