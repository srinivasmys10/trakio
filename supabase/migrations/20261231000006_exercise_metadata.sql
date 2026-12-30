-- ─────────────────────────────────────────────────────────────────────────────
-- Exercise metadata schema (GYM_PLAN Phase 1C-i). Additive only:
--   * structured muscles, equipment, difficulty, instructions and aliases
--   * optional unique slug for starter/imported exercises
--   * starter rows are read-only to users and hidden via hidden_exercises
--   * archive trigger also protects references from future strength sessions
-- Existing fields (name, description, impact_areas, default_sets/reps) remain
-- unchanged so older clients and existing exercises keep working.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.exercise_library
  add column if not exists slug              text,
  add column if not exists primary_muscles   text[],
  add column if not exists secondary_muscles text[],
  add column if not exists equipment         text[],
  add column if not exists difficulty        text,
  add column if not exists instructions      text[],
  add column if not exists aliases           text[],
  add column if not exists is_starter        boolean not null default false;

-- Shape and size limits mirror the client sanitizer in exerciseMetadata.ts.
alter table public.exercise_library drop constraint if exists exercise_library_slug_format;
alter table public.exercise_library
  add constraint exercise_library_slug_format
  check (
    slug is null
    or (length(slug) between 1 and 80 and slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
  );

alter table public.exercise_library drop constraint if exists exercise_library_difficulty_valid;
alter table public.exercise_library
  add constraint exercise_library_difficulty_valid
  check (difficulty is null or difficulty in ('beginner', 'intermediate', 'advanced'));

alter table public.exercise_library drop constraint if exists exercise_library_primary_muscles_valid;
alter table public.exercise_library
  add constraint exercise_library_primary_muscles_valid
  check (
    primary_muscles is null
    or (
      cardinality(primary_muscles) <= 8
      and array_position(primary_muscles, null) is null
      and array_position(primary_muscles, '') is null
      and length(array_to_string(primary_muscles, '')) <= 400
    )
  );

alter table public.exercise_library drop constraint if exists exercise_library_secondary_muscles_valid;
alter table public.exercise_library
  add constraint exercise_library_secondary_muscles_valid
  check (
    secondary_muscles is null
    or (
      cardinality(secondary_muscles) <= 10
      and array_position(secondary_muscles, null) is null
      and array_position(secondary_muscles, '') is null
      and length(array_to_string(secondary_muscles, '')) <= 500
    )
  );

alter table public.exercise_library drop constraint if exists exercise_library_equipment_valid;
alter table public.exercise_library
  add constraint exercise_library_equipment_valid
  check (
    equipment is null
    or (
      cardinality(equipment) <= 10
      and array_position(equipment, null) is null
      and array_position(equipment, '') is null
      and length(array_to_string(equipment, '')) <= 400
    )
  );

alter table public.exercise_library drop constraint if exists exercise_library_instructions_valid;
alter table public.exercise_library
  add constraint exercise_library_instructions_valid
  check (
    instructions is null
    or (
      cardinality(instructions) <= 30
      and array_position(instructions, null) is null
      and array_position(instructions, '') is null
      and length(array_to_string(instructions, ' ')) <= 6000
    )
  );

alter table public.exercise_library drop constraint if exists exercise_library_aliases_valid;
alter table public.exercise_library
  add constraint exercise_library_aliases_valid
  check (
    aliases is null
    or (
      cardinality(aliases) <= 20
      and array_position(aliases, null) is null
      and array_position(aliases, '') is null
      and length(array_to_string(aliases, '')) <= 1000
    )
  );

create unique index if not exists exercise_library_slug_unique_idx
  on public.exercise_library (slug)
  where slug is not null;

-- Starter rows are seeded by an administrator/service role and are read-only to
-- normal users. Existing owner policies are recreated with the explicit guard.
drop policy if exists "exercise_library_insert_own" on public.exercise_library;
create policy "exercise_library_insert_own" on public.exercise_library
  for insert to authenticated
  with check (created_by = auth.uid() and not is_starter);

drop policy if exists "exercise_library_update_own" on public.exercise_library;
create policy "exercise_library_update_own" on public.exercise_library
  for update to authenticated
  using (created_by = auth.uid() and not is_starter)
  with check (created_by = auth.uid() and not is_starter);

drop policy if exists "exercise_library_delete_own" on public.exercise_library;
create policy "exercise_library_delete_own" on public.exercise_library
  for delete to authenticated
  using (created_by = auth.uid() and not is_starter);

-- Defence in depth: even if a future policy/grant widens access, regular API
-- roles can neither modify/delete starter rows nor create/convert rows into
-- starter rows. Service role and superuser seeding are unaffected.
create or replace function public.protect_starter_exercise()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op in ('UPDATE', 'DELETE') and old.is_starter then
      raise exception 'Starter exercises are read-only.' using errcode = '42501';
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.is_starter then
      raise exception 'Only administrators can manage starter exercises.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists exercise_library_protect_starter on public.exercise_library;
create trigger exercise_library_protect_starter
  before insert or update or delete on public.exercise_library
  for each row execute function public.protect_starter_exercise();

-- Archive instead of deleting an exercise still referenced by any planned slot
-- or (once Phase 2 exists) a strength session exercise. The session table check
-- is dynamic so this migration does not depend on Phase 2 tables.
create or replace function public.archive_referenced_exercise()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referenced boolean;
begin
  v_referenced := exists (
    select 1 from public.workout_plans where exercise_id = old.id
  );
  if not v_referenced and to_regclass('public.strength_session_exercises') is not null then
    execute 'select exists (select 1 from public.strength_session_exercises where exercise_id = $1)'
      into v_referenced
      using old.id;
  end if;
  if v_referenced then
    update public.exercise_library
      set archived_at = now()
      where id = old.id and archived_at is null;
    return null;
  end if;
  return old;
end;
$$;
