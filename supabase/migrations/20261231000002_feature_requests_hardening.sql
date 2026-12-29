-- ─────────────────────────────────────────────────────────────────────────────
-- Feature request hardening:
--   * Hide creator UUIDs: authenticated users can only read id/body/created_at
--     directly; a security-definer RPC exposes `mine` without leaking user ids.
--   * Cursor pagination RPC (bounded page size).
--   * Per-user submit rate limit.
--   * An explicit service-role moderation delete RPC (plus direct service_role
--     deletes, which already bypass RLS).
-- ─────────────────────────────────────────────────────────────────────────────

revoke select on public.feature_requests from authenticated;
grant select (id, body, created_at) on public.feature_requests to authenticated;

drop policy if exists "feature_requests_delete_own" on public.feature_requests;
create policy "feature_requests_delete_own" on public.feature_requests
  for delete to authenticated using (created_by = auth.uid());
grant delete on public.feature_requests to authenticated;

create or replace function public.list_feature_requests(
  p_before_created_at timestamptz default null,
  p_before_id         uuid        default null,
  p_limit             integer     default 20
)
returns table (id uuid, body text, created_at timestamptz, mine boolean)
language sql
stable
security definer
set search_path = public
as $$
  select r.id,
         r.body,
         r.created_at,
         r.created_by = auth.uid() as mine
    from public.feature_requests r
   where auth.uid() is not null
     and (
       p_before_created_at is null
       or p_before_id is null
       or r.created_at < p_before_created_at
       or (r.created_at = p_before_created_at and r.id < p_before_id)
     )
   order by r.created_at desc, r.id desc
   limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

revoke all on function public.list_feature_requests(timestamptz, uuid, integer) from public;
grant execute on function public.list_feature_requests(timestamptz, uuid, integer) to authenticated;

create or replace function public.feature_requests_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hour integer;
  v_day  integer;
begin
  select count(*)::integer into v_hour
    from public.feature_requests
   where created_by = new.created_by
     and created_at > now() - interval '1 hour';
  if v_hour >= 5 then
    raise exception 'You can send up to 5 feature requests per hour.' using errcode = '42901';
  end if;
  select count(*)::integer into v_day
    from public.feature_requests
   where created_by = new.created_by
     and created_at > now() - interval '1 day';
  if v_day >= 20 then
    raise exception 'You can send up to 20 feature requests per day.' using errcode = '42901';
  end if;
  return new;
end;
$$;

drop trigger if exists feature_requests_rate_limit on public.feature_requests;
create trigger feature_requests_rate_limit
  before insert on public.feature_requests
  for each row execute function public.feature_requests_rate_limit();

-- Service-role-only moderation path. Call through a server/Edge Function with
-- the service key; authenticated users cannot execute it.
create or replace function public.moderate_delete_feature_request(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.feature_requests where id = p_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.moderate_delete_feature_request(uuid) from public, anon, authenticated;
grant execute on function public.moderate_delete_feature_request(uuid) to service_role;
