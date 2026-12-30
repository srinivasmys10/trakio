-- ─────────────────────────────────────────────────────────────────────────────
-- Strength sessions (GYM_PLAN Phase 2A). Client-generated UUIDs, snapshot
-- exercise names, canonical kg/cm values and security-definer RPC writes.
-- Contract: docs/gym-integration/schema-review.md.
--
--   * strength_sessions / strength_session_exercises / strength_sets
--   * strength_session_tombstones (prevents offline delete resurrection)
--   * save_strength_session(p_session jsonb)
--   * delete_strength_session(p_session_id uuid)
-- Direct client writes are revoked; authenticated users may only select their
-- own rows. All writes are validated, owner-scoped and atomic.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Sessions ────────────────────────────────────────────────────────────────
create table if not exists public.strength_sessions (
  id                  uuid primary key,
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_mutation_id  text not null check (length(client_mutation_id) between 1 and 64),
  name                text not null default 'Workout' check (length(btrim(name)) between 1 and 80),
  notes               text check (notes is null or length(notes) <= 1000),
  started_at          timestamptz not null,
  ended_at            timestamptz not null,
  duration_s          integer not null check (duration_s between 0 and 86400),
  timezone            text not null check (length(timezone) between 1 and 64),
  local_date          date not null,
  is_deload           boolean not null default false,
  source              text not null default 'manual' check (source in ('manual', 'import', 'template')),
  source_uid          text check (source_uid is null or length(source_uid) between 1 and 200),
  client_updated_at   timestamptz not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint strength_sessions_ended_after_started check (ended_at >= started_at),
  constraint strength_sessions_id_user_unique unique (id, user_id),
  constraint strength_sessions_client_mutation_unique unique (user_id, client_mutation_id)
);

create unique index if not exists strength_sessions_source_uid_key
  on public.strength_sessions (user_id, source, source_uid)
  where source_uid is not null;

create index if not exists strength_sessions_user_started_idx
  on public.strength_sessions (user_id, started_at desc);

create index if not exists strength_sessions_user_local_date_idx
  on public.strength_sessions (user_id, local_date desc);

-- 2. Session exercises ────────────────────────────────────────────────────────
create table if not exists public.strength_session_exercises (
  id             uuid primary key,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id     uuid not null,
  exercise_id    bigint not null references public.exercise_library (id) on delete restrict,
  exercise_name  text not null check (length(btrim(exercise_name)) between 1 and 120),
  position       smallint not null check (position between 0 and 99),
  notes          text check (notes is null or length(notes) <= 1000),
  rest_s         smallint check (rest_s is null or rest_s between 0 and 3600),
  created_at     timestamptz not null default now(),
  constraint strength_session_exercises_id_user_unique unique (id, user_id),
  constraint strength_session_exercises_session_position_unique unique (session_id, position),
  constraint strength_session_exercises_session_owner_fk
    foreign key (session_id, user_id) references public.strength_sessions (id, user_id) on delete cascade
);

create index if not exists strength_session_exercises_session_idx
  on public.strength_session_exercises (session_id);
create index if not exists strength_session_exercises_user_exercise_idx
  on public.strength_session_exercises (user_id, exercise_id);

-- 3. Sets ─────────────────────────────────────────────────────────────────────
create table if not exists public.strength_sets (
  id                   uuid primary key,
  user_id              uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_exercise_id  uuid not null,
  position             smallint not null check (position between 0 and 199),
  reps                 smallint check (reps is null or reps between 0 and 1000),
  weight_kg            numeric(8, 3) check (weight_kg is null or weight_kg >= 0),
  set_kind             text not null default 'working' check (set_kind in ('working', 'warmup', 'drop', 'failure')),
  rpe                  numeric(3, 1) check (rpe is null or rpe between 1 and 10),
  rir                  smallint check (rir is null or rir between 0 and 10),
  duration_s           integer check (duration_s is null or duration_s between 0 and 86400),
  distance_m           numeric(10, 2) check (distance_m is null or distance_m >= 0),
  reps_left            smallint check (reps_left is null or reps_left between 0 and 1000),
  reps_right           smallint check (reps_right is null or reps_right between 0 and 1000),
  note                 text check (note is null or length(note) <= 500),
  created_at           timestamptz not null default now(),
  constraint strength_sets_id_user_unique unique (id, user_id),
  constraint strength_sets_exercise_position_unique unique (session_exercise_id, position),
  constraint strength_sets_has_result check (num_nonnulls(reps, duration_s, distance_m) >= 1),
  constraint strength_sets_exercise_owner_fk
    foreign key (session_exercise_id, user_id)
    references public.strength_session_exercises (id, user_id) on delete cascade
);

create index if not exists strength_sets_exercise_idx
  on public.strength_sets (session_exercise_id);
create index if not exists strength_sets_user_idx
  on public.strength_sets (user_id);

-- 4. Tombstones ───────────────────────────────────────────────────────────────
create table if not exists public.strength_session_tombstones (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id  uuid not null,
  deleted_at  timestamptz not null default now(),
  primary key (user_id, session_id)
);

-- 5. RLS and grants ───────────────────────────────────────────────────────────
alter table public.strength_sessions enable row level security;
alter table public.strength_session_exercises enable row level security;
alter table public.strength_sets enable row level security;
alter table public.strength_session_tombstones enable row level security;

drop policy if exists "strength_sessions_select_own" on public.strength_sessions;
create policy "strength_sessions_select_own" on public.strength_sessions
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "strength_session_exercises_select_own" on public.strength_session_exercises;
create policy "strength_session_exercises_select_own" on public.strength_session_exercises
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "strength_sets_select_own" on public.strength_sets;
create policy "strength_sets_select_own" on public.strength_sets
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "strength_session_tombstones_select_own" on public.strength_session_tombstones;
create policy "strength_session_tombstones_select_own" on public.strength_session_tombstones
  for select to authenticated using (user_id = auth.uid());

revoke all on table public.strength_sessions from public, anon, authenticated;
revoke all on table public.strength_session_exercises from public, anon, authenticated;
revoke all on table public.strength_sets from public, anon, authenticated;
revoke all on table public.strength_session_tombstones from public, anon, authenticated;

grant select on table public.strength_sessions to authenticated;
grant select on table public.strength_session_exercises to authenticated;
grant select on table public.strength_sets to authenticated;
grant select on table public.strength_session_tombstones to authenticated;

-- 6. RPC: save_strength_session ----------------------------------------------
create or replace function public.save_strength_session(p_session jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid              uuid := auth.uid();
  v_id               uuid;
  v_mutation         text;
  v_name             text;
  v_notes            text;
  v_started          timestamptz;
  v_ended            timestamptz;
  v_duration         integer;
  v_timezone         text;
  v_local_date       date;
  v_is_deload        boolean;
  v_source           text;
  v_source_uid       text;
  v_updated_at       timestamptz;
  v_existed          boolean;
  v_existing_user    uuid;
  v_existing_updated timestamptz;
  v_mutation_owner   uuid;
  v_exercise_count   integer;
  v_total_sets       integer := 0;
  v_ex             jsonb;
  v_set            jsonb;
  v_ex_id          uuid;
  v_exercise_id    bigint;
  v_ex_name        text;
  v_ex_pos         smallint;
  v_ex_notes       text;
  v_rest_s         smallint;
  v_set_id         uuid;
  v_set_pos        smallint;
  v_sets           jsonb;
  v_set_count      integer;
  v_archived       timestamptz;
  v_ref_exists     boolean;
  v_ex_ids         uuid[] := '{}';
  v_set_ids        uuid[] := '{}';
  v_ex_positions   smallint[] := '{}';
  v_positions      smallint[] := '{}';
  v_updated_row    timestamptz;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if p_session is null or jsonb_typeof(p_session) <> 'object' then
    raise exception 'Session payload must be an object.' using errcode = '22023';
  end if;
  if p_session ? 'user_id' and nullif(p_session ->> 'user_id', '') is not null
     and (p_session ->> 'user_id')::uuid is distinct from v_uid then
    raise exception 'Session belongs to another user.' using errcode = '42501';
  end if;

  -- Required scalar fields and formats.
  if nullif(p_session ->> 'id', '') is null
     or (p_session ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Session id must be a UUID.' using errcode = '22023';
  end if;
  v_id := (p_session ->> 'id')::uuid;

  v_mutation := p_session ->> 'client_mutation_id';
  if v_mutation is null or length(v_mutation) not between 1 and 64 then
    raise exception 'client_mutation_id must be 1 to 64 characters.' using errcode = '22023';
  end if;

  v_name := btrim(coalesce(p_session ->> 'name', ''));
  if v_name = '' then v_name := 'Workout'; end if;
  if length(v_name) > 80 then
    raise exception 'Session name is too long.' using errcode = '22023';
  end if;

  v_notes := nullif(p_session ->> 'notes', '');
  if v_notes is not null and length(v_notes) > 1000 then
    raise exception 'Session notes are too long.' using errcode = '22023';
  end if;

  v_timezone := p_session ->> 'timezone';
  if v_timezone is null or length(v_timezone) not between 1 and 64 then
    raise exception 'Invalid timezone.' using errcode = '22023';
  end if;
  if nullif(p_session ->> 'local_date', '') is null then
    raise exception 'local_date is required.' using errcode = '22023';
  end if;
  v_local_date := (p_session ->> 'local_date')::date;

  if nullif(p_session ->> 'started_at', '') is null or nullif(p_session ->> 'ended_at', '') is null
     or nullif(p_session ->> 'client_updated_at', '') is null then
    raise exception 'Session timestamps are required.' using errcode = '22023';
  end if;
  v_started := (p_session ->> 'started_at')::timestamptz;
  v_ended := (p_session ->> 'ended_at')::timestamptz;
  v_updated_at := (p_session ->> 'client_updated_at')::timestamptz;
  if v_ended < v_started then
    raise exception 'Session cannot end before it starts.' using errcode = '22023';
  end if;

  if p_session ? 'duration_s' and jsonb_typeof(p_session -> 'duration_s') <> 'number' then
    raise exception 'duration_s must be a number.' using errcode = '22023';
  end if;
  v_duration := (p_session ->> 'duration_s')::integer;
  if v_duration is null or v_duration not between 0 and 86400 then
    raise exception 'duration_s is out of range.' using errcode = '22023';
  end if;

  if p_session ? 'is_deload' and jsonb_typeof(p_session -> 'is_deload') <> 'boolean' then
    raise exception 'is_deload must be a boolean.' using errcode = '22023';
  end if;
  v_is_deload := coalesce((p_session ->> 'is_deload')::boolean, false);

  v_source := coalesce(nullif(p_session ->> 'source', ''), 'manual');
  if v_source not in ('manual', 'import', 'template') then
    raise exception 'Invalid session source.' using errcode = '22023';
  end if;
  v_source_uid := nullif(p_session ->> 'source_uid', '');
  if v_source_uid is not null and length(v_source_uid) not between 1 and 200 then
    raise exception 'Invalid source_uid.' using errcode = '22023';
  end if;

  if not (p_session ? 'exercises') or jsonb_typeof(p_session -> 'exercises') <> 'array' then
    raise exception 'exercises must be an array.' using errcode = '22023';
  end if;
  v_exercise_count := jsonb_array_length(p_session -> 'exercises');
  if v_exercise_count > 100 then
    raise exception 'A session can have at most 100 exercises.' using errcode = '22023';
  end if;

  -- Validate nested exercises and sets before touching stored rows.
  for v_ex in select value from jsonb_array_elements(p_session -> 'exercises') loop
    if jsonb_typeof(v_ex) <> 'object' then
      raise exception 'Each exercise must be an object.' using errcode = '22023';
    end if;
    if nullif(v_ex ->> 'id', '') is null
       or (v_ex ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Exercise id must be a UUID.' using errcode = '22023';
    end if;
    v_ex_id := (v_ex ->> 'id')::uuid;
    if v_ex_id = any(v_ex_ids) then
      raise exception 'Duplicate exercise id in session.' using errcode = '22023';
    end if;
    v_ex_ids := array_append(v_ex_ids, v_ex_id);

    if v_ex ? 'exercise_id' and jsonb_typeof(v_ex -> 'exercise_id') <> 'number' then
      raise exception 'exercise_id must be a number.' using errcode = '22023';
    end if;
    v_exercise_id := (v_ex ->> 'exercise_id')::bigint;
    if v_exercise_id is null or v_exercise_id <= 0 then
      raise exception 'exercise_id is required.' using errcode = '22023';
    end if;

    v_ex_name := btrim(coalesce(v_ex ->> 'exercise_name', ''));
    if length(v_ex_name) not between 1 and 120 then
      raise exception 'exercise_name must be 1 to 120 characters.' using errcode = '22023';
    end if;

    if v_ex ? 'position' and jsonb_typeof(v_ex -> 'position') <> 'number' then
      raise exception 'Exercise position must be a number.' using errcode = '22023';
    end if;
    v_ex_pos := (v_ex ->> 'position')::smallint;
    if v_ex_pos is null or v_ex_pos not between 0 and 99 then
      raise exception 'Exercise position is out of range.' using errcode = '22023';
    end if;
    if v_ex_pos = any(v_ex_positions) then
      raise exception 'Duplicate exercise position in session.' using errcode = '22023';
    end if;
    v_ex_positions := array_append(v_ex_positions, v_ex_pos);

    v_ex_notes := nullif(v_ex ->> 'notes', '');
    if v_ex_notes is not null and length(v_ex_notes) > 1000 then
      raise exception 'Exercise notes are too long.' using errcode = '22023';
    end if;

    if v_ex ? 'rest_s' and jsonb_typeof(v_ex -> 'rest_s') not in ('number', 'null') then
      raise exception 'rest_s must be a number or null.' using errcode = '22023';
    end if;
    v_rest_s := (v_ex ->> 'rest_s')::smallint;
    if v_rest_s is not null and v_rest_s not between 0 and 3600 then
      raise exception 'rest_s is out of range.' using errcode = '22023';
    end if;

    v_sets := coalesce(v_ex -> 'sets', '[]'::jsonb);
    if jsonb_typeof(v_sets) <> 'array' then
      raise exception 'Exercise sets must be an array.' using errcode = '22023';
    end if;
    v_set_count := jsonb_array_length(v_sets);
    if v_set_count > 50 then
      raise exception 'An exercise can have at most 50 sets.' using errcode = '22023';
    end if;
    v_total_sets := v_total_sets + v_set_count;
    if v_total_sets > 1000 then
      raise exception 'A session can have at most 1000 sets.' using errcode = '22023';
    end if;

    v_positions := '{}';
    for v_set in select value from jsonb_array_elements(v_sets) loop
      if jsonb_typeof(v_set) <> 'object' then
        raise exception 'Each set must be an object.' using errcode = '22023';
      end if;
      if nullif(v_set ->> 'id', '') is null
         or (v_set ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Set id must be a UUID.' using errcode = '22023';
      end if;
      v_set_id := (v_set ->> 'id')::uuid;
      if v_set_id = any(v_set_ids) then
        raise exception 'Duplicate set id in session.' using errcode = '22023';
      end if;
      v_set_ids := array_append(v_set_ids, v_set_id);

      if v_set ? 'position' and jsonb_typeof(v_set -> 'position') <> 'number' then
        raise exception 'Set position must be a number.' using errcode = '22023';
      end if;
      v_set_pos := (v_set ->> 'position')::smallint;
      if v_set_pos is null or v_set_pos not between 0 and 199 then
        raise exception 'Set position is out of range.' using errcode = '22023';
      end if;
      if v_set_pos = any(v_positions) then
        raise exception 'Duplicate set position in exercise.' using errcode = '22023';
      end if;
      v_positions := array_append(v_positions, v_set_pos);

      if coalesce(v_set ->> 'set_kind', 'working') not in ('working', 'warmup', 'drop', 'failure') then
        raise exception 'Invalid set_kind.' using errcode = '22023';
      end if;
      if (v_set ->> 'reps') is null and (v_set ->> 'duration_s') is null and (v_set ->> 'distance_m') is null then
        raise exception 'A set must record reps, duration or distance.' using errcode = '22023';
      end if;

      if (v_set ? 'reps' and jsonb_typeof(v_set -> 'reps') not in ('number', 'null'))
        or (v_set ? 'weight_kg' and jsonb_typeof(v_set -> 'weight_kg') not in ('number', 'null'))
        or (v_set ? 'rpe' and jsonb_typeof(v_set -> 'rpe') not in ('number', 'null'))
        or (v_set ? 'rir' and jsonb_typeof(v_set -> 'rir') not in ('number', 'null'))
        or (v_set ? 'duration_s' and jsonb_typeof(v_set -> 'duration_s') not in ('number', 'null'))
        or (v_set ? 'distance_m' and jsonb_typeof(v_set -> 'distance_m') not in ('number', 'null'))
        or (v_set ? 'reps_left' and jsonb_typeof(v_set -> 'reps_left') not in ('number', 'null'))
        or (v_set ? 'reps_right' and jsonb_typeof(v_set -> 'reps_right') not in ('number', 'null')) then
        raise exception 'Set numeric fields must be numbers or null.' using errcode = '22023';
      end if;
      if length(coalesce(v_set ->> 'note', '')) > 500 then
        raise exception 'Set note is too long.' using errcode = '22023';
      end if;
    end loop;

    -- Exercise must exist; archived exercises are only allowed for sessions
    -- that already referenced them before this edit.
    select archived_at into v_archived from public.exercise_library where id = v_exercise_id;
    if not found then
      raise exception 'Exercise not found.' using errcode = '22023';
    end if;
    if v_archived is not null then
      v_ref_exists := false;
      if exists (select 1 from public.strength_sessions s where s.id = v_id and s.user_id = v_uid) then
        select exists (
          select 1 from public.strength_session_exercises e
          where e.session_id = v_id and e.user_id = v_uid and e.exercise_id = v_exercise_id
        ) into v_ref_exists;
      end if;
      if not v_ref_exists then
        raise exception 'Archived exercises cannot be added to a session.' using errcode = '22023';
      end if;
    end if;
  end loop;

  -- Ownership and duplicate mutation checks.
  select user_id, client_updated_at into v_existing_user, v_existing_updated
    from public.strength_sessions where id = v_id;
  v_existed := found;
  if v_existed and v_existing_user is distinct from v_uid then
    raise exception 'Session not found.' using errcode = '22023';
  end if;

  select id into v_mutation_owner
    from public.strength_sessions
    where user_id = v_uid and client_mutation_id = v_mutation;
  if found and v_mutation_owner is distinct from v_id then
    raise exception 'client_mutation_id was already used for another session.' using errcode = '22023';
  end if;

  -- Tombstone prevents resurrection; stale writes are rejected without changes.
  if exists (
    select 1 from public.strength_session_tombstones t
    where t.user_id = v_uid and t.session_id = v_id
  ) then
    return jsonb_build_object('status', 'deleted');
  end if;
  if v_existed and v_updated_at < v_existing_updated then
    return jsonb_build_object('status', 'stale');
  end if;

  if v_existed then
    update public.strength_sessions
       set client_mutation_id = v_mutation,
           name = v_name,
           notes = v_notes,
           started_at = v_started,
           ended_at = v_ended,
           duration_s = v_duration,
           timezone = v_timezone,
           local_date = v_local_date,
           is_deload = v_is_deload,
           source = v_source,
           source_uid = v_source_uid,
           client_updated_at = v_updated_at,
           updated_at = now()
     where id = v_id and user_id = v_uid
     returning updated_at into v_updated_row;

    delete from public.strength_session_exercises where session_id = v_id and user_id = v_uid;
  else
    insert into public.strength_sessions (
      id, user_id, client_mutation_id, name, notes, started_at, ended_at,
      duration_s, timezone, local_date, is_deload, source, source_uid, client_updated_at
    ) values (
      v_id, v_uid, v_mutation, v_name, v_notes, v_started, v_ended,
      v_duration, v_timezone, v_local_date, v_is_deload, v_source, v_source_uid, v_updated_at
    ) returning updated_at into v_updated_row;
  end if;

  for v_ex in select value from jsonb_array_elements(p_session -> 'exercises') loop
    v_ex_id := (v_ex ->> 'id')::uuid;
    v_exercise_id := (v_ex ->> 'exercise_id')::bigint;
    v_ex_name := btrim(v_ex ->> 'exercise_name');
    v_ex_pos := (v_ex ->> 'position')::smallint;
    v_ex_notes := nullif(v_ex ->> 'notes', '');
    v_rest_s := (v_ex ->> 'rest_s')::smallint;

    insert into public.strength_session_exercises (
      id, user_id, session_id, exercise_id, exercise_name, position, notes, rest_s
    ) values (
      v_ex_id, v_uid, v_id, v_exercise_id, v_ex_name, v_ex_pos, v_ex_notes, v_rest_s
    );

    v_sets := coalesce(v_ex -> 'sets', '[]'::jsonb);
    for v_set in select value from jsonb_array_elements(v_sets) loop
      v_set_id := (v_set ->> 'id')::uuid;
      insert into public.strength_sets (
        id, user_id, session_exercise_id, position, reps, weight_kg, set_kind, rpe, rir,
        duration_s, distance_m, reps_left, reps_right, note
      ) values (
        v_set_id,
        v_uid,
        v_ex_id,
        (v_set ->> 'position')::smallint,
        (v_set ->> 'reps')::smallint,
        (v_set ->> 'weight_kg')::numeric(8, 3),
        coalesce(nullif(v_set ->> 'set_kind', ''), 'working'),
        (v_set ->> 'rpe')::numeric(3, 1),
        (v_set ->> 'rir')::smallint,
        (v_set ->> 'duration_s')::integer,
        (v_set ->> 'distance_m')::numeric(10, 2),
        (v_set ->> 'reps_left')::smallint,
        (v_set ->> 'reps_right')::smallint,
        nullif(v_set ->> 'note', '')
      );
    end loop;
  end loop;

  return jsonb_build_object(
    'status', 'saved',
    'id', v_id,
    'updated_at', coalesce(v_updated_row, now())
  );
end;
$$;

-- 7. RPC: delete_strength_session --------------------------------------------
create or replace function public.delete_strength_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if p_session_id is null then
    raise exception 'Session id is required.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.strength_session_tombstones t
    where t.user_id = v_uid and t.session_id = p_session_id
  ) then
    return jsonb_build_object('status', 'deleted');
  end if;
  delete from public.strength_sessions where id = p_session_id and user_id = v_uid;
  insert into public.strength_session_tombstones (user_id, session_id)
  values (v_uid, p_session_id)
  on conflict do nothing;
  return jsonb_build_object('status', 'deleted');
end;
$$;

revoke all on function public.save_strength_session(jsonb) from public, anon;
revoke all on function public.delete_strength_session(uuid) from public, anon;
grant execute on function public.save_strength_session(jsonb) to authenticated;
grant execute on function public.delete_strength_session(uuid) to authenticated;
