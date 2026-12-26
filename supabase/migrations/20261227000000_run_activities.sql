-- ─────────────────────────────────────────────────────────────────────────────
-- Rich run activities (PLAN.md §3.2, milestone M2). Additive only.
--   * run_activities         one row per GPS-recorded or imported run
--   * run_activity_splits    1 km splits (plus a final partial split)
--   * run_activity_streams   compressed sample stream (route, HR, …), one row
--   * run_activity_tombstones  ids the user deleted, so a delayed offline
--                              save from another device cannot resurrect them
-- Every rich run is mirrored into free_runs (ref = run_activities.id), so
-- history, stats, streaks and Arcade XP keep working with no new aggregation.
--
-- Writes go through three RPCs (save_run_activity is security definer because
-- splits/streams are RPC-only tables; every RPC still scopes by auth.uid()):
--   save_run_activity(p_activity, p_splits, p_stream, p_restore)
--       atomic insert of activity + splits + stream + free_runs mirror;
--       idempotent for offline replay; refuses tombstoned ids unless restoring.
--   update_run_activity_details(p_id, p_title, p_notes, p_rpe, p_client_updated_at)
--       last-write-wins edit of title/notes/RPE, mirrored to free_runs.notes.
--   delete_run_activity(p_id)
--       removes the activity (cascade), its free_runs mirror, and records a tombstone.
-- Measured values (time, distance, route, splits, stream) are immutable.
-- Triggers keep the existing free-run UI from breaking the pairing: editing a
-- linked free run only changes its notes, and deleting it deletes the activity.
-- Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Activities ───────────────────────────────────────────────────────────────
create table if not exists public.run_activities (
  id                    uuid primary key,
  user_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title                 text not null default 'Run' check (length(btrim(title)) between 1 and 80),
  notes                 text check (notes is null or length(notes) <= 500),
  rpe                   smallint check (rpe is null or rpe between 1 and 10),
  started_at            timestamptz not null,
  timezone              text not null check (length(timezone) between 1 and 64),
  local_date            date not null,
  elapsed_s             integer not null check (elapsed_s between 0 and 86400),
  moving_s              integer not null check (moving_s between 0 and 86400),
  moving_time_estimated boolean not null default false,
  distance_m            integer not null check (distance_m between 0 and 200000),
  elevation_gain_m      real check (elevation_gain_m is null or elevation_gain_m between 0 and 20000),
  elevation_loss_m      real check (elevation_loss_m is null or elevation_loss_m between 0 and 20000),
  avg_heart_rate_bpm    real check (avg_heart_rate_bpm is null or avg_heart_rate_bpm between 20 and 250),
  max_heart_rate_bpm    real check (max_heart_rate_bpm is null or max_heart_rate_bpm between 20 and 250),
  avg_cadence_spm       real check (avg_cadence_spm is null or avg_cadence_spm between 0 and 300),
  calories_kcal         integer check (calories_kcal is null or calories_kcal between 0 and 20000),
  source                text not null check (source in ('phone', 'health_connect', 'file_import')),
  source_uid            text check (source_uid is null or length(source_uid) between 1 and 200),
  recording_platform    text check (recording_platform is null or recording_platform in ('android', 'ios', 'web')),
  has_route             boolean not null default false,
  route_bounds          jsonb check (route_bounds is null or jsonb_typeof(route_bounds) = 'object'),
  gps_quality           jsonb check (gps_quality is null or (jsonb_typeof(gps_quality) = 'object' and octet_length(gps_quality::text) <= 4096)),
  engine_version        smallint not null default 1 check (engine_version >= 1),
  -- Client clock of the last title/notes/RPE edit; newer wins across devices.
  client_updated_at     timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint run_activities_moving_le_elapsed check (moving_s <= elapsed_s)
);

-- Stops the same Health Connect session or file from being imported twice.
create unique index if not exists run_activities_source_uid_key
  on public.run_activities (user_id, source, source_uid)
  where source_uid is not null;

create index if not exists run_activities_user_started_idx
  on public.run_activities (user_id, started_at desc);

alter table public.run_activities enable row level security;

drop policy if exists "run_activities_select_own" on public.run_activities;
create policy "run_activities_select_own" on public.run_activities
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "run_activities_insert_own" on public.run_activities;
create policy "run_activities_insert_own" on public.run_activities
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "run_activities_update_own" on public.run_activities;
create policy "run_activities_update_own" on public.run_activities
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "run_activities_delete_own" on public.run_activities;
create policy "run_activities_delete_own" on public.run_activities
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, update, delete on public.run_activities to authenticated;

-- Measured values never change after saving; only title/notes/RPE do.
create or replace function public.run_activities_guard_measured()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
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

drop trigger if exists run_activities_guard_measured on public.run_activities;
create trigger run_activities_guard_measured
  before update on public.run_activities
  for each row execute function public.run_activities_guard_measured();

-- 2. Splits ───────────────────────────────────────────────────────────────────
create table if not exists public.run_activity_splits (
  activity_id        uuid not null references public.run_activities (id) on delete cascade,
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  split_index        smallint not null check (split_index between 1 and 1000),
  start_ms           integer not null check (start_ms >= 0),
  end_ms             integer not null,
  distance_m         real not null check (distance_m between 0 and 200000),
  elapsed_ms         integer not null check (elapsed_ms >= 0),
  moving_ms          integer not null check (moving_ms >= 0),
  pace_s_per_km      real check (pace_s_per_km is null or pace_s_per_km > 0),
  elevation_delta_m  real,
  avg_heart_rate_bpm real check (avg_heart_rate_bpm is null or avg_heart_rate_bpm between 20 and 250),
  avg_cadence_spm    real check (avg_cadence_spm is null or avg_cadence_spm between 0 and 300),
  is_partial         boolean not null default false,
  primary key (activity_id, split_index),
  constraint run_activity_splits_times check (end_ms >= start_ms and moving_ms <= elapsed_ms)
);

alter table public.run_activity_splits enable row level security;

drop policy if exists "run_activity_splits_select_own" on public.run_activity_splits;
create policy "run_activity_splits_select_own" on public.run_activity_splits
  for select to authenticated
  using (user_id = auth.uid());

-- Splits are measured values and are only written by save_run_activity();
-- clients can read their own rows but not insert, replace or delete them.
drop policy if exists "run_activity_splits_insert_own" on public.run_activity_splits;
drop policy if exists "run_activity_splits_delete_own" on public.run_activity_splits;
revoke insert, update, delete on public.run_activity_splits from authenticated;
grant select on public.run_activity_splits to authenticated;

-- 3. Streams ──────────────────────────────────────────────────────────────────
-- Postgres for v1 (RLS, cascade, offline replay, account cleanup for free).
-- A 1-hour run is ~50–100 KB compressed; move to private Storage if streams
-- grow beyond that (PLAN §3.2).
create table if not exists public.run_activity_streams (
  activity_id  uuid primary key references public.run_activities (id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  encoding     text not null check (encoding in ('gzip-base64-json-v1', 'base64-json-v1')),
  data         text not null check (length(data) between 1 and 12000000),
  sample_count integer not null check (sample_count between 0 and 800000),
  byte_size    integer not null check (byte_size between 0 and 9000000),
  sha256       text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  created_at   timestamptz not null default now()
);

alter table public.run_activity_streams enable row level security;

drop policy if exists "run_activity_streams_select_own" on public.run_activity_streams;
create policy "run_activity_streams_select_own" on public.run_activity_streams
  for select to authenticated
  using (user_id = auth.uid());

-- Streams are immutable once saved; only save_run_activity() writes them.
drop policy if exists "run_activity_streams_insert_own" on public.run_activity_streams;
drop policy if exists "run_activity_streams_delete_own" on public.run_activity_streams;
revoke insert, update, delete on public.run_activity_streams from authenticated;
grant select on public.run_activity_streams to authenticated;

-- 4. Tombstones ───────────────────────────────────────────────────────────────
create table if not exists public.run_activity_tombstones (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  activity_id uuid not null,
  deleted_at  timestamptz not null default now(),
  primary key (user_id, activity_id)
);

alter table public.run_activity_tombstones enable row level security;

drop policy if exists "run_activity_tombstones_select_own" on public.run_activity_tombstones;
create policy "run_activity_tombstones_select_own" on public.run_activity_tombstones
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "run_activity_tombstones_insert_own" on public.run_activity_tombstones;
create policy "run_activity_tombstones_insert_own" on public.run_activity_tombstones
  for insert to authenticated
  with check (user_id = auth.uid());

-- Tombstones are only removed by save_run_activity(..., p_restore => true), so
-- a delayed non-restore replay cannot be resurrected by deleting a tombstone.
drop policy if exists "run_activity_tombstones_delete_own" on public.run_activity_tombstones;
revoke delete on public.run_activity_tombstones from authenticated;
grant select, insert on public.run_activity_tombstones to authenticated;

-- 5. Keep the free_runs mirror consistent ─────────────────────────────────────
-- Until the run detail page owns editing (M3), the existing free-run form can
-- still edit or delete a mirrored row. Editing keeps the measured values and
-- only copies notes to the activity; deleting removes the activity too.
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
  end if;
  return new;
end;
$$;

drop trigger if exists free_runs_guard_linked_activity on public.free_runs;
create trigger free_runs_guard_linked_activity
  before update on public.free_runs
  for each row execute function public.free_runs_guard_linked_activity();

create or replace function public.free_runs_sync_linked_notes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.notes is distinct from old.notes then
    update public.run_activities
       set notes = new.notes,
           client_updated_at = greatest(client_updated_at, now())
     where id = new.ref
       and user_id = new.user_id
       and notes is distinct from new.notes;
  end if;
  return null;
end;
$$;

drop trigger if exists free_runs_sync_linked_notes on public.free_runs;
create trigger free_runs_sync_linked_notes
  after update on public.free_runs
  for each row execute function public.free_runs_sync_linked_notes();

-- Direct updates to run_activities (the RPC also mirrors explicitly) keep the
-- free_runs run-list notes in step.
create or replace function public.run_activities_sync_free_run_notes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.notes is distinct from old.notes then
    update public.free_runs
       set notes = new.notes,
           updated_at = now()
     where ref = new.id
       and user_id = new.user_id
       and notes is distinct from new.notes;
  end if;
  return null;
end;
$$;

drop trigger if exists run_activities_sync_free_run_notes on public.run_activities;
create trigger run_activities_sync_free_run_notes
  after update of notes on public.run_activities
  for each row execute function public.run_activities_sync_free_run_notes();

create or replace function public.free_runs_delete_linked_activity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Only for a signed-in user deleting their own row. Account deletion
  -- (auth.users cascade, no auth.uid()) must not insert tombstones that
  -- reference the user being deleted; the activity cascades anyway.
  if auth.uid() is null or old.user_id is distinct from auth.uid() then
    return null;
  end if;
  delete from public.run_activities where id = old.ref and user_id = old.user_id;
  if found then
    insert into public.run_activity_tombstones (user_id, activity_id)
    values (old.user_id, old.ref)
    on conflict do nothing;
  end if;
  return null;
end;
$$;

drop trigger if exists free_runs_delete_linked_activity on public.free_runs;
create trigger free_runs_delete_linked_activity
  after delete on public.free_runs
  for each row execute function public.free_runs_delete_linked_activity();

-- 6. RPCs ─────────────────────────────────────────────────────────────────────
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
       set title = coalesce(nullif(btrim(p_activity ->> 'title'), ''), 'Run'),
           notes = nullif(p_activity ->> 'notes', ''),
           rpe = (p_activity ->> 'rpe')::smallint,
           client_updated_at = v_updated_at
     where id = v_id and user_id = v_uid and client_updated_at < v_updated_at;
  else
    insert into public.run_activities (
      id, user_id, title, notes, rpe, started_at, timezone, local_date,
      elapsed_s, moving_s, moving_time_estimated, distance_m,
      elevation_gain_m, elevation_loss_m, avg_heart_rate_bpm, max_heart_rate_bpm,
      avg_cadence_spm, calories_kcal, source, source_uid, recording_platform,
      has_route, route_bounds, gps_quality, engine_version, client_updated_at
    ) values (
      v_id,
      v_uid,
      coalesce(nullif(btrim(p_activity ->> 'title'), ''), 'Run'),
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
      v_updated_at
    );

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
  insert into public.free_runs as f (user_id, ref, run_date, distance_m, duration_s, notes)
  values (
    v_uid, v_id, v_row.local_date, v_row.distance_m,
    case when v_row.moving_s > 0 then v_row.moving_s else v_row.elapsed_s end,
    v_row.notes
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

create or replace function public.update_run_activity_details(
  p_id                uuid,
  p_title             text,
  p_notes             text,
  p_rpe               smallint,
  p_client_updated_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid        uuid := auth.uid();
  v_notes      text := nullif(p_notes, '');
  v_updated_at timestamptz := coalesce(p_client_updated_at, now());
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if exists (select 1 from public.run_activity_tombstones t where t.user_id = v_uid and t.activity_id = p_id) then
    return jsonb_build_object('status', 'deleted');
  end if;
  update public.run_activities
     set title = coalesce(nullif(btrim(p_title), ''), 'Run'),
         notes = v_notes,
         rpe = p_rpe,
         client_updated_at = v_updated_at
   where id = p_id and user_id = v_uid and client_updated_at <= v_updated_at;
  if found then
    update public.free_runs
       set notes = v_notes, updated_at = now()
     where ref = p_id and user_id = v_uid and notes is distinct from v_notes;
    return jsonb_build_object('status', 'updated');
  end if;
  if exists (select 1 from public.run_activities a where a.id = p_id and a.user_id = v_uid) then
    return jsonb_build_object('status', 'stale');
  end if;
  return jsonb_build_object('status', 'missing');
end;
$$;

create or replace function public.delete_run_activity(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  delete from public.run_activities where id = p_id and user_id = v_uid;
  delete from public.free_runs where ref = p_id and user_id = v_uid;
  insert into public.run_activity_tombstones (user_id, activity_id)
  values (v_uid, p_id)
  on conflict do nothing;
end;
$$;

revoke all on function public.save_run_activity(jsonb, jsonb, jsonb, boolean) from public;
revoke all on function public.update_run_activity_details(uuid, text, text, smallint, timestamptz) from public;
revoke all on function public.delete_run_activity(uuid) from public;
grant execute on function public.save_run_activity(jsonb, jsonb, jsonb, boolean) to authenticated;
grant execute on function public.update_run_activity_details(uuid, text, text, smallint, timestamptz) to authenticated;
grant execute on function public.delete_run_activity(uuid) to authenticated;
