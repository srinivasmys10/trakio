import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { appError } from './errors'
import { runDb } from './db'
import { LS_KEYS, readString, writeString } from './localStore'
import { DEFAULT_SPLIT, parseSplit, type WeekSplit } from './weekSplit'
import type { Json } from '../types/supabase'

// ─── Build-my-week split, saved with the account ─────────────────────────────
// Stored on `user_profiles.week_split` and mirrored in localStorage (tagged with
// the user id) so the builder opens with the right split before any request.

/** The user a stored copy belongs to; null for copies saved before account sync. */
function ownerOf(raw: string | null): string | null {
  if (!raw) return null
  try {
    const owner = (JSON.parse(raw) as { owner?: unknown }).owner
    return typeof owner === 'string' ? owner : null
  } catch {
    return null
  }
}

/** This user's (or a pre-sync) copy from this device, or null. */
function usableLocal(raw: string | null, owner: string | null): WeekSplit | null {
  const split = parseSplit(raw)
  if (!split) return null
  const tagged = ownerOf(raw)
  return tagged === null || tagged === owner ? split : null
}

export function writeLocalSplit(split: WeekSplit, owner: string): void {
  writeString(LS_KEYS.weekSplit, JSON.stringify({ v: 1, days: split, owner }))
}

/** The split to show before the account copy is known. */
export function cachedSplit(owner: string | null): WeekSplit {
  return usableLocal(readString(LS_KEYS.weekSplit), owner) ?? DEFAULT_SPLIT
}

export interface Reconciled {
  split: WeekSplit
  /** True when the account has no split yet and this device's copy should be uploaded. */
  upload: boolean
}

/**
 * Decides which split wins after loading the account copy. The account wins
 * when it has one. Otherwise this device's copy is uploaded, but only if it is
 * this user's or was saved before account sync; another user's copy is ignored.
 */
export function reconcileSplit(server: unknown, localRaw: string | null, owner: string): Reconciled {
  const fromServer = server == null ? null : parseSplit(typeof server === 'string' ? server : JSON.stringify(server))
  if (fromServer) return { split: fromServer, upload: false }
  const local = usableLocal(localRaw, owner)
  return local ? { split: local, upload: true } : { split: DEFAULT_SPLIT, upload: false }
}

export async function loadAccountSplit(owner: string): Promise<Reconciled> {
  const userId = await getAuthUserId()
  const row = await runDb<{ week_split: Json | null } | null>(
    async () => {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('week_split')
        .eq('id', userId)
        .maybeSingle()
      return { data: (data as { week_split: Json | null } | null) ?? null, error }
    },
    { fallback: 'Could not load your saved split.' },
  )
  return reconcileSplit(row?.week_split ?? null, readString(LS_KEYS.weekSplit), owner)
}

export async function saveAccountSplit(owner: string, split: WeekSplit): Promise<void> {
  const userId = await getAuthUserId()
  if (userId !== owner) throw appError('not-authenticated', 'Your account changed before the split could be saved.')
  const value = { v: 1, days: split } as unknown as Json
  await runDb<null>(
    async () => {
      const { error } = await supabase.from('user_profiles').update({ week_split: value }).eq('id', owner)
      return { data: null, error }
    },
    { fallback: 'Could not save your split to your account. It is saved on this device.' },
  )
}
