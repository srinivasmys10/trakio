-- ─────────────────────────────────────────────────────────────────────────────
-- Finish the expand/contract constraints added NOT VALID in
-- 20261223000000_typed_columns_and_completion_sync.sql: clean up legacy
-- offenders (idempotent) and validate the constraints so Postgres knows every
-- existing row satisfies them.
-- ─────────────────────────────────────────────────────────────────────────────

update public.exercise_library
   set name = 'Untitled exercise'
 where length(btrim(name)) = 0;

update public.exercise_library
   set default_sets = 3
 where default_sets <= 0;

update public.exercise_library
   set sort_order = 0
 where sort_order < 0;

update public.workout_plans
   set custom_sets = null
 where custom_sets is not null and custom_sets <= 0;

update public.workout_plans
   set notes = left(notes, 2000)
 where length(notes) > 2000;

alter table public.exercise_library validate constraint exercise_library_name_not_blank;
alter table public.exercise_library validate constraint exercise_library_default_sets_positive;
alter table public.exercise_library validate constraint exercise_library_sort_order_nonnegative;
alter table public.workout_plans validate constraint workout_plans_custom_sets_positive;
alter table public.workout_plans validate constraint workout_plans_notes_length;
