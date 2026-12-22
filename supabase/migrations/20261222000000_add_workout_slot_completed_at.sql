-- Add a per-slot completion timestamp so "Last performed" can be accurate.
alter table public.workout_plans
  add column if not exists completed_at timestamptz;

-- Backfill from existing day-level completion timestamps where possible.
update public.workout_plans wp
set completed_at = wdc.completed_at
from public.workout_day_completions wdc
where wp.completed = true
  and wp.completed_at is null
  and wdc.user_id = wp.user_id
  and wdc.week_start = wp.week_start
  and wdc.weekday = wp.weekday
  and wdc.completed = true;

-- Remaining completed slots: best available approximation.
update public.workout_plans
set completed_at = created_at
where completed = true
  and completed_at is null;
