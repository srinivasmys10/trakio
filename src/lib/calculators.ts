// ─── Training calculators (pure, no database access) ─────────────────────────
// Every calculator validates its inputs and returns a discriminated result:
// `{ ok: true, value }` or `{ ok: false, error }`. No function ever returns
// NaN/Infinity for bad input. Formulas are estimates, not medical advice.

export type CalcResult<T> = { ok: true; value: T } | { ok: false; error: string }

const ok = <T>(value: T): CalcResult<T> => ({ ok: true, value })
const fail = <T>(error: string): CalcResult<T> => ({ ok: false, error })

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

// ─── Estimated 1RM (Epley) ────────────────────────────────────────────────────

export const ONE_REP_MAX_MAX_REPS = 12

/**
 * Epley estimate: weight × (1 + reps / 30). One rep returns the weight itself.
 * Defined for 1–12 reps; higher rep counts are less reliable and rejected.
 */
export function estimateOneRepMax(weightKg: number, reps: number): CalcResult<number> {
  if (!isFiniteNumber(weightKg) || weightKg <= 0) return fail('Enter a weight greater than 0.')
  if (weightKg > 1000) return fail('Weight looks too high.')
  if (!Number.isInteger(reps) || reps < 1 || reps > ONE_REP_MAX_MAX_REPS) {
    return fail(`Reps must be a whole number from 1 to ${ONE_REP_MAX_MAX_REPS}.`)
  }
  const value = reps === 1 ? weightKg : weightKg * (1 + reps / 30)
  return ok(roundTo(value, 2))
}

// ─── Barbell plate calculator ─────────────────────────────────────────────────

export interface PlateCount {
  plateKg: number
  count: number
}

export interface PlateLoad {
  targetKg: number
  barKg: number
  perSide: PlateCount[]
  loadedKg: number
  remainderKg: number
}

export const DEFAULT_BAR_KG = 20
export const DEFAULT_BARBELL_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25] as const

/** Greedy per-side loading using available plates (largest first). */
export function calculatePlates(
  targetKg: number,
  barKg: number = DEFAULT_BAR_KG,
  availableKg: readonly number[] = DEFAULT_BARBELL_PLATES_KG,
): CalcResult<PlateLoad> {
  if (!isFiniteNumber(targetKg) || targetKg <= 0) return fail('Enter a target weight greater than 0.')
  if (!isFiniteNumber(barKg) || barKg < 0) return fail('Bar weight cannot be negative.')
  if (targetKg < barKg) return fail('Target weight is lighter than the bar.')

  const plates = [...new Set(availableKg)]
  if (plates.length === 0 || plates.some(p => !isFiniteNumber(p) || p <= 0)) {
    return fail('Available plates must be positive numbers.')
  }
  const sorted = [...plates].sort((a, b) => b - a)
  let remainingSide = roundTo((targetKg - barKg) / 2, 3)
  const perSide: PlateCount[] = []
  for (const plate of sorted) {
    if (remainingSide + 1e-9 < plate) continue
    const count = Math.floor((remainingSide + 1e-9) / plate)
    if (count > 0) {
      perSide.push({ plateKg: plate, count })
      remainingSide = roundTo(remainingSide - count * plate, 3)
    }
  }
  const loadedKg = roundTo(targetKg - remainingSide * 2, 3)
  return ok({
    targetKg: roundTo(targetKg, 3),
    barKg: roundTo(barKg, 3),
    perSide,
    loadedKg,
    remainderKg: roundTo(remainingSide * 2, 3),
  })
}

// ─── Warm-up ramp ─────────────────────────────────────────────────────────────

export interface WarmupStepInput {
  percent: number
  reps: number
}

export interface WarmupStep {
  percent: number
  reps: number
  weightKg: number
}

export const DEFAULT_WARMUP_STEPS: readonly WarmupStepInput[] = [
  { percent: 40, reps: 10 },
  { percent: 60, reps: 8 },
  { percent: 80, reps: 5 },
]

export interface WarmupOptions {
  barKg?: number
  incrementKg?: number
  steps?: readonly WarmupStepInput[]
}

/** Builds a rounded warm-up ramp that never exceeds the bar or working weight. */
export function buildWarmupRamp(
  workingWeightKg: number,
  options: WarmupOptions = {},
): CalcResult<WarmupStep[]> {
  const barKg = options.barKg ?? DEFAULT_BAR_KG
  const incrementKg = options.incrementKg ?? 2.5
  const steps = options.steps ?? DEFAULT_WARMUP_STEPS
  if (!isFiniteNumber(workingWeightKg) || workingWeightKg <= 0) return fail('Enter a working weight greater than 0.')
  if (!isFiniteNumber(barKg) || barKg < 0) return fail('Bar weight cannot be negative.')
  if (workingWeightKg < barKg) return fail('Working weight is lighter than the bar.')
  if (!isFiniteNumber(incrementKg) || incrementKg <= 0) return fail('Increment must be greater than 0.')
  if (steps.length === 0) return fail('Add at least one warm-up step.')
  if (steps.length > 10) return fail('Use at most 10 warm-up steps.')

  const output: WarmupStep[] = []
  for (const step of steps) {
    if (!isFiniteNumber(step.percent) || step.percent <= 0 || step.percent >= 100) {
      return fail('Warm-up percentages must be between 0 and 100.')
    }
    if (!Number.isInteger(step.reps) || step.reps < 1 || step.reps > 50) {
      return fail('Warm-up reps must be a whole number from 1 to 50.')
    }
    const raw = (workingWeightKg * step.percent) / 100
    const rounded = barKg > 0 && incrementKg > 0
      ? barKg + Math.round(Math.max(0, raw - barKg) / incrementKg) * incrementKg
      : Math.round(raw / incrementKg) * incrementKg
    const weightKg = roundTo(Math.min(workingWeightKg, Math.max(barKg, rounded)), 3)
    output.push({ percent: step.percent, reps: step.reps, weightKg })
  }
  return ok(output)
}

// ─── RPE load ─────────────────────────────────────────────────────────────────

export const RPE_MIN = 5
export const RPE_MAX = 10
export const RPE_MIN_REPS = 1
export const RPE_MAX_REPS = 12

function validRpe(rpe: number): boolean {
  if (!isFiniteNumber(rpe) || rpe < RPE_MIN || rpe > RPE_MAX) return false
  return Math.abs(rpe * 2 - Math.round(rpe * 2)) < 1e-9
}

/**
 * Estimates 1RM from a set's weight, reps and RPE. Treats reps in reserve as
 * extra effective reps (reps + (10 − RPE)) inside the Epley estimate.
 */
export function rpeOneRepMax(weightKg: number, reps: number, rpe: number): CalcResult<number> {
  if (!isFiniteNumber(weightKg) || weightKg <= 0) return fail('Enter a weight greater than 0.')
  if (weightKg > 1000) return fail('Weight looks too high.')
  if (!Number.isInteger(reps) || reps < RPE_MIN_REPS || reps > RPE_MAX_REPS) {
    return fail(`Reps must be a whole number from ${RPE_MIN_REPS} to ${RPE_MAX_REPS}.`)
  }
  if (!validRpe(rpe)) return fail(`RPE must be from ${RPE_MIN} to ${RPE_MAX} in 0.5 steps.`)
  const effectiveReps = reps + (RPE_MAX - rpe)
  return ok(roundTo(weightKg * (1 + effectiveReps / 30), 2))
}

/** Target load for a set of `reps` at `rpe`, given an estimated 1RM. */
export function loadForRepsAndRpe(oneRepMaxKg: number, reps: number, rpe: number): CalcResult<number> {
  if (!isFiniteNumber(oneRepMaxKg) || oneRepMaxKg <= 0) return fail('Enter an estimated 1RM greater than 0.')
  if (oneRepMaxKg > 2000) return fail('Estimated 1RM looks too high.')
  if (!Number.isInteger(reps) || reps < RPE_MIN_REPS || reps > RPE_MAX_REPS) {
    return fail(`Reps must be a whole number from ${RPE_MIN_REPS} to ${RPE_MAX_REPS}.`)
  }
  if (!validRpe(rpe)) return fail(`RPE must be from ${RPE_MIN} to ${RPE_MAX} in 0.5 steps.`)
  const effectiveReps = reps + (RPE_MAX - rpe)
  return ok(roundTo(oneRepMaxKg / (1 + effectiveReps / 30), 2))
}

export interface RpeLoadInput {
  weightKg: number
  reps: number
  rpe: number
  targetReps: number
  targetRpe: number
}

export interface RpeLoadResult {
  oneRepMaxKg: number
  targetLoadKg: number
}

/** Combined RPE calculator: estimate 1RM from a known set, then a target load. */
export function calculateRpeLoad(input: RpeLoadInput): CalcResult<RpeLoadResult> {
  const oneRm = rpeOneRepMax(input.weightKg, input.reps, input.rpe)
  if (!oneRm.ok) return oneRm
  const target = loadForRepsAndRpe(oneRm.value, input.targetReps, input.targetRpe)
  if (!target.ok) return target
  return ok({ oneRepMaxKg: oneRm.value, targetLoadKg: target.value })
}

// ─── BMI ──────────────────────────────────────────────────────────────────────

export interface BmiResult {
  bmi: number
  category: 'Underweight' | 'Healthy range' | 'Overweight' | 'Obese'
}

export function bmiCategory(bmi: number): BmiResult['category'] {
  if (bmi < 18.5) return 'Underweight'
  if (bmi < 25) return 'Healthy range'
  if (bmi < 30) return 'Overweight'
  return 'Obese'
}

/** Body-mass index from canonical kg and cm (WHO categories, informational only). */
export function calculateBmi(weightKg: number, heightCm: number): CalcResult<BmiResult> {
  if (!isFiniteNumber(weightKg) || weightKg <= 0 || weightKg > 500) return fail('Enter a weight between 0 and 500 kg.')
  if (!isFiniteNumber(heightCm) || heightCm <= 0 || heightCm > 300) return fail('Enter a height between 0 and 300 cm.')
  const metres = heightCm / 100
  const bmi = roundTo(weightKg / (metres * metres), 1)
  return ok({ bmi, category: bmiCategory(bmi) })
}

// ─── DOTS and Wilks strength scores ──────────────────────────────────────────

export type LiftingSex = 'male' | 'female'

export interface StrengthScoreInput {
  totalKg: number
  bodyWeightKg: number
  sex: LiftingSex
}

export interface StrengthScore {
  score: number
  formula: 'DOTS' | 'Wilks'
}

interface DotsCoefficients {
  a: number
  b: number
  c: number
  d: number
  e: number
}

const DOTS_COEFFICIENTS: Record<LiftingSex, DotsCoefficients> = {
  male: {
    a: -307.75076,
    b: 24.0900756,
    c: -0.1918759221,
    d: 0.0007391293,
    e: -0.000001093,
  },
  female: {
    a: -57.96288,
    b: 13.6175032,
    c: -0.1126655495,
    d: 0.0005158568,
    e: -0.0000010706,
  },
}

interface WilksCoefficients {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

const WILKS_COEFFICIENTS: Record<LiftingSex, WilksCoefficients> = {
  male: {
    a: -216.0475144,
    b: 16.2606339,
    c: -0.002388645,
    d: -0.00113732,
    e: 0.00000701863,
    f: -0.00000001291,
  },
  female: {
    a: 594.31747775582,
    b: -27.23842536447,
    c: 0.82112226871,
    d: -0.00930733913,
    e: 0.00004731582,
    f: -0.00000009054,
  },
}

function validateScoreInput(input: StrengthScoreInput): string | null {
  if (!isFiniteNumber(input.totalKg) || input.totalKg <= 0 || input.totalKg > 3000) {
    return 'Enter a total between 0 and 3000 kg.'
  }
  if (!isFiniteNumber(input.bodyWeightKg) || input.bodyWeightKg < 20 || input.bodyWeightKg > 400) {
    return 'Enter a bodyweight between 20 and 400 kg.'
  }
  if (input.sex !== 'male' && input.sex !== 'female') return 'Choose male or female.'
  return null
}

/** DOTS score (standard published coefficients). */
export function calculateDots(input: StrengthScoreInput): CalcResult<StrengthScore> {
  const problem = validateScoreInput(input)
  if (problem) return fail(problem)
  const c = DOTS_COEFFICIENTS[input.sex]
  const w = input.bodyWeightKg
  const denominator = c.a + c.b * w + c.c * w ** 2 + c.d * w ** 3 + c.e * w ** 4
  if (!Number.isFinite(denominator) || denominator <= 0) return fail('Could not calculate a score for that bodyweight.')
  return ok({ score: roundTo(input.totalKg * 500 / denominator, 2), formula: 'DOTS' })
}

/** Classic Wilks score (1995 coefficients, informational only). */
export function calculateWilks(input: StrengthScoreInput): CalcResult<StrengthScore> {
  const problem = validateScoreInput(input)
  if (problem) return fail(problem)
  const c = WILKS_COEFFICIENTS[input.sex]
  const w = input.bodyWeightKg
  const denominator = c.a + c.b * w + c.c * w ** 2 + c.d * w ** 3 + c.e * w ** 4 + c.f * w ** 5
  if (!Number.isFinite(denominator) || denominator <= 0) return fail('Could not calculate a score for that bodyweight.')
  return ok({ score: roundTo(input.totalKg * 600 / denominator, 2), formula: 'Wilks' })
}

export function formatCalculatorNumber(value: number, maximumFractionDigits = 2): string {
  if (!Number.isFinite(value)) return '—'
  return value.toLocaleString(undefined, { maximumFractionDigits })
}
