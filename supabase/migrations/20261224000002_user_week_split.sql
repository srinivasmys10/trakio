-- ─────────────────────────────────────────────────────────────────────────────
-- Build-my-week split saved with the account (additive only).
--   user_profiles.week_split: { "v": 1, "days": { "Monday": { enabled, focuses, count }, … } }
-- Written through the existing owner-only update policy. The client validates
-- the shape; the check keeps it a small versioned JSON object. Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.user_profiles
  add column if not exists week_split jsonb;

alter table public.user_profiles drop constraint if exists user_profiles_week_split_check;
alter table public.user_profiles
  add constraint user_profiles_week_split_check
  check (
    week_split is null
    or (
      jsonb_typeof(week_split) = 'object'
      and week_split ->> 'v' = '1'
      and jsonb_typeof(week_split -> 'days') = 'object'
      and octet_length(week_split::text) <= 4096
    )
  );
