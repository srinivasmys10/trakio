import type { ProgressionRule, ProgressionRuleConfig, ProgressionRuleKind, StrengthSession } from '../types'

// ─── Strength progression suggestions (Phase 2F) ─────────────────────────────
// Deterministic, explainable suggestions computed from the user's recent
// working sets. Nothing is ever applied automatically: the editor shows the
// suggestion and the user decides. Rules are optional per exercise; when no
// rule is saved the default 'double' rule is used for a "suggested next
// session" hint.

export const PROGRESSION_RULE_KINDS: readonly ProgressionRuleKind[] = ['linear', 'double', 'volume', 'amrap']

export const PROGRESSION_KIND_LABELS: Record<ProgressionRuleKind, string> = {
  linear: 'Linear',
  double: 'Double progression',
  volume: 'Volume',
  amrap: 'AMRAP',
}

export const PROGRESSION_KIND_DESCRIPTIONS: Record<ProgressionRuleKind, string> = {
  linear: 'Add the increment when every working set hits the target reps.',
  double: 'Add reps within the range, then add weight when the top of the range is reached.',
  volume: 'Build up to the target number of sets, then add weight.',
  amrap: 'Use the final set\'s reps; add weight when it reaches the top target.',
}

export const PROGRESSION_LIMITS = {
  incrementKgMin: 0.25,
  incrementKgMax: 50,
  repsMin: 1,
  repsMax: 100,
  setsMin: 1,
  setsMax: 20,
  deloadPercentMin: 5,
  deloadPercentMax: 50,
} as const

export interface ResolvedRuleConfig {
  incrementKg: number
  minReps: number
  maxReps: number
  targetSets: number
  targetReps: number
  deloadPercent: number
}

const DEFAULTS: Record<ProgressionRuleKind, ResolvedRuleConfig> = {
  linear: { incrementKg: 2.5, minReps: 8, maxReps: 8, targetSets: 3, targetReps: 8, deloadPercent: 10 },
  double: { incrementKg: 2.5, minReps: 8, maxReps: 12, targetSets: 3, targetReps: 8, deloadPercent: 10 },
  volume: { incrementKg: 2.5, minReps: 8, maxReps: 12, targetSets: 4, targetReps: 10, deloadPercent: 10 },
  amrap: { incrementKg: 2.5, minReps: 6, maxReps: 12, targetSets: 3, targetReps: 8, deloadPercent: 10 },
}

export function isProgressionRuleKind(value: unknown): value is ProgressionRuleKind {
  return typeof value === 'string' && (PROGRESSION_RULE_KINDS as readonly string[]).includes(value)
}

function finiteOr(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

export function resolveRuleConfig(kind: ProgressionRuleKind, config: ProgressionRuleConfig | null | undefined): ResolvedRuleConfig {
  const defaults = DEFAULTS[kind]
  const raw = config ?? {}
  const minReps = Math.round(finiteOr(raw.min_reps, defaults.minReps, PROGRESSION_LIMITS.repsMin, PROGRESSION_LIMITS.repsMax))
  const maxReps = Math.max(minReps, Math.round(finiteOr(raw.max_reps, defaults.maxReps, PROGRESSION_LIMITS.repsMin, PROGRESSION_LIMITS.repsMax)))
  const targetReps = Math.round(finiteOr(raw.target_reps, defaults.targetReps, PROGRESSION_LIMITS.repsMin, PROGRESSION_LIMITS.repsMax))
  return {
    incrementKg: finiteOr(raw.increment_kg, defaults.incrementKg, PROGRESSION_LIMITS.incrementKgMin, PROGRESSION_LIMITS.incrementKgMax),
    minReps,
    maxReps,
    targetSets: Math.round(finiteOr(raw.target_sets, defaults.targetSets, PROGRESSION_LIMITS.setsMin, PROGRESSION_LIMITS.setsMax)),
    targetReps,
    deloadPercent: finiteOr(raw.deload_percent, defaults.deloadPercent, PROGRESSION_LIMITS.deloadPercentMin, PROGRESSION_LIMITS.deloadPercentMax),
  }
}

export function configForRule(kind: ProgressionRuleKind, values: Partial<ResolvedRuleConfig> & { rationale?: string }): ProgressionRuleConfig {
  const resolved = { ...DEFAULTS[kind], ...values }
  return {
    ...(values.rationale !== undefined ? { rationale: values.rationale } : {}),
    increment_kg: resolved.incrementKg,
    min_reps: resolved.minReps,
    max_reps: resolved.maxReps,
    target_sets: resolved.targetSets,
    target_reps: resolved.targetReps,
    deload_percent: resolved.deloadPercent,
  }
}

export function validateProgressionRuleConfig(kind: ProgressionRuleKind, config: ProgressionRuleConfig): string | null {
  if (!isProgressionRuleKind(kind)) return 'Choose a valid progression rule.'
  if (config.increment_kg !== undefined) {
    if (typeof config.increment_kg !== 'number' || !Number.isFinite(config.increment_kg)
      || config.increment_kg < PROGRESSION_LIMITS.incrementKgMin || config.increment_kg > PROGRESSION_LIMITS.incrementKgMax) {
      return `Increment must be between ${PROGRESSION_LIMITS.incrementKgMin} and ${PROGRESSION_LIMITS.incrementKgMax} kg.`
    }
  }
  const ints: Array<[keyof ProgressionRuleConfig, number, number]> = [
    ['min_reps', PROGRESSION_LIMITS.repsMin, PROGRESSION_LIMITS.repsMax],
    ['max_reps', PROGRESSION_LIMITS.repsMin, PROGRESSION_LIMITS.repsMax],
    ['target_reps', PROGRESSION_LIMITS.repsMin, PROGRESSION_LIMITS.repsMax],
    ['target_sets', PROGRESSION_LIMITS.setsMin, PROGRESSION_LIMITS.setsMax],
  ]
  for (const [key, min, max] of ints) {
    const value = config[key]
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      return `${String(key).replace('_', ' ')} must be a whole number between ${min} and ${max}.`
    }
  }
  if (config.min_reps !== undefined && config.max_reps !== undefined && config.max_reps < config.min_reps) {
    return 'Maximum reps must be at least the minimum reps.'
  }
  if (config.deload_percent !== undefined) {
    if (typeof config.deload_percent !== 'number' || !Number.isFinite(config.deload_percent)
      || config.deload_percent < PROGRESSION_LIMITS.deloadPercentMin
      || config.deload_percent > PROGRESSION_LIMITS.deloadPercentMax) {
      return `Deload percent must be between ${PROGRESSION_LIMITS.deloadPercentMin} and ${PROGRESSION_LIMITS.deloadPercentMax}.`
    }
  }
  if (config.rationale !== undefined && config.rationale !== null && String(config.rationale).length > 200) {
    return 'Keep the rationale under 200 characters.'
  }
  return null
}

export interface ProgressionSuggestion {
  exerciseId: number
  exerciseName: string
  kind: ProgressionRuleKind
  basedOnSessionId: string | null
  basedOnDate: string | null
  lastWeightKg: number | null
  lastWorkingSets: number
  suggestedWeightKg: number | null
  suggestedSets: number
  suggestedReps: number
  suggestedDeload: boolean
  rationale: string
  nextTarget: string
}

function roundWeight(value: number): number {
  return Math.round(value * 1000) / 1000
}

function workingSetsFor(session: StrengthSession, exerciseId: number) {
  const exercise = session.exercises.find(item => item.exerciseId === exerciseId)
  if (!exercise) return null
  const working = exercise.sets.filter(set => set.setKind === 'working' && set.reps !== null)
  if (working.length === 0) return null
  const weighted = working.filter(set => set.weightKg !== null && set.weightKg > 0)
  const weight = weighted.length > 0
    ? weighted.reduce((max, set) => Math.max(max, set.weightKg as number), 0)
    : null
  return {
    exerciseName: exercise.exerciseName,
    all: working,
    weightedCount: weighted.length,
    weight,
    reps: working.map(set => set.reps as number),
    minReps: Math.min(...working.map(set => set.reps as number)),
    maxReps: Math.max(...working.map(set => set.reps as number)),
    lastReps: working[working.length - 1].reps as number,
  }
}

function chrono(a: StrengthSession, b: StrengthSession): number {
  return a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id)
}

/**
 * Computes the next-session suggestion for one exercise. Only sessions before
 * `excludeSessionId` (e.g. an in-progress edit) are considered; pass a rule
 * or let it fall back to double progression defaults.
 */
export function suggestProgression(
  exerciseId: number,
  exerciseName: string,
  sessions: readonly StrengthSession[],
  rule?: Pick<ProgressionRule, 'kind' | 'config'> | null,
  options: { excludeSessionId?: string } = {},
): ProgressionSuggestion | null {
  const ordered = [...sessions]
    .filter(session => !options.excludeSessionId || session.id !== options.excludeSessionId)
    .sort(chrono)
  const history: Array<{ session: StrengthSession; data: NonNullable<ReturnType<typeof workingSetsFor>> }> = []
  for (const session of ordered) {
    const data = workingSetsFor(session, exerciseId)
    if (data) history.push({ session, data })
  }
  if (history.length === 0) return null

  const kind: ProgressionRuleKind = rule && isProgressionRuleKind(rule.kind) ? rule.kind : 'double'
  const config = resolveRuleConfig(kind, rule?.config)
  const latest = history[history.length - 1]
  const last = latest.data
  const name = exerciseName || latest.data.exerciseName
  const lastWeight = last.weight
  const canProgressWeight = lastWeight !== null

  // Two consecutive misses of the target reps trigger a conservative deload
  // suggestion (never applied automatically).
  const missedTarget = (data: typeof last): boolean => data.reps.filter(reps => reps >= config.targetReps).length === 0
  if (history.length >= 2 && missedTarget(latest.data) && missedTarget(history[history.length - 2].data)) {
    const weight = lastWeight !== null
      ? roundWeight(lastWeight * (1 - config.deloadPercent / 100))
      : null
    return {
      exerciseId,
      exerciseName: name,
      kind,
      basedOnSessionId: latest.session.id,
      basedOnDate: latest.session.localDate,
      lastWeightKg: lastWeight,
      lastWorkingSets: last.all.length,
      suggestedWeightKg: weight,
      suggestedSets: Math.max(1, config.targetSets - 1),
      suggestedReps: config.minReps,
      suggestedDeload: true,
      rationale: `Missed ${config.targetReps}+ reps in the last two sessions — consider a ${config.deloadPercent}% deload (manual).`,
      nextTarget: weight !== null
        ? `${weight} kg × ${config.minReps} for ${Math.max(1, config.targetSets - 1)} sets (deload)`
        : `${config.minReps} reps for ${Math.max(1, config.targetSets - 1)} sets`,
    }
  }

  let suggestedWeight = lastWeight
  let suggestedSets = Math.max(config.targetSets, last.all.length)
  let suggestedReps = config.targetReps
  let rationale = ''

  if (kind === 'linear') {
    const hitAll = last.all.length >= config.targetSets && last.reps.every(reps => reps >= config.targetReps)
    if (hitAll && canProgressWeight && lastWeight !== null) {
      suggestedWeight = roundWeight(lastWeight + config.incrementKg)
      suggestedSets = Math.max(config.targetSets, last.all.length)
      suggestedReps = config.targetReps
      rationale = `Hit ${config.targetReps} reps on all ${last.all.length} working sets — add ${config.incrementKg} kg.`
    } else {
      suggestedWeight = lastWeight
      suggestedSets = config.targetSets
      suggestedReps = config.targetReps
      rationale = canProgressWeight
        ? `Stay at ${lastWeight} kg and aim for ${config.targetReps} reps on ${config.targetSets} sets.`
        : `Aim for ${config.targetReps} reps on ${config.targetSets} sets.`
    }
  } else if (kind === 'double') {
    const allAtTop = last.reps.every(reps => reps >= config.maxReps)
    if (allAtTop && canProgressWeight && lastWeight !== null) {
      suggestedWeight = roundWeight(lastWeight + config.incrementKg)
      suggestedSets = config.targetSets
      suggestedReps = config.minReps
      rationale = `Reached ${config.maxReps} reps on every set — add ${config.incrementKg} kg and restart at ${config.minReps} reps.`
    } else if (last.minReps >= config.minReps) {
      suggestedWeight = lastWeight
      suggestedSets = Math.max(config.targetSets, last.all.length)
      suggestedReps = Math.min(config.maxReps, Math.min(...last.reps) + 1)
      rationale = `Add a rep: aim for ${suggestedReps} reps on each of ${suggestedSets} sets${canProgressWeight ? ` at ${lastWeight} kg` : ''}.`
    } else {
      suggestedWeight = lastWeight
      suggestedSets = Math.max(config.targetSets, last.all.length)
      suggestedReps = config.minReps
      rationale = `Build back to ${config.minReps} reps before adding reps${canProgressWeight ? ` at ${lastWeight} kg` : ''}.`
    }
  } else if (kind === 'volume') {
    if (last.all.length < config.targetSets) {
      suggestedWeight = lastWeight
      suggestedSets = Math.min(config.targetSets, last.all.length + 1)
      suggestedReps = config.targetReps
      rationale = `Add one working set: build towards ${config.targetSets} sets at ${config.targetReps} reps.`
    } else {
      const hitTarget = last.all.length >= config.targetSets && last.reps.every(reps => reps >= config.targetReps)
      if (hitTarget && canProgressWeight && lastWeight !== null) {
        suggestedWeight = roundWeight(lastWeight + config.incrementKg)
        rationale = `Reached ${config.targetSets} × ${config.targetReps} — add ${config.incrementKg} kg.`
      } else {
        suggestedWeight = lastWeight
        suggestedSets = config.targetSets
        suggestedReps = config.targetReps
        rationale = `Stay at ${config.targetSets} sets and reach ${config.targetReps} reps${canProgressWeight ? ` at ${lastWeight} kg` : ''}.`
      }
    }
  } else {
    // amrap — use the final working set as the performance signal.
    const target = Math.max(config.targetReps, config.maxReps)
    if (last.lastReps >= target && canProgressWeight && lastWeight !== null) {
      suggestedWeight = roundWeight(lastWeight + config.incrementKg)
      suggestedSets = config.targetSets
      suggestedReps = config.targetReps
      rationale = `AMRAP set reached ${last.lastReps} reps (target ${target}) — add ${config.incrementKg} kg.`
    } else {
      suggestedWeight = lastWeight
      suggestedSets = config.targetSets
      suggestedReps = config.targetReps
      rationale = `Stay${canProgressWeight ? ` at ${lastWeight} kg` : ''} and build the AMRAP set towards ${target} reps.`
    }
  }

  return {
    exerciseId,
    exerciseName: name,
    kind,
    basedOnSessionId: latest.session.id,
    basedOnDate: latest.session.localDate,
    lastWeightKg: lastWeight,
    lastWorkingSets: last.all.length,
    suggestedWeightKg: suggestedWeight,
    suggestedSets,
    suggestedReps,
    suggestedDeload: false,
    rationale,
    nextTarget: suggestedWeight !== null
      ? `${suggestedWeight} kg × ${suggestedReps} for ${suggestedSets} sets`
      : `${suggestedReps} reps for ${suggestedSets} sets`,
  }
}

/** Builds the snake_case config object stored on strength_progression_rules. */
export function sanitizeRuleConfig(config: ProgressionRuleConfig): ProgressionRuleConfig {
  const out: ProgressionRuleConfig = {}
  if (typeof config.increment_kg === 'number' && Number.isFinite(config.increment_kg)) out.increment_kg = config.increment_kg
  if (typeof config.min_reps === 'number' && Number.isFinite(config.min_reps)) out.min_reps = Math.round(config.min_reps)
  if (typeof config.max_reps === 'number' && Number.isFinite(config.max_reps)) out.max_reps = Math.round(config.max_reps)
  if (typeof config.target_sets === 'number' && Number.isFinite(config.target_sets)) out.target_sets = Math.round(config.target_sets)
  if (typeof config.target_reps === 'number' && Number.isFinite(config.target_reps)) out.target_reps = Math.round(config.target_reps)
  if (typeof config.deload_percent === 'number' && Number.isFinite(config.deload_percent)) out.deload_percent = config.deload_percent
  if (typeof config.rationale === 'string' && config.rationale.trim()) out.rationale = config.rationale.trim().slice(0, 200)
  return out
}
