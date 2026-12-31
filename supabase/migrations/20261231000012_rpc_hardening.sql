-- ─────────────────────────────────────────────────────────────────────────────
-- Replay RPC hardening: serialize per-row writes, deterministic timestamp
-- conflicts, explicit unique-violation statuses and input-cast validation.
-- ─────────────────────────────────────────────────────────────────────────────

-- Safe timestamp cast helper for user-supplied JSON values.
create or replace function public.rpc_try_timestamptz(p_value text)
returns timestamptz
language plpgsql
immutable
set search_path = public
as $$
begin
  return p_value::timestamptz;
exception when others then
  return null;
end;
$$;
revoke all on function public.rpc_try_timestamptz(text) from public;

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
  v_existing_mutation text;
  v_existing_row_updated timestamptz;
  v_mutation_owner   uuid;
  v_constraint       text;
  v_message          text;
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

  -- Serialize concurrent saves for the same user/session (including absent rows)
  -- before any existence, tombstone or timestamp checks.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || v_id::text, 0));

  -- Ownership and duplicate mutation checks (row locked for update).
  select user_id, client_updated_at, client_mutation_id, updated_at
    into v_existing_user, v_existing_updated, v_existing_mutation, v_existing_row_updated
    from public.strength_sessions where id = v_id
   for update;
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
  if v_existed and v_updated_at = v_existing_updated then
    -- Retrying the exact same mutation is idempotent; a different write with
    -- the same timestamp is a deterministic conflict instead of last-write-wins.
    if v_existing_mutation = v_mutation then
      return jsonb_build_object(
        'status', 'saved',
        'id', v_id,
        'updated_at', coalesce(v_existing_row_updated, now()),
        'idempotent', true
      );
    end if;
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
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name, v_message = message_text;
    if v_constraint = 'strength_sessions_source_uid_key'
       or v_message like '%strength_sessions_source_uid_key%' then
      return jsonb_build_object('status', 'duplicate');
    end if;
    return jsonb_build_object('status', 'conflict');
  when invalid_text_representation or invalid_datetime_format
    or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'Session contains an invalid value.' using errcode = '22023';
end;
$$;

create or replace function public.save_run_activity(
  p_activity jsonb,
  p_splits   jsonb default '[]'::jsonb,
  p_stream   jsonb default null,
  p_restore  boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid         uuid := auth.uid();
  v_id          uuid;
  v_id_text     text;
  v_existed     boolean;
  v_existing_id uuid;
  v_row         public.run_activities%rowtype;
  v_updated_at  timestamptz;
  v_free_run_id bigint;
  v_constraint  text;
  v_message     text;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if p_activity is null or jsonb_typeof(p_activity) <> 'object' then
    raise exception 'Activity payload must be an object.' using errcode = '22023';
  end if;
  if p_activity ? 'user_id' and (p_activity ->> 'user_id') is distinct from v_uid::text then
    raise exception 'Activity belongs to another user.' using errcode = '42501';
  end if;
  v_id_text := nullif(btrim(coalesce(p_activity ->> 'id', '')), '');
  if v_id_text is null then
    raise exception 'Activity id is required.' using errcode = '22023';
  end if;
  if v_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Activity id must be a UUID.' using errcode = '22023';
  end if;
  v_id := v_id_text::uuid;
  if p_splits is not null and jsonb_typeof(p_splits) <> 'array' then
    raise exception 'Splits payload must be an array.' using errcode = '22023';
  end if;
  if nullif(p_activity ->> 'client_updated_at', '') is null then
    v_updated_at := now();
  else
    v_updated_at := public.rpc_try_timestamptz(p_activity ->> 'client_updated_at');
    if v_updated_at is null then
      raise exception 'Invalid edit timestamp.' using errcode = '22023';
    end if;
  end if;
  if v_updated_at > now() + interval '5 minutes' then
    raise exception 'Edit timestamp is too far in the future.' using errcode = '22023';
  end if;

  -- Serialize concurrent writes for the same user/activity id before checks.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || v_id::text, 0));

  if exists (select 1 from public.run_activity_tombstones t where t.user_id = v_uid and t.activity_id = v_id) then
    if not coalesce(p_restore, false) then
      return jsonb_build_object('status', 'deleted');
    end if;
    delete from public.run_activity_tombstones where user_id = v_uid and activity_id = v_id;
  end if;

  select a.id into v_existing_id
    from public.run_activities a
   where a.id = v_id and a.user_id = v_uid
   for update;
  v_existed := found;

  if v_existed then
    -- Replay of a save that already landed: measured values stay, newer details win.
    update public.run_activities
       set title = coalesce(nullif(btrim(p_activity ->> 'title'), ''), case when activity_type = 'walk' then 'Walk' else 'Run' end),
           notes = nullif(p_activity ->> 'notes', ''),
           rpe = (p_activity ->> 'rpe')::smallint,
           client_updated_at = v_updated_at
     where id = v_id and user_id = v_uid and client_updated_at < v_updated_at;
  else
    -- The same file / Health Connect record already imported under another id
    -- (two devices imported it offline): keep the first, tell the client.
    if nullif(p_activity ->> 'source_uid', '') is not null and exists (
      select 1 from public.run_activities a
       where a.user_id = v_uid
         and a.source = p_activity ->> 'source'
         and a.source_uid = p_activity ->> 'source_uid'
    ) then
      return jsonb_build_object('status', 'duplicate');
    end if;
    begin
      insert into public.run_activities (
      id, user_id, title, notes, rpe, started_at, timezone, local_date,
      elapsed_s, moving_s, moving_time_estimated, distance_m,
      elevation_gain_m, elevation_loss_m, avg_heart_rate_bpm, max_heart_rate_bpm,
      avg_cadence_spm, calories_kcal, source, source_uid, recording_platform,
      has_route, route_bounds, gps_quality, engine_version, activity_type, client_updated_at
    ) values (
      v_id,
      v_uid,
      coalesce(nullif(btrim(p_activity ->> 'title'), ''), case when coalesce(nullif(p_activity ->> 'activity_type', ''), 'run') = 'walk' then 'Walk' else 'Run' end),
      nullif(p_activity ->> 'notes', ''),
      (p_activity ->> 'rpe')::smallint,
      (p_activity ->> 'started_at')::timestamptz,
      p_activity ->> 'timezone',
      (p_activity ->> 'local_date')::date,
      (p_activity ->> 'elapsed_s')::integer,
      (p_activity ->> 'moving_s')::integer,
      coalesce((p_activity ->> 'moving_time_estimated')::boolean, false),
      (p_activity ->> 'distance_m')::integer,
      (p_activity ->> 'elevation_gain_m')::real,
      (p_activity ->> 'elevation_loss_m')::real,
      (p_activity ->> 'avg_heart_rate_bpm')::real,
      (p_activity ->> 'max_heart_rate_bpm')::real,
      (p_activity ->> 'avg_cadence_spm')::real,
      (p_activity ->> 'calories_kcal')::integer,
      p_activity ->> 'source',
      nullif(p_activity ->> 'source_uid', ''),
      p_activity ->> 'recording_platform',
      coalesce((p_activity ->> 'has_route')::boolean, false),
      nullif(p_activity -> 'route_bounds', 'null'::jsonb),
      nullif(p_activity -> 'gps_quality', 'null'::jsonb),
      coalesce((p_activity ->> 'engine_version')::smallint, 1),
      coalesce(nullif(p_activity ->> 'activity_type', ''), 'run'),
      v_updated_at
    );
    exception when unique_violation then
      -- Two devices racing to import the same file: the pre-check above both
      -- passed, the unique index picked one, and this one is a duplicate too.
      get stacked diagnostics v_constraint = constraint_name, v_message = message_text;
      if v_constraint = 'run_activities_source_uid_key'
          or v_message like '%run_activities_source_uid_key%' then
        return jsonb_build_object('status', 'duplicate');
      end if;
      -- An id owned by another account must never be treated as our copy.
      if exists (select 1 from public.run_activities a where a.id = v_id and a.user_id <> v_uid) then
        raise exception 'Activity id is already in use.' using errcode = '23505';
      end if;
      select f.id into v_free_run_id
        from public.free_runs f
       where f.user_id = v_uid and f.ref = v_id;
      return jsonb_build_object('status', 'exists', 'free_run_id', v_free_run_id);
    end;

    insert into public.run_activity_splits (
      activity_id, user_id, split_index, start_ms, end_ms, distance_m, elapsed_ms, moving_ms,
      pace_s_per_km, elevation_delta_m, avg_heart_rate_bpm, avg_cadence_spm, is_partial
    )
    select v_id, v_uid, s.split_index, s.start_ms, s.end_ms, s.distance_m, s.elapsed_ms, s.moving_ms,
           s.pace_s_per_km, s.elevation_delta_m, s.avg_heart_rate_bpm, s.avg_cadence_spm,
           coalesce(s.is_partial, false)
      from jsonb_to_recordset(coalesce(p_splits, '[]'::jsonb)) as s(
        split_index smallint, start_ms integer, end_ms integer, distance_m real,
        elapsed_ms integer, moving_ms integer, pace_s_per_km real, elevation_delta_m real,
        avg_heart_rate_bpm real, avg_cadence_spm real, is_partial boolean
      );

    if p_stream is not null and jsonb_typeof(p_stream) = 'object' then
      insert into public.run_activity_streams (activity_id, user_id, encoding, data, sample_count, byte_size, sha256)
      values (
        v_id,
        v_uid,
        p_stream ->> 'encoding',
        p_stream ->> 'data',
        (p_stream ->> 'sample_count')::integer,
        (p_stream ->> 'byte_size')::integer,
        nullif(p_stream ->> 'sha256', '')
      );
    end if;
  end if;

  -- Mirror the summary into free_runs (history, stats, streaks, XP).
  select * into v_row from public.run_activities a where a.id = v_id and a.user_id = v_uid;
  insert into public.free_runs as f (user_id, ref, run_date, distance_m, duration_s, notes, activity_type)
  values (
    v_uid, v_id, v_row.local_date, v_row.distance_m,
    case when v_row.moving_s > 0 then v_row.moving_s else v_row.elapsed_s end,
    v_row.notes, v_row.activity_type
  )
  on conflict (user_id, ref) do update
    set notes = excluded.notes, updated_at = now()
    where f.notes is distinct from excluded.notes
  returning f.id into v_free_run_id;
  if v_free_run_id is null then
    select f.id into v_free_run_id from public.free_runs f where f.user_id = v_uid and f.ref = v_id;
  end if;

  return jsonb_build_object(
    'status', case when v_existed then 'exists' else 'saved' end,
    'free_run_id', v_free_run_id
  );
exception
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name, v_message = message_text;
    if v_constraint = 'run_activities_source_uid_key'
       or v_message like '%run_activities_source_uid_key%' then
      return jsonb_build_object('status', 'duplicate');
    end if;
    if exists (select 1 from public.run_activities a where a.id = v_id and a.user_id <> v_uid) then
      raise exception 'Activity id is already in use.' using errcode = '23505';
    end if;
    select f.id into v_free_run_id
      from public.free_runs f
     where f.user_id = v_uid and f.ref = v_id;
    return jsonb_build_object('status', 'exists', 'free_run_id', v_free_run_id);
  when invalid_text_representation or invalid_datetime_format
    or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'Activity contains an invalid value.' using errcode = '22023';
end;
$$;
-- Re-grant signatures after replace.
revoke all on function public.save_strength_session(jsonb) from public, anon;
grant execute on function public.save_strength_session(jsonb) to authenticated;
revoke all on function public.save_run_activity(jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_run_activity(jsonb, jsonb, jsonb, boolean) to authenticated;
