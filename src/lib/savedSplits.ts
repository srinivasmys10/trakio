import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { appError } from './errors'
import { parseSplit, type WeekSplit } from './weekSplit'
import { WEEKDAYS } from '../types'
import type { Json } from '../types/supabase'
import type { SavedWeekSplitRow } from '../types/rows'

// ─── Named Build-my-week splits ──────────────────────────────────────────────
// Templates in `saved_week_splits` (owner-only, max 12, names unique per user).
// The split in use is still `user_profiles.week_split`; loading a saved split
// copies it there.

export const MAX_SAVED_SPLITS = 12
export const MAX_SPLIT_NAME = 40

export interface SavedSplit {
  id: string
  name: string
  split: WeekSplit
}

// ─── Pure helpers ─────────────────────────────────────────────────────────────

/** True when two splits are identical day by day (on/off, focuses in order, count). */
export function sameSplit(a: WeekSplit, b: WeekSplit): boolean {
  return WEEKDAYS.every(day => {
    const x = a[day]
    const y = b[day]
    return x.enabled === y.enabled && x.count === y.count &&
      x.focuses.length === y.focuses.length && x.focuses.every((f, i) => f === y.focuses[i])
  })
}

/** The saved split identical to `split`, or null. */
export function matchingSaved(saved: readonly SavedSplit[], split: WeekSplit): SavedSplit | null {
  return saved.find(item => sameSplit(item.split, split)) ?? null
}

/** Checks a name for a new split (or for renaming `selfId`). Returns an error message or null. */
export function validateSplitName(name: string, saved: readonly SavedSplit[], selfId: string | null = null): string | null {
  const clean = name.trim()
  if (!clean) return 'Give the split a name.'
  if (clean.length > MAX_SPLIT_NAME) return `Keep the name to ${MAX_SPLIT_NAME} characters.`
  const key = clean.toLowerCase()
  if (saved.some(item => item.id !== selfId && item.name.trim().toLowerCase() === key)) {
    return 'You already have a split with that name.'
  }
  if (selfId === null && saved.length >= MAX_SAVED_SPLITS) return `You can save up to ${MAX_SAVED_SPLITS} splits.`
  return null
}

/** A name suggestion that is not taken yet: "My split", "My split 2", … */
export function suggestSplitName(saved: readonly SavedSplit[], base = 'My split'): string {
  const taken = new Set(saved.map(item => item.name.trim().toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; n <= MAX_SAVED_SPLITS + 1; n++) {
    const candidate = `${base} ${n}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return base
}

export function sortSaved(saved: readonly SavedSplit[]): SavedSplit[] {
  return [...saved].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/** Rows with a split that no longer parses (e.g. an unknown focus) are skipped. */
export function rowsToSaved(rows: readonly Pick<SavedWeekSplitRow, 'id' | 'name' | 'days'>[]): SavedSplit[] {
  const out: SavedSplit[] = []
  for (const row of rows) {
    const split = parseSplit(JSON.stringify({ v: 1, days: row.days }))
    if (split) out.push({ id: row.id, name: row.name, split })
  }
  return sortSaved(out)
}

// ─── Supabase ─────────────────────────────────────────────────────────────────

const COLUMNS = 'id, name, days'
const toJson = (split: WeekSplit) => split as unknown as Json

/** Turns the two expected database refusals into messages the user can act on. */
function knownRefusal(error: unknown): Error | null {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined
  if (code === '23505') return appError('validation', 'You already have a split with that name.')
  if (code === '23514') return appError('validation', `You can save up to ${MAX_SAVED_SPLITS} splits.`)
  return null
}

export async function loadSavedSplits(): Promise<SavedSplit[]> {
  const userId = await getAuthUserId()
  const rows = await runDb<SavedWeekSplitRow[]>(
    async () => {
      const { data, error } = await supabase
        .from('saved_week_splits')
        .select(COLUMNS)
        .eq('user_id', userId)
        .limit(MAX_SAVED_SPLITS * 2)
      return { data: (data as SavedWeekSplitRow[] | null) ?? [], error }
    },
    { fallback: 'Could not load your saved splits.' },
  )
  return rowsToSaved(rows ?? [])
}

/** Inserts a split. Pass `id` to restore a deleted one (Undo). */
export async function createSavedSplit(name: string, split: WeekSplit, id?: string): Promise<SavedSplit> {
  const userId = await getAuthUserId()
  const row = await runDb<SavedWeekSplitRow>(
    async () => {
      const { data, error } = await supabase
        .from('saved_week_splits')
        .insert({ ...(id ? { id } : {}), user_id: userId, name: name.trim(), days: toJson(split) })
        .select(COLUMNS)
        .single()
      const refusal = knownRefusal(error)
      if (refusal) throw refusal
      return { data: data as SavedWeekSplitRow | null, error }
    },
    { fallback: 'Could not save that split.', idempotent: false },
  )
  const [saved] = rowsToSaved(row ? [row] : [])
  if (!saved) throw appError('data', 'Could not save that split.')
  return saved
}

export async function updateSavedSplit(id: string, patch: { name?: string; split?: WeekSplit }): Promise<void> {
  const userId = await getAuthUserId()
  await runDb<null>(
    async () => {
      const { error } = await supabase
        .from('saved_week_splits')
        .update({
          ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
          ...(patch.split ? { days: toJson(patch.split) } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('user_id', userId)
      const refusal = knownRefusal(error)
      if (refusal) throw refusal
      return { data: null, error }
    },
    { fallback: 'Could not update that split.' },
  )
}

export async function deleteSavedSplit(id: string): Promise<void> {
  const userId = await getAuthUserId()
  await runDb<null>(
    async () => {
      const { error } = await supabase.from('saved_week_splits').delete().eq('id', id).eq('user_id', userId)
      return { data: null, error }
    },
    { fallback: 'Could not delete that split.' },
  )
}
