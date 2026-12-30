import type { ExerciseLibraryItem, NewExerciseLibraryItem, ExerciseType } from '../../types'
import { isExerciseType } from '../../types'
import { sanitizeExerciseMetadata } from '../exerciseMetadata'
import { nextLocalId } from './tempIds'
import { getOfflineStorage, userScopedKey } from './storage'

// ─── Local drafts for new shared-library exercises ────────────────────────────
// The exercise library is shared by every user, so creating a new exercise
// while offline (or when the insert fails on the network) must not silently
// publish later. Drafts live only on this device with negative IDs until the
// user explicitly confirms publishing them online.

export interface LibraryDraft {
  localId: number
  userId: string
  item: NewExerciseLibraryItem
  createdAt: string
  status: 'draft' | 'failed'
  error?: string
}

const listeners = new Set<() => void>()

export function subscribeLibraryDrafts(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifyLibraryDrafts(): void {
  for (const listener of [...listeners]) listener()
}

function draftKey(userId: string, localId: number): string {
  return userScopedKey(userId, `draft:${localId}`)
}

export function sanitizeLibraryFields(item: Partial<NewExerciseLibraryItem>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (item.name !== undefined) out.name = String(item.name).trim().slice(0, 120)
  if (item.description !== undefined) out.description = String(item.description).slice(0, 2000)
  if (item.exercise_type !== undefined) out.exercise_type = item.exercise_type
  if (item.impact_areas !== undefined) {
    out.impact_areas = item.impact_areas.map(a => String(a).trim()).filter(Boolean).slice(0, 20)
  }
  if (item.default_sets !== undefined) out.default_sets = Math.min(20, Math.max(1, Number(item.default_sets) || 3))
  if (item.default_reps !== undefined) out.default_reps = String(item.default_reps).trim().slice(0, 50) || '10'
  if (item.sort_order !== undefined) out.sort_order = item.sort_order
  Object.assign(out, sanitizeExerciseMetadata(item))
  return out
}

function normalizeItem(item: NewExerciseLibraryItem | Partial<NewExerciseLibraryItem>, base?: ExerciseLibraryItem): NewExerciseLibraryItem {
  const fields = sanitizeLibraryFields(item)
  const type = (fields.exercise_type ?? base?.exercise_type ?? 'other') as ExerciseType
  const meta = sanitizeExerciseMetadata({
    slug: item.slug !== undefined ? item.slug : base?.slug ?? null,
    primary_muscles: item.primary_muscles !== undefined ? item.primary_muscles : base?.primary_muscles ?? [],
    secondary_muscles: item.secondary_muscles !== undefined ? item.secondary_muscles : base?.secondary_muscles ?? [],
    equipment: item.equipment !== undefined ? item.equipment : base?.equipment ?? [],
    difficulty: item.difficulty !== undefined ? item.difficulty : base?.difficulty ?? null,
    instructions: item.instructions !== undefined ? item.instructions : base?.instructions ?? [],
    aliases: item.aliases !== undefined ? item.aliases : base?.aliases ?? [],
  })
  return {
    name: String(fields.name ?? base?.name ?? '').slice(0, 120),
    description: String(fields.description ?? base?.description ?? ''),
    exercise_type: isExerciseType(type) ? type : 'other',
    impact_areas: Array.isArray(fields.impact_areas)
      ? (fields.impact_areas as string[])
      : (base?.impact_areas ?? []),
    default_sets: typeof fields.default_sets === 'number' ? fields.default_sets : (base?.default_sets ?? 3),
    default_reps: String(fields.default_reps ?? base?.default_reps ?? '10'),
    sort_order: typeof fields.sort_order === 'number' ? fields.sort_order : (base?.sort_order ?? 0),
    slug: (meta.slug as string | null) ?? null,
    primary_muscles: (meta.primary_muscles as string[]) ?? [],
    secondary_muscles: (meta.secondary_muscles as string[]) ?? [],
    equipment: (meta.equipment as string[]) ?? [],
    difficulty: (meta.difficulty as NewExerciseLibraryItem['difficulty']) ?? null,
    instructions: (meta.instructions as string[]) ?? [],
    aliases: (meta.aliases as string[]) ?? [],
  }
}

function draftToItem(draft: LibraryDraft): ExerciseLibraryItem {
  return {
    id: draft.localId,
    slug: null,
    primary_muscles: [],
    secondary_muscles: [],
    equipment: [],
    difficulty: null,
    instructions: [],
    aliases: [],
    is_starter: false,
    ...draft.item,
    created_by: draft.userId,
    created_at: draft.createdAt,
    is_draft: true,
  }
}

export async function createLibraryDraft(
  userId: string,
  item: NewExerciseLibraryItem,
): Promise<ExerciseLibraryItem> {
  const localId = await nextLocalId(userId)
  const createdAt = new Date().toISOString()
  const draft: LibraryDraft = {
    localId,
    userId,
    item: normalizeItem(item),
    createdAt,
    status: 'draft',
  }
  await getOfflineStorage().put('drafts', draftKey(userId, localId), draft)
  notifyLibraryDrafts()
  return draftToItem(draft)
}

export async function readLibraryDraft(userId: string, localId: number): Promise<LibraryDraft | null> {
  return getOfflineStorage().get<LibraryDraft>('drafts', draftKey(userId, localId))
}

export async function listLibraryDraftRecords(userId: string): Promise<LibraryDraft[]> {
  const entries = await getOfflineStorage().entries<LibraryDraft>('drafts', `${userId}::draft:`)
  return entries
    .map(entry => entry.value)
    .filter(draft => draft.userId === userId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || b.localId - a.localId)
}

export async function listLibraryDrafts(userId: string): Promise<ExerciseLibraryItem[]> {
  return (await listLibraryDraftRecords(userId)).map(draftToItem)
}

export async function updateLibraryDraft(
  userId: string,
  localId: number,
  fields: Partial<NewExerciseLibraryItem>,
): Promise<ExerciseLibraryItem> {
  const existing = await readLibraryDraft(userId, localId)
  if (!existing) throw new Error('That draft could not be found.')
  const next: LibraryDraft = {
    ...existing,
    item: normalizeItem(fields, { ...existing.item, id: existing.localId, created_by: userId, created_at: existing.createdAt }),
    status: 'draft',
    error: undefined,
  }
  await getOfflineStorage().put('drafts', draftKey(userId, localId), next)
  notifyLibraryDrafts()
  return draftToItem(next)
}

export async function markLibraryDraftFailed(
  userId: string,
  localId: number,
  error: string,
): Promise<void> {
  const existing = await readLibraryDraft(userId, localId)
  if (!existing) return
  await getOfflineStorage().put('drafts', draftKey(userId, localId), { ...existing, status: 'failed', error })
  notifyLibraryDrafts()
}

export async function deleteLibraryDraft(userId: string, localId: number): Promise<void> {
  await getOfflineStorage().delete('drafts', draftKey(userId, localId))
  notifyLibraryDrafts()
}

export async function clearLibraryDrafts(userId: string): Promise<void> {
  await getOfflineStorage().deletePrefix('drafts', `${userId}::`)
  notifyLibraryDrafts()
}

export function draftRecordToItem(draft: LibraryDraft): ExerciseLibraryItem {
  return draftToItem(draft)
}
