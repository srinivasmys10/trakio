-- ─────────────────────────────────────────────────────────────────────────────
-- Typed schema, phase 1 (expand): real Postgres types for ownership, dates and
-- weekdays, completion-timestamp sync, constraints and refreshed RLS.
--
-- This migration is written to be backward compatible with the current client
-- (which still writes the `completed` boolean and string ids/dates). The
-- `completed` booleans and `created_by`/`user_id` text defaults are kept in
-- sync by triggers until the client cut-over (stage 2) and the contract
-- migration remove them.
--
-- Pre-flight (run before applying; should return zero rows):
--   select 'workout_plans', id, weekday from public.workout_plans
--     where weekday not in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')
--   union all
--   select 'workout_day_completions', id, weekday from public.workout_day_completions
--     where weekday not in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')
--   union all
--   select 'workout_plans', id, week_start from public.workout_plans
--     where week_start !~ '^\d{4}-\d{2}-\d{2}$'
--   union all
--   select 'workout_day_completions', id, week_start from public.workout_day_completions
--     where week_start !~ '^\d{4}-\d{2}-\d{2}$';
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Weekday enum ─────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'weekday'
  ) then
    create type public.weekday as enum (
      'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'
    );
  end if;
end;
$$;

-- 2. Typed ownership and date columns ─────────────────────────────────────────
-- Policies that reference these columns must be dropped before ALTER TYPE and
-- recreated below with the uuid comparison.
drop policy if exists "exercise_library_select_authenticated" on public.exercise_library;
drop policy if exists "exercise_library_insert_own" on public.exercise_library;
drop policy if exists "exercise_library_update_own" on public.exercise_library;
drop policy if exists "exercise_library_delete_own" on public.exercise_library;
drop policy if exists "workout_plans_select_own" on public.workout_plans;
drop policy if exists "workout_plans_insert_own" on public.workout_plans;
drop policy if exists "workout_plans_update_own" on public.workout_plans;
drop policy if exists "workout_plans_delete_own" on public.workout_plans;
drop policy if exists "workout_day_completions_select_own" on public.workout_day_completions;
drop policy if exists "workout_day_completions_insert_own" on public.workout_day_completions;
drop policy if exists "workout_day_completions_update_own" on public.workout_day_completions;
drop policy if exists "workout_day_completions_delete_own" on public.workout_day_completions;

-- Legacy deployments may carry CHECK constraints written against the old text
-- columns (for example `weekday in ('Monday', ...)` or a date regex on
-- `week_start`). Postgres cannot re-parse those expressions after the column
-- becomes an enum/date and fails with `operator does not exist: weekday = text`,
-- so drop them before ALTER TYPE. The new types (and the NOT VALID constraints
-- added below) replace their validation.
do $$
declare
  legacy_con record;
begin
  for legacy_con in
    select n.nspname, cl.relname, c.conname
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_namespace n on n.oid = cl.relnamespace
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'c'
      and n.nspname = 'public'
      and (
        (cl.relname in ('workout_plans', 'workout_day_completions')
          and a.attname in ('user_id', 'week_start', 'weekday'))
        or (cl.relname = 'exercise_library' and a.attname = 'created_by')
      )
  loop
    execute format(
      'alter table %I.%I drop constraint %I',
      legacy_con.nspname,
      legacy_con.relname,
      legacy_con.conname
    );
  end loop;
end;
$$;

-- Drop text defaults first: they cannot be cast automatically during ALTER TYPE.
alter table public.workout_plans alter column user_id drop default;
alter table public.workout_day_completions alter column user_id drop default;
alter table public.exercise_library alter column created_by drop default;

alter table public.workout_plans
  alter column user_id    type uuid           using user_id::uuid,
  alter column week_start type date           using week_start::date,
  alter column weekday    type public.weekday using weekday::public.weekday;

alter table public.workout_day_completions
  alter column user_id    type uuid           using user_id::uuid,
  alter column week_start type date           using week_start::date,
  alter column weekday    type public.weekday using weekday::public.weekday;

alter table public.exercise_library
  alter column created_by type uuid using created_by::uuid;

-- Legacy rows with no matching auth user are unreadable through RLS anyway.
delete from public.workout_plans
  where user_id not in (select id from auth.users);
delete from public.workout_day_completions
  where user_id not in (select id from auth.users);
update public.exercise_library
  set created_by = null
  where created_by is not null
    and created_by not in (select id from auth.users);

alter table public.workout_plans
  alter column user_id set default auth.uid();
alter table public.workout_day_completions
  alter column user_id set default auth.uid();
alter table public.exercise_library
  alter column created_by set default auth.uid();

alter table public.workout_plans drop constraint if exists workout_plans_user_id_fkey;
alter table public.workout_plans
  add constraint workout_plans_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete cascade;
alter table public.workout_day_completions drop constraint if exists workout_day_completions_user_id_fkey;
alter table public.workout_day_completions
  add constraint workout_day_completions_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete cascade;
alter table public.exercise_library drop constraint if exists exercise_library_created_by_fkey;
alter table public.exercise_library
  add constraint exercise_library_created_by_fkey
  foreign key (created_by) references auth.users (id) on delete set null;

-- 3. RLS with direct uuid comparison ──────────────────────────────────────────
create policy "exercise_library_select_authenticated" on public.exercise_library
  for select to authenticated
  using (true);

create policy "exercise_library_insert_own" on public.exercise_library
  for insert to authenticated
  with check (created_by = auth.uid());

create policy "exercise_library_update_own" on public.exercise_library
  for update to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid());

create policy "exercise_library_delete_own" on public.exercise_library
  for delete to authenticated
  using (created_by = auth.uid());

create policy "workout_plans_select_own" on public.workout_plans
  for select to authenticated
  using (user_id = auth.uid());

create policy "workout_plans_insert_own" on public.workout_plans
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "workout_plans_update_own" on public.workout_plans
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "workout_plans_delete_own" on public.workout_plans
  for delete to authenticated
  using (user_id = auth.uid());

create policy "workout_day_completions_select_own" on public.workout_day_completions
  for select to authenticated
  using (user_id = auth.uid());

create policy "workout_day_completions_insert_own" on public.workout_day_completions
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "workout_day_completions_update_own" on public.workout_day_completions
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "workout_day_completions_delete_own" on public.workout_day_completions
  for delete to authenticated
  using (user_id = auth.uid());

-- 4. Completion timestamps as the single source of truth ──────────────────────
-- The client currently writes both `completed` and `completed_at`. This trigger
-- keeps them consistent in both directions so either write style is correct.
update public.workout_plans
  set completed_at = coalesce(completed_at, created_at)
  where completed and completed_at is null;
update public.workout_day_completions
  set completed_at = coalesce(completed_at, now())
  where completed and completed_at is null;
update public.workout_plans
  set completed = true
  where completed_at is not null and not completed;
update public.workout_day_completions
  set completed = true
  where completed_at is not null and not completed;

create or replace function public.sync_completion_timestamps()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.completed_at is not null then
      new.completed := true;
    elsif new.completed then
      new.completed_at := now();
    else
      new.completed := false;
    end if;
    return new;
  end if;

  -- UPDATE: an explicit timestamp change wins; otherwise react to the boolean.
  if new.completed_at is distinct from old.completed_at then
    new.completed := new.completed_at is not null;
  elsif new.completed is distinct from old.completed then
    if new.completed then
      new.completed_at := coalesce(new.completed_at, now());
    else
      new.completed_at := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_completion_timestamps on public.workout_plans;
create trigger sync_completion_timestamps
  before insert or update on public.workout_plans
  for each row execute function public.sync_completion_timestamps();

drop trigger if exists sync_completion_timestamps on public.workout_day_completions;
create trigger sync_completion_timestamps
  before insert or update on public.workout_day_completions
  for each row execute function public.sync_completion_timestamps();

-- 5. Integrity constraints ────────────────────────────────────────────────────
-- NOT VALID: enforced for all new writes without failing on legacy rows; the
-- contract phase validates them after cleaning up any offenders.
alter table public.exercise_library drop constraint if exists exercise_library_name_not_blank;
alter table public.exercise_library
  add constraint exercise_library_name_not_blank
  check (length(btrim(name)) > 0) not valid;
alter table public.exercise_library drop constraint if exists exercise_library_default_sets_positive;
alter table public.exercise_library
  add constraint exercise_library_default_sets_positive
  check (default_sets > 0) not valid;
alter table public.exercise_library drop constraint if exists exercise_library_sort_order_nonnegative;
alter table public.exercise_library
  add constraint exercise_library_sort_order_nonnegative
  check (sort_order >= 0) not valid;
alter table public.workout_plans drop constraint if exists workout_plans_custom_sets_positive;
alter table public.workout_plans
  add constraint workout_plans_custom_sets_positive
  check (custom_sets is null or custom_sets > 0) not valid;
alter table public.workout_plans drop constraint if exists workout_plans_notes_length;
alter table public.workout_plans
  add constraint workout_plans_notes_length
  check (length(notes) <= 2000) not valid;

-- 6. Last-performed RPC against the typed user id ─────────────────────────────
create or replace function public.get_exercise_last_performed()
returns table (exercise_id bigint, last_performed timestamptz)
language sql
stable
security invoker
set search_path = public
as $$
  select
    wp.exercise_id::bigint,
    max(coalesce(wp.completed_at, wp.created_at))::timestamptz as last_performed
  from public.workout_plans wp
  where wp.user_id = auth.uid()
    and wp.completed = true
  group by wp.exercise_id;
$$;

grant execute on function public.get_exercise_last_performed() to authenticated;
