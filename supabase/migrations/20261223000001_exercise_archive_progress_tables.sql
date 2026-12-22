-- ─────────────────────────────────────────────────────────────────────────────
-- Typed schema, phase 1 (expand), part 2:
--   * archive instead of cascade-deleting an exercise used by any plan
--   * server-side marathon progress and exercise favourites
--   * drop legacy tables that the client no longer references
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Exercise archive ─────────────────────────────────────────────────────────
alter table public.exercise_library
  add column if not exists archived_at timestamptz;

-- Deleting an exercise must never remove rows from another user's plan.
alter table public.workout_plans drop constraint if exists workout_plans_exercise_id_fkey;
alter table public.workout_plans
  add constraint workout_plans_exercise_id_fkey
  foreign key (exercise_id) references public.exercise_library (id) on delete restrict;

-- The current client still issues a hard DELETE for its own exercises. If the
-- exercise is referenced by any plan (visible across all users), turn that
-- delete into an archive. `security definer` is required because RLS on
-- workout_plans would otherwise hide other users' references.
create or replace function public.archive_referenced_exercise()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.workout_plans where exercise_id = old.id) then
    update public.exercise_library
      set archived_at = now()
      where id = old.id and archived_at is null;
    return null;
  end if;
  return old;
end;
$$;

drop trigger if exists exercise_library_archive_instead_of_delete on public.exercise_library;
create trigger exercise_library_archive_instead_of_delete
  before delete on public.exercise_library
  for each row execute function public.archive_referenced_exercise();

create index if not exists exercise_library_active_idx
  on public.exercise_library (exercise_type, sort_order)
  where archived_at is null;

-- 2. Server-side marathon progress ────────────────────────────────────────────
create table if not exists public.marathon_completions (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plan_id    text not null check (length(btrim(plan_id)) between 1 and 64),
  date       date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, plan_id, date)
);

alter table public.marathon_completions enable row level security;

drop policy if exists "marathon_completions_select_own" on public.marathon_completions;
create policy "marathon_completions_select_own" on public.marathon_completions
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "marathon_completions_insert_own" on public.marathon_completions;
create policy "marathon_completions_insert_own" on public.marathon_completions
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "marathon_completions_delete_own" on public.marathon_completions;
create policy "marathon_completions_delete_own" on public.marathon_completions
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.marathon_completions to authenticated;

-- 3. Server-side exercise favourites ──────────────────────────────────────────
create table if not exists public.exercise_favourites (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exercise_id bigint not null references public.exercise_library (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, exercise_id)
);

alter table public.exercise_favourites enable row level security;

drop policy if exists "exercise_favourites_select_own" on public.exercise_favourites;
create policy "exercise_favourites_select_own" on public.exercise_favourites
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "exercise_favourites_insert_own" on public.exercise_favourites;
create policy "exercise_favourites_insert_own" on public.exercise_favourites
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "exercise_favourites_delete_own" on public.exercise_favourites;
create policy "exercise_favourites_delete_own" on public.exercise_favourites
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.exercise_favourites to authenticated;

-- 4. Legacy tables no longer referenced by any client ─────────────────────────
drop table if exists public.meal_library_ingredients cascade;
drop table if exists public.meal_library cascade;
drop table if exists public.meal_plans cascade;
drop table if exists public.training_progress cascade;
drop table if exists public.gym_exercises cascade;
drop table if exists public.gym_splits cascade;
