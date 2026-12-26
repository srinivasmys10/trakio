-- ─────────────────────────────────────────────────────────────────────────────
-- Feature requests submitted from the user menu.
--   * Any signed-in user can read every request and submit their own.
--   * Requests are append-only: no update or delete through the API.
--   * Rows are removed with the submitting account (ON DELETE CASCADE).
-- Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.feature_requests (
  id         uuid primary key default gen_random_uuid(),
  body       text not null,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint feature_requests_body_length
    check (char_length(btrim(body)) between 1 and 2000)
);

create index if not exists feature_requests_created_at_idx
  on public.feature_requests (created_at desc);

alter table public.feature_requests enable row level security;

drop policy if exists "feature_requests_select_authenticated" on public.feature_requests;
create policy "feature_requests_select_authenticated" on public.feature_requests
  for select to authenticated using (true);

drop policy if exists "feature_requests_insert_own" on public.feature_requests;
create policy "feature_requests_insert_own" on public.feature_requests
  for insert to authenticated with check (created_by = auth.uid());

grant select, insert on public.feature_requests to authenticated;
