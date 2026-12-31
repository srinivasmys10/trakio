-- ─────────────────────────────────────────────────────────────────────────────
-- Atomic restore support.
--   * clear_user_restore_data(): one transactional, owner-scoped cleanup of all
--     replace-mode restorable tables. Strength deletions still record
--     tombstones (preserving delete semantics for other devices) while
--     restore_strength_session() explicitly clears the tombstone for restored
--     original ids after ownership validation.
--   * restore_strength_session(): restore-scoped save that removes any
--     tombstone for that owner/session id and then runs the validated save RPC.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.clear_user_restore_data()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_sessions integer := 0;
  v_measurements integer := 0;
  v_splits integer := 0;
  v_gym_places integer := 0;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;

  -- Preserve deletion intent on other devices, then delete the owned rows.
  select count(*) into v_sessions
    from public.strength_sessions where user_id = v_uid;
  insert into public.strength_session_tombstones (user_id, session_id)
  select v_uid, s.id
    from public.strength_sessions s
   where s.user_id = v_uid
  on conflict do nothing;
  delete from public.strength_sessions where user_id = v_uid;

  delete from public.body_measurements where user_id = v_uid;
  get diagnostics v_measurements = row_count;

  delete from public.saved_week_splits where user_id = v_uid;
  get diagnostics v_splits = row_count;

  delete from public.workout_plans where user_id = v_uid;
  delete from public.workout_day_completions where user_id = v_uid;
  delete from public.user_mode_state where user_id = v_uid;

  delete from public.gym_places where user_id = v_uid;
  get diagnostics v_gym_places = row_count;

  return jsonb_build_object(
    'cleared', true,
    'strength_sessions', v_sessions,
    'body_measurements', v_measurements,
    'saved_splits', v_splits,
    'gym_places', v_gym_places
  );
end;
$$;

create or replace function public.restore_strength_session(p_session jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id_text text;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if p_session is null or jsonb_typeof(p_session) <> 'object' then
    raise exception 'Session payload must be an object.' using errcode = '22023';
  end if;
  v_id_text := nullif(btrim(coalesce(p_session ->> 'id', '')), '');
  if v_id_text is null
     or v_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Session id must be a UUID.' using errcode = '22023';
  end if;
  v_id := v_id_text::uuid;

  delete from public.strength_session_tombstones
   where user_id = v_uid and session_id = v_id;

  return public.save_strength_session(p_session);
end;
$$;

revoke all on function public.clear_user_restore_data() from public, anon;
revoke all on function public.restore_strength_session(jsonb) from public, anon;
grant execute on function public.clear_user_restore_data() to authenticated;
grant execute on function public.restore_strength_session(jsonb) to authenticated;
