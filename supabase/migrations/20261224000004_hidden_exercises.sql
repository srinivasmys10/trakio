-- ─────────────────────────────────────────────────────────────────────────────
-- Hide shared exercises from your own library (additive only).
--   hidden_exercises: one row per (user, exercise) the user has hidden. The
--   exercise itself is untouched, so other users still see it and plans that
--   use it keep it. Owner-only select/insert/delete. Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.hidden_exercises (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exercise_id bigint not null references public.exercise_library (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, exercise_id)
);

alter table public.hidden_exercises enable row level security;

drop policy if exists "hidden_exercises_select_own" on public.hidden_exercises;
create policy "hidden_exercises_select_own" on public.hidden_exercises
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "hidden_exercises_insert_own" on public.hidden_exercises;
create policy "hidden_exercises_insert_own" on public.hidden_exercises
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "hidden_exercises_delete_own" on public.hidden_exercises;
create policy "hidden_exercises_delete_own" on public.hidden_exercises
  for delete to authenticated using (user_id = auth.uid());

grant select, insert, delete on public.hidden_exercises to authenticated;
