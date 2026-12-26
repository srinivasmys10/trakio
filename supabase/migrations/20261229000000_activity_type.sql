-- ─────────────────────────────────────────────────────────────────────────────
-- Activity type: runs and walks share the run-activity pipeline (additive).
--   * run_activities.activity_type / free_runs.activity_type: 'run' | 'walk'
--   * Existing rows default to 'run'.
--   * Walks count toward history, stats, streaks and XP like free runs; only
--     their measured values stay immutable, and the type is set once at save.
--   * save_run_activity mirrors the type into the free_runs row.
-- Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.run_activities
  add column if not exists activity_type text not null default 'run'
  check (activity_type in ('run', 'walk'));

alter table public.free_runs
  add column if not exists activity_type text not null default 'run'
  check (activity_type in ('run', 'walk'));

-- 1. Measured values never change after saving; activity_type is measured too.
create or replace function public.run_activities_guard_measured()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.activity_type is distinct from old.activity_type
    or new.started_at is distinct from old.started_at
    or new.timezone is distinct from old.timezone
    or new.local_date is distinct from old.local_date
    or new.elapsed_s is distinct from old.elapsed_s
    or new.moving_s is distinct from old.moving_s
    or new.moving_time_estimated is distinct from old.moving_time_estimated
    or new.distance_m is distinct from old.distance_m
    or new.elevation_gain_m is distinct from old.elevation_gain_m
    or new.elevation_loss_m is distinct from old.elevation_loss_m
    or new.avg_heart_rate_bpm is distinct from old.avg_heart_rate_bpm
    or new.max_heart_rate_bpm is distinct from old.max_heart_rate_bpm
    or new.avg_cadence_spm is distinct from old.avg_cadence_spm
    or new.calories_kcal is distinct from old.calories_kcal
    or new.source is distinct from old.source
    or new.source_uid is distinct from old.source_uid
    or new.recording_platform is distinct from old.recording_platform
    or new.has_route is distinct from old.has_route
    or new.route_bounds is distinct from old.route_bounds
    or new.gps_quality is distinct from old.gps_quality
    or new.engine_version is distinct from old.engine_version
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Measured run values cannot be changed.' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- 2. Keep the free_runs mirror consistent for linked rich runs.
create or replace function public.free_runs_guard_linked_activity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (select 1 from public.run_activities a where a.id = old.ref and a.user_id = old.user_id) then
    new.ref := old.ref;
    new.run_date := old.run_date;
    new.distance_m := old.distance_m;
    new.duration_s := old.duration_s;
    new.activity_type := old.activity_type;
  end if;
  return new;
end;
$$;

-- 3. Save RPC: read and store activity_type (default 'run'), mirror into free_runs.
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
  v_existed     boolean;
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
  v_id := (p_activity ->> 'id')::uuid;
  if v_id is null then
    raise exception 'Activity id is required.' using errcode = '22023';
  end if;
  if p_splits is not null and jsonb_typeof(p_splits) <> 'array' then
    raise exception 'Splits payload must be an array.' using errcode = '22023';
  end if;
  v_updated_at := coalesce((p_activity ->> 'client_updated_at')::timestamptz, now());

  if exists (select 1 from public.run_activity_tombstones t where t.user_id = v_uid and t.activity_id = v_id) then
    if not coalesce(p_restore, false) then
      return jsonb_build_object('status', 'deleted');
    end if;
    delete from public.run_activity_tombstones where user_id = v_uid and activity_id = v_id;
  end if;

  v_existed := exists (select 1 from public.run_activities a where a.id = v_id and a.user_id = v_uid);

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
      raise;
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
end;
$$;

revoke all on function public.save_run_activity(jsonb, jsonb, jsonb, boolean) from public;
grant execute on function public.save_run_activity(jsonb, jsonb, jsonb, boolean) to authenticated;
