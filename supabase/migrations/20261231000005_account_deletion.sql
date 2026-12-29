-- ─────────────────────────────────────────────────────────────────────────────
-- In-app account deletion (App Store / Play requirement).
-- A signed-in user can delete their own auth account; every user-owned row is
-- removed by the existing ON DELETE CASCADE / SET NULL foreign keys. The
-- function is security definer so it can remove the auth.users row, but it
-- always deletes only auth.uid() and refuses anonymous callers.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  delete from auth.users where id = v_uid;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
