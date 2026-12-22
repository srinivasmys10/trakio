import { supabase, supabaseUrl } from './supabase'
import { getAuthUserId } from './auth'
import { isBucketAudioUrl, rowToExercise } from './mappers'
import { appError } from './errors'
import type { ExerciseLibraryItem, NewExerciseLibraryItem } from '../types'
import type { ExerciseLibraryRow } from '../types/database'

// ─── Cache ────────────────────────────────────────────────────────────────────

let _cache: ExerciseLibraryItem[] | null = null
let _inflight: Promise<ExerciseLibraryItem[]> | null = null

export function clearExerciseCache(): void { _cache = null; _inflight = null }

// ─── Read (paginated) ─────────────────────────────────────────────────────────

export const LIBRARY_PAGE_SIZE = 200

export async function loadExerciseLibrary(limit = LIBRARY_PAGE_SIZE, offset = 0): Promise<ExerciseLibraryItem[]> {
  if (offset === 0 && _cache) return _cache
  if (offset === 0 && _inflight) return _inflight

  const load = async () => {
    const { data, error } = await supabase
      .from('exercise_library')
      .select('*')
      .order('exercise_type')
      .order('sort_order')
      .range(offset, offset + limit - 1)

    if (error) throw error
    const rows: ExerciseLibraryRow[] = data ?? []
    return rows.map(rowToExercise)
  }

  if (offset > 0) return load()

  _inflight = load().then((items) => {
    _cache = items
    _inflight = null
    return items
  }).catch((e) => {
    _inflight = null
    throw e
  })

  return _inflight
}

// ─── Audio upload to Supabase Storage ─────────────────────────────────────────

export const MAX_AUDIO_BYTES = 5 * 1024 * 1024
const ALLOWED_AUDIO_MIME = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav']

function audioExtension(blob: Blob): string {
  if (blob.type.includes('ogg')) return 'ogg'
  if (blob.type.includes('mp4') || blob.type.includes('m4a')) return 'm4a'
  if (blob.type.includes('mpeg')) return 'mp3'
  if (blob.type.includes('wav')) return 'wav'
  return 'webm'
}

/**
 * Uploads a voice note under the user's own folder (`{userId}/{uuid}.{ext}`),
 * with MIME/size limits. No `upsert` so one user can never overwrite another
 * user's recording (storage RLS also enforces the owner folder).
 */
export async function uploadAudio(blob: Blob): Promise<string> {
  if (blob.size === 0) throw new Error('Recording is empty. Please record again.')
  if (blob.size > MAX_AUDIO_BYTES) throw new Error('Recording is too large (max 5 MB).')
  const baseType = blob.type.split(';')[0]?.trim().toLowerCase() ?? ''
  if (baseType && !ALLOWED_AUDIO_MIME.includes(baseType)) {
    throw new Error('Unsupported audio format.')
  }

  const userId = await getAuthUserId()
  const path = `${userId}/${crypto.randomUUID()}.${audioExtension(blob)}`

  const { error } = await supabase.storage
    .from('exercise-audio')
    .upload(path, blob, { contentType: baseType || 'audio/webm', upsert: false })

  if (error) throw new Error('Could not upload the audio recording. Please try again.')

  const { data } = supabase.storage.from('exercise-audio').getPublicUrl(path)
  return data.publicUrl
}

/** Delete an audio object only if the URL points into our bucket and the user's own folder. */
export async function deleteAudio(url: string): Promise<void> {
  if (!isBucketAudioUrl(url, supabaseUrl)) return
  const userId = await getAuthUserId()
  const parts = url.split('/exercise-audio/')
  if (parts.length < 2) return
  const path = decodeURIComponent(parts[1].split('?')[0])
  if (!path.startsWith(`${userId}/`)) return
  const { error } = await supabase.storage.from('exercise-audio').remove([path])
  if (error) throw error
}

// ─── Column allowlist ────────────────────────────────────────────────────────

function toWritableFields(item: Partial<NewExerciseLibraryItem>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (item.name !== undefined) out.name = String(item.name).trim().slice(0, 120)
  if (item.description !== undefined) out.description = String(item.description).slice(0, 2000)
  if (item.exercise_type !== undefined) out.exercise_type = item.exercise_type
  if (item.impact_areas !== undefined) {
    out.impact_areas = item.impact_areas.map(a => String(a).trim()).filter(Boolean).slice(0, 20)
  }
  if (item.default_sets !== undefined) out.default_sets = Math.min(20, Math.max(1, Number(item.default_sets) || 3))
  if (item.default_reps !== undefined) out.default_reps = String(item.default_reps).trim().slice(0, 50) || '10'
  if (item.audio_url !== undefined) out.audio_url = item.audio_url
  if (item.sort_order !== undefined) out.sort_order = item.sort_order
  return out
}

// ─── Create ───────────────────────────────────────────────────────────────────

export async function addExercise(item: NewExerciseLibraryItem): Promise<ExerciseLibraryItem> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('exercise_library')
    .insert({ ...toWritableFields(item), created_by: userId })
    .select('*')
    .single()

  if (error) throw new Error('Could not save the exercise. Please try again.')
  clearExerciseCache()
  return rowToExercise(data as ExerciseLibraryRow)
}

// ─── Update ───────────────────────────────────────────────────────────────────

export async function updateExercise(
  id: number,
  fields: Partial<NewExerciseLibraryItem>
): Promise<ExerciseLibraryItem> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('exercise_library')
    .update(toWritableFields(fields))
    .eq('id', id)
    .eq('created_by', userId)
    .select('*')
    .single()

  if (error) throw new Error('Could not update the exercise. You can only edit exercises you created.')
  clearExerciseCache()
  return rowToExercise(data as ExerciseLibraryRow)
}

// ─── Delete ───────────────────────────────────────────────────────────────────

export async function deleteExercise(id: number, audioUrl?: string | null): Promise<void> {
  const userId = await getAuthUserId()
  const { data, error } = await supabase
    .from('exercise_library')
    .delete()
    .eq('id', id)
    .eq('created_by', userId)
    .select('id')
  if (error) throw new Error('Could not delete the exercise. You can only delete exercises you created.')
  if ((data?.length ?? 0) === 0) throw appError('forbidden', 'You can only delete exercises you created.')

  if (audioUrl) {
    try { await deleteAudio(audioUrl) } catch { /* best-effort cleanup; row is already gone */ }
  }
  clearExerciseCache()
}
