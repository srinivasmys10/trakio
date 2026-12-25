-- ─────────────────────────────────────────────────────────────────────────────
-- Offline idempotency keys for client-created rows.
-- Queued writes and explicitly published library drafts carry a stable
-- client_mutation_id so replay after an ambiguous network failure updates the
-- same row instead of inserting a duplicate. Existing rows keep a null key.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.workout_plans
  add column if not exists client_mutation_id text;

create unique index if not exists workout_plans_user_client_mutation_key
  on public.workout_plans (user_id, client_mutation_id);

alter table public.exercise_library
  add column if not exists client_mutation_id text;

create unique index if not exists exercise_library_creator_client_mutation_key
  on public.exercise_library (created_by, client_mutation_id);
