-- ─────────────────────────────────────────────────────────────────────────────
-- Server-versioned user_mode_state.
--   * `revision` increments on every server write; updated_at is server-set.
--   * Writes go through RPCs that accept an optional expected revision and
--     return a conflict (with the current server copy) instead of blindly
--     overwriting a newer write from another device.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.user_mode_state
  add column if not exists revision bigint not null default 1;

create or replace function public.user_mode_state_set_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.revision := 1;
  else
    new.revision := old.revision + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists user_mode_state_set_version on public.user_mode_state;
create trigger user_mode_state_set_version
  before insert or update on public.user_mode_state
  for each row execute function public.user_mode_state_set_version();

revoke insert, update, delete on public.user_mode_state from authenticated;
grant select on public.user_mode_state to authenticated;

create or replace function public.save_user_mode_state(
  p_mode_id           text,
  p_payload           jsonb,
  p_expected_revision bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.user_mode_state%rowtype;
  v_revision bigint;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Mode data must be an object.' using errcode = '22023';
  end if;
  if octet_length(p_payload::text) > 65536 then
    raise exception 'Mode data is too large.' using errcode = '22023';
  end if;

  select * into v_row
    from public.user_mode_state
   where user_id = v_uid and mode_id = p_mode_id
   for update;

  if found then
    if p_expected_revision is not null and v_row.revision <> p_expected_revision then
      return jsonb_build_object(
        'status', 'conflict',
        'revision', v_row.revision,
        'payload', v_row.payload,
        'updated_at', v_row.updated_at
      );
    end if;
    update public.user_mode_state
       set payload = p_payload
     where user_id = v_uid and mode_id = p_mode_id
     returning revision into v_revision;
    return jsonb_build_object('status', 'saved', 'revision', v_revision, 'updated_at', now());
  end if;

  if p_expected_revision is not null and p_expected_revision > 0 then
    return jsonb_build_object('status', 'conflict', 'revision', null, 'payload', null, 'updated_at', null);
  end if;

  insert into public.user_mode_state (user_id, mode_id, payload)
  values (v_uid, p_mode_id, p_payload)
  returning revision into v_revision;
  return jsonb_build_object('status', 'saved', 'revision', v_revision, 'updated_at', now());
end;
$$;

create or replace function public.delete_user_mode_state(
  p_mode_id           text,
  p_expected_revision bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.user_mode_state%rowtype;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  select * into v_row
    from public.user_mode_state
   where user_id = v_uid and mode_id = p_mode_id
   for update;
  if found then
    if p_expected_revision is not null and v_row.revision <> p_expected_revision then
      return jsonb_build_object(
        'status', 'conflict',
        'revision', v_row.revision,
        'payload', v_row.payload,
        'updated_at', v_row.updated_at
      );
    end if;
    delete from public.user_mode_state where user_id = v_uid and mode_id = p_mode_id;
  end if;
  return jsonb_build_object('status', 'deleted');
end;
$$;

revoke all on function public.save_user_mode_state(text, jsonb, bigint) from public;
revoke all on function public.delete_user_mode_state(text, bigint) from public;
grant execute on function public.save_user_mode_state(text, jsonb, bigint) to authenticated;
grant execute on function public.delete_user_mode_state(text, bigint) to authenticated;
