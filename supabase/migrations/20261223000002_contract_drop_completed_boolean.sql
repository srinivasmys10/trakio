-- ─────────────────────────────────────────────────────────────────────────────
-- Typed schema, phase 2 (contract): the client now reads and writes
-- `completed_at` only, so drop the legacy `completed` boolean, its sync
-- trigger and the related partial indexes, and recreate the indexes against
-- `completed_at`.
-- ─────────────────────────────────────────────────────────────────────────────

-- Safety net: any slot still marked done only via the boolean gets a timestamp.
update public.workout_plans
  set completed_at = coalesce(completed_at, created_at)
  where completed_at is null and completed = true;
update public.workout_day_completions
  set completed_at = coalesce(completed_at, now())
  where completed_at is null and completed = true;

-- Refresh the RPC before dropping the boolean it referenced.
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
    and wp.completed_at is not null
  group by wp.exercise_id;
$$;

grant execute on function public.get_exercise_last_performed() to authenticated;

drop trigger if exists sync_completion_timestamps on public.workout_plans;
drop trigger if exists sync_completion_timestamps on public.workout_day_completions;
drop function if exists public.sync_completion_timestamps();

drop index if exists public.workout_plans_user_completed_at_idx;
drop index if exists public.workout_plans_user_exercise_completed_at_idx;

alter table public.workout_plans drop column if exists completed;
alter table public.workout_day_completions drop column if exists completed;

create index if not exists workout_plans_user_completed_at_idx
  on public.workout_plans (user_id, completed_at desc)
  where completed_at is not null;

create index if not exists workout_plans_user_exercise_completed_at_idx
  on public.workout_plans (user_id, exercise_id, completed_at desc)
  where completed_at is not null;
