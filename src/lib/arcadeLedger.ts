import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { runDb } from './db'
import { localISO, weekdayToDate } from './dates'
import { computeAwards, type LedgerRow, type PendingAward, type XpFreeRunInput, type XpRunInput, type XpSlotInput } from './arcade'

// ─── Arcade XP ledger (Supabase) ─────────────────────────────────────────────
// The ledger is rebuilt from real completions before every read: missing
// rewards are inserted with ON CONFLICT DO NOTHING, nothing is ever updated or
// deleted (the table has no update/delete policies). History from before
// Arcade mode existed is therefore backfilled the first time it opens.

interface SlotRow {
  week_start: string
  weekday: string
  exercise_id: number
  completed_at: string | null
}

const MAX_SLOT_ROWS = 20_000
const CHUNK = 200

export async function loadXpSlots(): Promise<XpSlotInput[]> {
  const userId = await getAuthUserId()
  const rows = await runDb<SlotRow[]>(
    async () => {
      const { data, error } = await supabase
        .from('workout_plans')
        .select('week_start, weekday, exercise_id, completed_at')
        .eq('user_id', userId)
        .range(0, MAX_SLOT_ROWS - 1)
      return { data: (data as SlotRow[] | null) ?? [], error }
    },
    { fallback: 'Could not load your training history for Arcade XP.' },
  )
  return (rows ?? []).map(row => ({
    week_start: row.week_start,
    weekday: row.weekday,
    exercise_id: row.exercise_id,
    date: weekdayToDate(row.week_start, row.weekday),
    completedOn: row.completed_at ? localISO(new Date(row.completed_at)) : null,
  }))
}

export async function insertAwards(awards: readonly PendingAward[]): Promise<void> {
  const unique = [...new Map(awards.map(award => [award.refKey, award])).values()]
  if (unique.length === 0) return
  const userId = await getAuthUserId()
  for (let i = 0; i < unique.length; i += CHUNK) {
    const rows = unique.slice(i, i + CHUNK).map(award => ({
      user_id: userId,
      ref_key: award.refKey,
      kind: award.kind,
      xp: award.xp,
      earned_on: award.earnedOn,
    }))
    await runDb<null>(
      async () => {
        const { error } = await supabase
          .from('arcade_xp_events')
          .upsert(rows, { onConflict: 'user_id,ref_key', ignoreDuplicates: true })
        return { data: null, error }
      },
      // Idempotent: re-sending the same rewards is a no-op.
      { fallback: 'Could not save your XP. Your training is still saved.' },
    )
  }
}

export async function loadLedger(): Promise<LedgerRow[]> {
  const userId = await getAuthUserId()
  const rows = await runDb<LedgerRow[]>(
    async () => {
      const { data, error } = await supabase
        .from('arcade_xp_events')
        .select('ref_key, kind, xp, earned_on, created_at')
        .eq('user_id', userId)
        .range(0, 49_999)
      return { data: (data as LedgerRow[] | null) ?? [], error }
    },
    { fallback: 'Could not load your Arcade XP.' },
  )
  return rows ?? []
}

/** Inserts any rewards earned since the last sync, then returns the full ledger. */
export async function syncLedger(
  runs: XpRunInput | null,
  today: string,
  freeRuns: readonly XpFreeRunInput[] = [],
): Promise<LedgerRow[]> {
  const [slots, existing] = await Promise.all([loadXpSlots(), loadLedger()])
  const known = new Set(existing.map(row => row.ref_key))
  const missing = computeAwards(slots, runs, today, freeRuns).filter(award => !known.has(award.refKey))
  if (missing.length === 0) return existing
  await insertAwards(missing)
  return loadLedger()
}
