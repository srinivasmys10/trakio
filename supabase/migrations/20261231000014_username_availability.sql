-- ─────────────────────────────────────────────────────────────────────────────
-- Preflight username availability check for signup UX.
-- The unique index on lower(username) remains the final race guard; this
-- function only avoids the opaque Auth trigger failure for the common duplicate
-- case. It is intentionally boolean-only and returns nothing about the owner.
-- Abuse/enumeration control: apply Supabase API rate limiting to /rest/v1/rpc
-- calls for this endpoint (documented in docs/runbook.md).
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.is_username_available(p_username text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_username text := lower(btrim(coalesce(p_username, '')));
begin
  if v_username = '' or length(v_username) > 64 then
    return false;
  end if;
  return not exists (
    select 1 from public.user_profiles p
     where p.username is not null
       and lower(p.username) = v_username
  );
end;
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;
