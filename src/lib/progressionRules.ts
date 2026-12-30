import { supabase } from './supabase'
import { getAuthUserId } from './auth'
import { appError, isConnectivityError } from './errors'
import { runDb } from './db'
import { isBrowserOffline, getCachedValue, readThroughCache, setCachedValue } from './offline/readCache'
import {
  isProgressionRuleKind, sanitizeRuleConfig, validateProgressionRuleConfig,
} from './progression'
import type { ProgressionRule, ProgressionRuleConfig, ProgressionRuleKind } from '../types'
import type { StrengthProgressionRuleRow } from '../types/rows'

// ─── Progression rule persistence (Phase 2F) ─────────────────────────────────
// One optional rule per user/exercise (direct owner-only RLS CRUD). Reads are
// cached for offline visibility; rule edits themselves require a connection.

const CACHE_KEY = 'strength:progression-rules'
const COLUMNS = 'id, user_id, exercise_id, kind, config, created_at, updated_at'

function parseConfig(value: unknown): ProgressionRuleConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const raw = value as Record<string, unknown>
  const out: ProgressionRuleConfig = {}
  const numberKeys: Array<keyof Pick<ProgressionRuleConfig, 'increment_kg' | 'min_reps' | 'max_reps' | 'target_sets' | 'target_reps' | 'deload_percent'>> = [
    'increment_kg', 'min_reps', 'max_reps', 'target_sets', 'target_reps', 'deload_percent',
  ]
  for (const key of numberKeys) {
    if (typeof raw[key] === 'number' && Number.isFinite(raw[key] as number)) out[key] = raw[key] as number
  }
  if (typeof raw.rationale === 'string') out.rationale = raw.rationale
  return out
}

export function rowToProgressionRule(row: StrengthProgressionRuleRow): ProgressionRule {
  return {
    id: row.id,
    exerciseId: Number(row.exercise_id),
    kind: isProgressionRuleKind(row.kind) ? row.kind : 'double',
    config: parseConfig(row.config),
    updatedAt: row.updated_at,
  }
}

export async function loadProgressionRules(): Promise<ProgressionRule[]> {
  const userId = await getAuthUserId()
  return readThroughCache<ProgressionRule[]>(userId, CACHE_KEY, async () => {
    const rows = await runDb<StrengthProgressionRuleRow[]>(
      async () => {
        const { data, error } = await supabase
          .from('strength_progression_rules')
          .select(COLUMNS)
          .order('exercise_id', { ascending: true })
        return { data: (data as StrengthProgressionRuleRow[] | null) ?? [], error }
      },
      { fallback: 'Could not load your progression rules. Please try again.' },
    )
    return (rows ?? []).map(rowToProgressionRule)
  })
}

export async function getCachedProgressionRules(userId: string): Promise<ProgressionRule[] | null> {
  return getCachedValue<ProgressionRule[]>(userId, CACHE_KEY)
}

export interface SaveProgressionRuleInput {
  exerciseId: number
  kind: ProgressionRuleKind
  config: ProgressionRuleConfig
}

export async function saveProgressionRule(input: SaveProgressionRuleInput): Promise<ProgressionRule> {
  const userId = await getAuthUserId()
  if (!isProgressionRuleKind(input.kind)) throw appError('validation', 'Choose a valid progression rule.')
  if (!Number.isInteger(input.exerciseId) || input.exerciseId <= 0) throw appError('validation', 'Choose a valid exercise.')
  const config = sanitizeRuleConfig(input.config)
  const validation = validateProgressionRuleConfig(input.kind, config)
  if (validation) throw appError('validation', validation)
  if (isBrowserOffline()) throw appError('network', 'Connect to the internet to change progression rules.')

  try {
    const row = await runDb<StrengthProgressionRuleRow>(
      async () => {
        const { data, error } = await supabase
          .from('strength_progression_rules')
          .upsert({
            user_id: userId,
            exercise_id: input.exerciseId,
            kind: input.kind,
            config,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'user_id,exercise_id' })
          .select(COLUMNS)
          .single()
        return { data: data as StrengthProgressionRuleRow | null, error }
      },
      { fallback: 'Could not save that progression rule. Please try again.', idempotent: true },
    )
    if (!row) throw appError('data', 'Could not save that progression rule. Please try again.')
    const saved = rowToProgressionRule(row)
    const current = (await getCachedValue<ProgressionRule[]>(userId, CACHE_KEY)) ?? []
    await setCachedValue(userId, CACHE_KEY, [
      ...current.filter(rule => rule.exerciseId !== saved.exerciseId),
      saved,
    ].sort((a, b) => a.exerciseId - b.exerciseId))
    return saved
  } catch (error) {
    if (isConnectivityError(error)) throw appError('network', 'Connect to the internet to change progression rules.')
    throw error
  }
}

export async function deleteProgressionRule(exerciseId: number): Promise<void> {
  const userId = await getAuthUserId()
  if (isBrowserOffline()) throw appError('network', 'Connect to the internet to change progression rules.')
  try {
    await runDb<null>(
      async () => {
        const { error } = await supabase
          .from('strength_progression_rules')
          .delete()
          .eq('user_id', userId)
          .eq('exercise_id', exerciseId)
        return { data: null, error }
      },
      { fallback: 'Could not remove that progression rule. Please try again.' },
    )
  } catch (error) {
    if (isConnectivityError(error)) throw appError('network', 'Connect to the internet to change progression rules.')
    throw error
  }
  const current = await getCachedValue<ProgressionRule[]>(userId, CACHE_KEY)
  if (current) await setCachedValue(userId, CACHE_KEY, current.filter(rule => rule.exerciseId !== exerciseId))
}
