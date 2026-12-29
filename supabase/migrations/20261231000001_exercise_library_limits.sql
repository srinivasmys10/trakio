-- ─────────────────────────────────────────────────────────────────────────────
-- Exercise library caps and abuse protection.
--   * Database-side length/cardinality limits match the client sanitizer.
--   * A per-user insert rate limit stops one account filling the shared table.
-- ─────────────────────────────────────────────────────────────────────────────

update public.exercise_library
   set name = left(btrim(name), 120)
 where length(name) > 120;
update public.exercise_library
   set description = left(description, 2000)
 where length(description) > 2000;
update public.exercise_library
   set impact_areas = (select coalesce(array_agg(left(a, 80)), '{}')
                         from unnest(impact_areas) with ordinality as t(a, n)
                        where btrim(a) <> '' and n <= 20)
 where cardinality(impact_areas) > 20
    or exists (select 1 from unnest(impact_areas) a where btrim(a) = '' or length(a) > 80)
    or array_position(impact_areas, null) is not null;
update public.exercise_library
   set default_reps = left(btrim(default_reps), 50)
 where length(default_reps) > 50 or btrim(default_reps) = '';
update public.exercise_library
   set default_sets = greatest(1, least(default_sets, 20))
 where default_sets < 1 or default_sets > 20;
update public.exercise_library
   set sort_order = greatest(0, least(sort_order, 1000000))
 where sort_order < 0 or sort_order > 1000000;

alter table public.exercise_library drop constraint if exists exercise_library_name_max_length;
alter table public.exercise_library
  add constraint exercise_library_name_max_length
  check (length(btrim(name)) between 1 and 120);
alter table public.exercise_library drop constraint if exists exercise_library_description_length;
alter table public.exercise_library
  add constraint exercise_library_description_length
  check (length(description) <= 2000);
alter table public.exercise_library drop constraint if exists exercise_library_impact_areas_cardinality;
alter table public.exercise_library
  add constraint exercise_library_impact_areas_cardinality
  check (cardinality(impact_areas) <= 20);
alter table public.exercise_library drop constraint if exists exercise_library_impact_areas_elements;
alter table public.exercise_library
  add constraint exercise_library_impact_areas_elements
  check (
    array_position(impact_areas, null) is null
    and array_position(impact_areas, '') is null
    and length(array_to_string(impact_areas, '')) <= 1600
  );
alter table public.exercise_library drop constraint if exists exercise_library_default_sets_max;
alter table public.exercise_library
  add constraint exercise_library_default_sets_max
  check (default_sets between 1 and 20);
alter table public.exercise_library drop constraint if exists exercise_library_default_reps_length;
alter table public.exercise_library
  add constraint exercise_library_default_reps_length
  check (length(btrim(default_reps)) between 1 and 50);
alter table public.exercise_library drop constraint if exists exercise_library_sort_order_max;
alter table public.exercise_library
  add constraint exercise_library_sort_order_max
  check (sort_order between 0 and 1000000);

create or replace function public.exercise_library_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recent integer;
  v_total integer;
begin
  if new.created_by is null then
    return new;
  end if;
  select count(*)::integer into v_recent
    from public.exercise_library
   where created_by = new.created_by
     and created_at > now() - interval '1 hour';
  if v_recent >= 30 then
    raise exception 'You can add up to 30 exercises per hour.' using errcode = '42901';
  end if;
  select count(*)::integer into v_total
    from public.exercise_library
   where created_by = new.created_by;
  if v_total >= 1000 then
    raise exception 'Exercise library limit reached for this account.' using errcode = '42901';
  end if;
  return new;
end;
$$;

drop trigger if exists exercise_library_rate_limit on public.exercise_library;
create trigger exercise_library_rate_limit
  before insert on public.exercise_library
  for each row execute function public.exercise_library_rate_limit();
