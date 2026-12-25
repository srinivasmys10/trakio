-- ─────────────────────────────────────────────────────────────────────────────
-- Exercise audio cues were removed from the client. Drop the unused
-- `exercise_library.audio_url` column, the `exercise-audio` storage bucket and
-- its storage policies. Safe to re-run and safe on a fresh database.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy if exists "exercise_audio_public_read" on storage.objects;
drop policy if exists "exercise_audio_insert_own_folder" on storage.objects;
drop policy if exists "exercise_audio_update_own_folder" on storage.objects;
drop policy if exists "exercise_audio_delete_own_folder" on storage.objects;

delete from storage.objects where bucket_id = 'exercise-audio';
delete from storage.buckets where id = 'exercise-audio';

alter table public.exercise_library drop column if exists audio_url;
