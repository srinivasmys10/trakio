-- Speed up the hot query paths for week plans, activity heatmap and the
-- exercise "last performed" lookup.

create index if not exists workout_plans_user_week_idx
  on public.workout_plans (user_id, week_start);

create index if not exists workout_plans_user_completed_at_idx
  on public.workout_plans (user_id, completed_at desc)
  where completed = true;

create index if not exists workout_plans_user_exercise_completed_at_idx
  on public.workout_plans (user_id, exercise_id, completed_at desc)
  where completed = true;

create index if not exists workout_day_completions_user_week_idx
  on public.workout_day_completions (user_id, week_start);

-- One row per exercise instead of streaming every completed slot to the client.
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
  where wp.user_id = auth.uid()::text
    and wp.completed = true
  group by wp.exercise_id;
$$;

grant execute on function public.get_exercise_last_performed() to authenticated;
