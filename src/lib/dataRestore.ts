import type {
  BodyMeasurementInput, BodyMetric, GymPlaceInput, StrengthSessionInput, Weekday,
} from '../types'
import type { Json } from '../types/json'
import { isBodyMetric, isValidIsoDate, validateBodyMeasurementInput } from './bodyMetrics'
import { isModeId } from './modeIds'
import { MAX_MODE_STATE_BYTES } from './modeState'
import { parseSplit, type WeekSplit } from './weekSplit'
import { hasUnsafeKeys, checkImportSize, MAX_IMPORT_BYTES } from './importers/normalise'
import { validateStrengthSessionInput } from './strengthModel'
import { GYM_PLACE_LIMITS } from './gymPlaceConstants'
import { sanitizeGymPlaceInput, validateGymPlaceInput } from './gymPlaceModel'
import { loadGymPlaces } from './gymPlaceRead'
import { saveGymPlaceFromReplay } from './gymPlaces'
import { addExercise, loadExerciseLibrary } from './exerciseLibrary'
import { addWorkoutSlot, loadWeekWorkout, setDayCompletion, setWorkoutSlotsCompleted } from './workoutPlan'
import { createSavedSplit, loadSavedSplits } from './savedSplits'
import { saveBodyMeasurement } from './bodyMeasurements'
import { loadStrengthSessions } from './strengthSessions'
import { saveAccountSplit } from './weekSplitSync'
import { loadModeState, saveModeState } from './modeState'
import { savePreferredMode } from './profileMode'
import { getAuthUserId } from './auth'
import { supabase } from './supabase'
import { runDb } from './db'
import { clearUserReadCache } from './offline/readCache'
import { clearOfflineUserData, setActiveOfflineUser } from './offline/sync'
import { restoreStrengthSessionFromBackup } from './offline/strengthReplay'
import { WEEKDAYS } from '../types'

// ─── Trakio JSON restore (Phase 3A) ──────────────────────────────────────────
// Validates an exported v1 backup before any write, previews counts, and
// restores in merge mode (idempotent; never deletes) or explicit replace mode
// (deletes only the user's own restorable rows, only after confirmation).
// Never restores usernames or credentials.

export const RESTORE_SCHEMA_VERSION = 1
export const MAX_RESTORE_BYTES = MAX_IMPORT_BYTES
export const RESTORE_LIMITS = {
  maxWorkoutPlans: 20_000,
  maxDayCompletions: 5_000,
  maxExercises: 5_000,
  maxSavedSplits: 12,
  maxMeasurements: 20_000,
  maxStrengthSessions: 5_000,
  maxGymPlaces: 20,
  maxText: 1_000,
  maxNotes: 1_000,
  maxModeKeys: 17,
} as const

type Obj = Record<string, unknown>

function isObj(value: unknown): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isStr(value: unknown): value is string {
  return typeof value === 'string'
}

function isNullableStr(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function isWeekday(value: unknown): value is Weekday {
  return typeof value === 'string' && (WEEKDAYS as readonly string[]).includes(value)
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && Number.isFinite(Date.parse(value))
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface RestoreExercise {
  oldId: number
  slug: string | null
  name: string
  description: string
  exerciseType: string
  impactAreas: string[]
  primaryMuscles: string[]
  secondaryMuscles: string[]
  equipment: string[]
  difficulty: string | null
  instructions: string[]
  aliases: string[]
  defaultSets: number
  defaultReps: string
  sortOrder: number
  archivedAt: string | null
}

export interface RestoreWorkoutPlan {
  weekStart: string
  weekday: Weekday
  oldExerciseId: number
  customSets: number | null
  customReps: string | null
  notes: string
  sortOrder: number
  completedAt: string | null
}

export interface RestoreDayCompletion {
  weekStart: string
  weekday: Weekday
  completedAt: string | null
}

export interface RestoreSavedSplit {
  id: string | null
  name: string
  split: WeekSplit
}

export interface RestoreProfile {
  preferredMode: string | null
  weekSplit: WeekSplit | null
}

export interface RestorePreview {
  schemaVersion: 1
  exportedAt: string
  appVersion: string
  profile: RestoreProfile | null
  workoutPlans: RestoreWorkoutPlan[]
  dayCompletions: RestoreDayCompletion[]
  exercises: RestoreExercise[]
  savedSplits: RestoreSavedSplit[]
  modeState: Record<string, Json>
  bodyMeasurements: BodyMeasurementInput[]
  strengthSessions: StrengthSessionInput[]
  gymPlaces: GymPlaceInput[]
  counts: {
    workoutPlans: number
    dayCompletions: number
    exercises: number
    savedSplits: number
    modeState: number
    bodyMeasurements: number
    strengthSessions: number
    gymPlaces: number
  }
  warnings: string[]
}

export type RestoreParseResult =
  | { ok: true; preview: RestorePreview; fileName: string }
  | { ok: false; error: string }

function validateStringList(value: unknown, label: string, maxItems: number): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > maxItems) throw new Error(`${label} is invalid.`)
  return value.map((item) => {
    if (!isStr(item) || item.length > 200) throw new Error(`${label} is invalid.`)
    return item
  })
}

function validateExercise(raw: unknown, index: number): RestoreExercise {
  const label = `Exercise ${index + 1}`
  if (!isObj(raw)) throw new Error(`${label} is invalid.`)
  if (!isInt(raw.id) || raw.id < 0) throw new Error(`${label} has an invalid id.`)
  if (!isStr(raw.name) || raw.name.trim().length < 1 || raw.name.length > 120) throw new Error(`${label} has an invalid name.`)
  if (!isStr(raw.exerciseType) || raw.exerciseType.length > 40) throw new Error(`${label} has an invalid type.`)
  if (!isStr(raw.description) || raw.description.length > 2000) throw new Error(`${label} has an invalid description.`)
  if (raw.defaultSets !== undefined && raw.defaultSets !== null && (!isFiniteNum(raw.defaultSets) || raw.defaultSets < 0 || raw.defaultSets > 100)) {
    throw new Error(`${label} has invalid default sets.`)
  }
  if (raw.defaultReps !== undefined && raw.defaultReps !== null && (!isStr(raw.defaultReps) || raw.defaultReps.length > 80)) {
    throw new Error(`${label} has invalid default reps.`)
  }
  if (raw.sortOrder !== undefined && raw.sortOrder !== null && !isFiniteNum(raw.sortOrder)) throw new Error(`${label} has invalid order.`)
  if (!isNullableStr(raw.slug ?? null) || (raw.slug !== null && raw.slug !== undefined && (!isStr(raw.slug) || raw.slug.length > 80))) {
    throw new Error(`${label} has an invalid slug.`)
  }
  if (!isNullableStr(raw.difficulty ?? null)) throw new Error(`${label} has invalid difficulty.`)
  if (!isNullableStr(raw.archivedAt ?? null)) throw new Error(`${label} has invalid archive date.`)
  return {
    oldId: raw.id,
    slug: (raw.slug as string | null | undefined) ?? null,
    name: raw.name.trim(),
    description: raw.description,
    exerciseType: raw.exerciseType,
    impactAreas: validateStringList(raw.impactAreas, `${label} impact areas`, 30),
    primaryMuscles: validateStringList(raw.primaryMuscles, `${label} muscles`, 20),
    secondaryMuscles: validateStringList(raw.secondaryMuscles, `${label} muscles`, 30),
    equipment: validateStringList(raw.equipment, `${label} equipment`, 20),
    difficulty: (raw.difficulty as string | null | undefined) ?? null,
    instructions: validateStringList(raw.instructions, `${label} instructions`, 30),
    aliases: validateStringList(raw.aliases, `${label} aliases`, 30),
    defaultSets: raw.defaultSets === null || raw.defaultSets === undefined ? 3 : Math.round(raw.defaultSets as number),
    defaultReps: raw.defaultReps === null || raw.defaultReps === undefined ? '10' : raw.defaultReps as string,
    sortOrder: raw.sortOrder === null || raw.sortOrder === undefined ? 0 : raw.sortOrder as number,
    archivedAt: (raw.archivedAt as string | null | undefined) ?? null,
  }
}

function validateWorkoutPlan(raw: unknown, index: number): RestoreWorkoutPlan {
  const label = `Workout plan ${index + 1}`
  if (!isObj(raw)) throw new Error(`${label} is invalid.`)
  if (!isValidIsoDate(raw.weekStart)) throw new Error(`${label} has an invalid week.`)
  if (!isWeekday(raw.weekday)) throw new Error(`${label} has an invalid weekday.`)
  if (!isInt(raw.exerciseId) || raw.exerciseId < 1) throw new Error(`${label} has an invalid exercise.`)
  const customSets = raw.customSets === null || raw.customSets === undefined ? null : raw.customSets
  if (customSets !== null && (!isInt(customSets) || customSets < 1 || customSets > 100)) throw new Error(`${label} has invalid sets.`)
  const customReps = raw.customReps === null || raw.customReps === undefined ? null : raw.customReps
  if (customReps !== null && (!isStr(customReps) || customReps.length > 80)) throw new Error(`${label} has invalid reps.`)
  if (!isStr(raw.notes ?? '') || String(raw.notes ?? '').length > RESTORE_LIMITS.maxNotes) throw new Error(`${label} has invalid notes.`)
  if (raw.sortOrder !== undefined && (!isFiniteNum(raw.sortOrder) || raw.sortOrder < 0 || raw.sortOrder > 10_000)) {
    throw new Error(`${label} has invalid order.`)
  }
  const completedAt = raw.completedAt === null || raw.completedAt === undefined ? null : raw.completedAt
  if (completedAt !== null && !isIsoTimestamp(completedAt)) throw new Error(`${label} has an invalid completion time.`)
  return {
    weekStart: raw.weekStart,
    weekday: raw.weekday,
    oldExerciseId: raw.exerciseId,
    customSets,
    customReps,
    notes: String(raw.notes ?? ''),
    sortOrder: raw.sortOrder === undefined ? 0 : Math.round(raw.sortOrder as number),
    completedAt,
  }
}

function validateDayCompletion(raw: unknown, index: number): RestoreDayCompletion {
  const label = `Day completion ${index + 1}`
  if (!isObj(raw)) throw new Error(`${label} is invalid.`)
  if (!isValidIsoDate(raw.weekStart)) throw new Error(`${label} has an invalid week.`)
  if (!isWeekday(raw.weekday)) throw new Error(`${label} has an invalid weekday.`)
  const completedAt = raw.completedAt === null || raw.completedAt === undefined ? null : raw.completedAt
  if (completedAt !== null && !isIsoTimestamp(completedAt)) throw new Error(`${label} has an invalid completion time.`)
  return { weekStart: raw.weekStart, weekday: raw.weekday, completedAt }
}

function validateSavedSplit(raw: unknown, index: number): RestoreSavedSplit {
  const label = `Saved split ${index + 1}`
  if (!isObj(raw)) throw new Error(`${label} is invalid.`)
  if (!isStr(raw.name) || raw.name.trim().length < 1 || raw.name.trim().length > 40) throw new Error(`${label} has an invalid name.`)
  if (!isStr(raw.id) || raw.id.length > 64) throw new Error(`${label} has an invalid id.`)
  const split = parseSplit(JSON.stringify({ v: 1, days: raw.days }))
  if (!split) throw new Error(`${label} has invalid days.`)
  return { id: UUID_PATTERN.test(raw.id) ? raw.id : null, name: raw.name.trim(), split }
}

function validateMeasurement(raw: unknown, index: number): BodyMeasurementInput {
  const label = `Measurement ${index + 1}`
  if (!isObj(raw)) throw new Error(`${label} is invalid.`)
  if (!isStr(raw.id) || !UUID_PATTERN.test(raw.id)) throw new Error(`${label} has an invalid id.`)
  if (!isStr(raw.measuredOn) || !isValidIsoDate(raw.measuredOn)) throw new Error(`${label} has an invalid date.`)
  if (!isBodyMetric(raw.metric)) throw new Error(`${label} has an invalid metric.`)
  const metric = raw.metric as BodyMetric
  if (!isStr(raw.unit)) throw new Error(`${label} has an invalid unit.`)
  if (!isFiniteNum(raw.value)) throw new Error(`${label} has an invalid value.`)
  if (raw.secondaryValue !== null && raw.secondaryValue !== undefined && !isFiniteNum(raw.secondaryValue)) {
    throw new Error(`${label} has an invalid secondary value.`)
  }
  if (raw.side !== null && raw.side !== undefined && raw.side !== 'left' && raw.side !== 'right') {
    throw new Error(`${label} has an invalid side.`)
  }
  if (raw.note !== null && raw.note !== undefined && (!isStr(raw.note) || raw.note.length > 500)) {
    throw new Error(`${label} has invalid notes.`)
  }
  const input: BodyMeasurementInput = {
    id: raw.id,
    measured_on: raw.measuredOn,
    metric,
    value: raw.value,
    secondary_value: (raw.secondaryValue as number | null | undefined) ?? null,
    unit: raw.unit as BodyMeasurementInput['unit'],
    side: (raw.side as BodyMeasurementInput['side'] | undefined) ?? null,
    note: (raw.note as string | null | undefined) ?? null,
  }
  const validation = validateBodyMeasurementInput(input)
  if (validation) throw new Error(`${label}: ${validation}`)
  return input
}

function validateStrengthSession(raw: unknown, index: number): StrengthSessionInput {
  const label = `Strength workout ${index + 1}`
  if (!isObj(raw)) throw new Error(`${label} is invalid.`)
  if (!isStr(raw.id) || !UUID_PATTERN.test(raw.id)) throw new Error(`${label} has an invalid id.`)
  if (!isStr(raw.clientUpdatedAt)) throw new Error(`${label} is missing its update time.`)
  const session: StrengthSessionInput = {
    id: raw.id,
    name: String(raw.name ?? 'Workout'),
    notes: (raw.notes as string | null | undefined) ?? null,
    startedAt: String(raw.startedAt ?? ''),
    endedAt: String(raw.endedAt ?? ''),
    durationSec: typeof raw.durationSec === 'number' ? raw.durationSec : Number.NaN,
    timezone: String(raw.timezone ?? ''),
    localDate: String(raw.localDate ?? ''),
    isDeload: raw.isDeload === true,
    source: (raw.source === 'import' || raw.source === 'template' ? raw.source : 'manual'),
    sourceUid: (raw.sourceUid as string | null | undefined) ?? null,
    clientUpdatedAt: raw.clientUpdatedAt,
    exercises: Array.isArray(raw.exercises)
      ? raw.exercises.map(exercise => ({
          id: isObj(exercise) ? String(exercise.id ?? '') : '',
          exerciseId: isObj(exercise) && typeof exercise.exerciseId === 'number' ? exercise.exerciseId : 0,
          exerciseName: isObj(exercise) ? String(exercise.exerciseName ?? '') : '',
          position: isObj(exercise) && typeof exercise.position === 'number' ? exercise.position : 0,
          notes: isObj(exercise) ? (exercise.notes as string | null | undefined) ?? null : null,
          restSec: isObj(exercise) && typeof exercise.restSec === 'number' ? exercise.restSec : null,
          sets: isObj(exercise) && Array.isArray(exercise.sets)
            ? exercise.sets.map(set => ({
                id: isObj(set) ? String(set.id ?? '') : '',
                position: isObj(set) && typeof set.position === 'number' ? set.position : 0,
                reps: isObj(set) && typeof set.reps === 'number' ? set.reps : null,
                weightKg: isObj(set) && typeof set.weightKg === 'number' ? set.weightKg : null,
                setKind: isObj(set) && (set.setKind === 'warmup' || set.setKind === 'drop' || set.setKind === 'failure' || set.setKind === 'working')
                  ? set.setKind
                  : 'working',
                rpe: isObj(set) && typeof set.rpe === 'number' ? set.rpe : null,
                rir: isObj(set) && typeof set.rir === 'number' ? set.rir : null,
                durationSec: isObj(set) && typeof set.durationSec === 'number' ? set.durationSec : null,
                distanceM: isObj(set) && typeof set.distanceM === 'number' ? set.distanceM : null,
                repsLeft: isObj(set) && typeof set.repsLeft === 'number' ? set.repsLeft : null,
                repsRight: isObj(set) && typeof set.repsRight === 'number' ? set.repsRight : null,
                note: isObj(set) ? (set.note as string | null | undefined) ?? null : null,
              }))
            : [],
        }))
      : [],
  }
  const validation = validateStrengthSessionInput(session)
  if (validation) throw new Error(`${label}: ${validation}`)
  return session
}

function validateGymPlace(raw: unknown, index: number): GymPlaceInput {
  const label = `Gym place ${index + 1}`
  if (!isObj(raw)) throw new Error(`${label} is invalid.`)
  if (!isStr(raw.id) || !UUID_PATTERN.test(raw.id)) throw new Error(`${label} has an invalid id.`)
  if (!isStr(raw.name) || raw.name.length > GYM_PLACE_LIMITS.name) throw new Error(`${label} has an invalid name.`)
  if (!Array.isArray(raw.equipment) || raw.equipment.length > GYM_PLACE_LIMITS.equipment || raw.equipment.some(item => !isStr(item))) {
    throw new Error(`${label} has invalid equipment.`)
  }
  const numberList = (value: unknown, max: number, field: string): number[] => {
    if (!Array.isArray(value) || value.length > max || value.some(item => !isFiniteNum(item))) {
      throw new Error(`${label} has invalid ${field}.`)
    }
    return value as number[]
  }
  const plates = numberList(raw.plates, GYM_PLACE_LIMITS.plates, 'plates')
  const dumbbellsKg = numberList(raw.dumbbellsKg ?? [], GYM_PLACE_LIMITS.dumbbells, 'dumbbells')
  const barKg = raw.barKg === null || raw.barKg === undefined ? null : raw.barKg
  if (barKg !== null && !isFiniteNum(barKg)) throw new Error(`${label} has an invalid bar weight.`)
  const input: GymPlaceInput = {
    id: raw.id,
    name: raw.name.trim(),
    equipment: raw.equipment as string[],
    plates,
    barKg,
    dumbbellsKg,
  }
  const validation = validateGymPlaceInput(input)
  if (validation) throw new Error(`${label}: ${validation}`)
  return sanitizeGymPlaceInput(input)
}

/** Parses and validates an exported JSON backup without writing anything. */
export function parseDataRestore(text: string, fileName = 'backup.json'): RestoreParseResult {
  const sizeError = checkImportSize(text, MAX_RESTORE_BYTES)
  if (sizeError) return { ok: false, error: sizeError }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'That file isn’t valid JSON.' }
  }
  if (hasUnsafeKeys(parsed)) return { ok: false, error: 'That backup contains unsupported keys.' }
  try {
    if (!isObj(parsed)) return { ok: false, error: 'That backup is not a Trakio export.' }
    if (parsed.schemaVersion !== RESTORE_SCHEMA_VERSION) {
      return { ok: false, error: 'That backup version isn’t supported by this version of Trakio.' }
    }
    if (!isStr(parsed.exportedAt) || !isIsoTimestamp(parsed.exportedAt)) {
      return { ok: false, error: 'That backup has an invalid export time.' }
    }
    if (!isStr(parsed.appVersion)) return { ok: false, error: 'That backup has an invalid app version.' }
    const data = parsed.data
    if (!isObj(data)) return { ok: false, error: 'That backup has no data section.' }

    const requiredArrays = ['workoutPlans', 'dayCompletions', 'exerciseLibraryOwned', 'savedWeekSplits'] as const
    for (const key of requiredArrays) {
      if (!Array.isArray(data[key])) return { ok: false, error: 'That backup is missing a data section.' }
    }
    if ((data.workoutPlans as unknown[]).length > RESTORE_LIMITS.maxWorkoutPlans) return { ok: false, error: 'That backup has too many workout plan entries.' }
    if ((data.dayCompletions as unknown[]).length > RESTORE_LIMITS.maxDayCompletions) return { ok: false, error: 'That backup has too many completion entries.' }
    if ((data.exerciseLibraryOwned as unknown[]).length > RESTORE_LIMITS.maxExercises) return { ok: false, error: 'That backup has too many exercises.' }
    if ((data.savedWeekSplits as unknown[]).length > RESTORE_LIMITS.maxSavedSplits) return { ok: false, error: 'That backup has too many saved splits.' }

    const warnings: string[] = []
    let profile: RestoreProfile | null = null
    if (data.profile !== null && data.profile !== undefined) {
      if (!isObj(data.profile)) return { ok: false, error: 'That backup has an invalid profile.' }
      const prof = data.profile
      let preferredMode: string | null = null
      if (prof.preferredMode !== null && prof.preferredMode !== undefined) {
        if (!isStr(prof.preferredMode) || !isModeId(prof.preferredMode)) return { ok: false, error: 'That backup has an invalid default mode.' }
        preferredMode = prof.preferredMode
      }
      let weekSplit: WeekSplit | null = null
      if (prof.weekSplit !== null && prof.weekSplit !== undefined) {
        weekSplit = parseSplit(JSON.stringify(prof.weekSplit))
        if (!weekSplit) return { ok: false, error: 'That backup has an invalid week split.' }
      }
      profile = { preferredMode, weekSplit }
    }

    const exercises: RestoreExercise[] = []
    const oldIds = new Set<number>()
    for (const [index, item] of (data.exerciseLibraryOwned as unknown[]).entries()) {
      const exercise = validateExercise(item, index)
      if (oldIds.has(exercise.oldId)) return { ok: false, error: 'That backup has duplicate exercise ids.' }
      oldIds.add(exercise.oldId)
      exercises.push(exercise)
    }
    const workoutPlans = (data.workoutPlans as unknown[]).map(validateWorkoutPlan)
    const dayCompletions = (data.dayCompletions as unknown[]).map(validateDayCompletion)
    const savedSplits = (data.savedWeekSplits as unknown[]).map(validateSavedSplit)

    const modeState: Record<string, Json> = {}
    if (data.modeState !== undefined && data.modeState !== null) {
      if (!isObj(data.modeState)) return { ok: false, error: 'That backup has invalid saved mode data.' }
      const entries = Object.entries(data.modeState)
      if (entries.length > RESTORE_LIMITS.maxModeKeys) return { ok: false, error: 'That backup has too many mode entries.' }
      for (const [key, value] of entries) {
        if (!isModeId(key)) {
          warnings.push(`Saved data for an unknown mode (“${key.slice(0, 40)}”) was skipped.`)
          continue
        }
        if (!isObj(value)) return { ok: false, error: 'That backup has invalid saved mode data.' }
        if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_MODE_STATE_BYTES) {
          warnings.push(`Saved data for ${key} was skipped because it is too large.`)
          continue
        }
        modeState[key] = value as Json
      }
    }

    const bodyMeasurements: BodyMeasurementInput[] = []
    if (data.bodyMeasurements !== undefined && data.bodyMeasurements !== null) {
      if (!Array.isArray(data.bodyMeasurements) || data.bodyMeasurements.length > RESTORE_LIMITS.maxMeasurements) {
        return { ok: false, error: 'That backup has invalid body measurements.' }
      }
      for (const [index, raw] of data.bodyMeasurements.entries()) bodyMeasurements.push(validateMeasurement(raw, index))
    }

    const strengthSessions: StrengthSessionInput[] = []
    if (data.strengthSessions !== undefined && data.strengthSessions !== null) {
      if (!Array.isArray(data.strengthSessions) || data.strengthSessions.length > RESTORE_LIMITS.maxStrengthSessions) {
        return { ok: false, error: 'That backup has invalid strength workouts.' }
      }
      for (const [index, raw] of data.strengthSessions.entries()) strengthSessions.push(validateStrengthSession(raw, index))
    }

    const gymPlaces: GymPlaceInput[] = []
    if (data.gymPlaces !== undefined && data.gymPlaces !== null) {
      if (!Array.isArray(data.gymPlaces) || data.gymPlaces.length > RESTORE_LIMITS.maxGymPlaces) {
        return { ok: false, error: 'That backup has invalid gym places.' }
      }
      const seenPlaceIds = new Set<string>()
      for (const [index, raw] of data.gymPlaces.entries()) {
        const place = validateGymPlace(raw, index)
        if (seenPlaceIds.has(place.id)) return { ok: false, error: 'That backup has duplicate gym place ids.' }
        seenPlaceIds.add(place.id)
        gymPlaces.push(place)
      }
    }

    const preview: RestorePreview = {
      schemaVersion: 1,
      exportedAt: new Date(parsed.exportedAt).toISOString(),
      appVersion: parsed.appVersion,
      profile,
      workoutPlans,
      dayCompletions,
      exercises,
      savedSplits,
      modeState,
      bodyMeasurements,
      strengthSessions,
      gymPlaces,
      counts: {
        workoutPlans: workoutPlans.length,
        dayCompletions: dayCompletions.length,
        exercises: exercises.length,
        savedSplits: savedSplits.length,
        modeState: Object.keys(modeState).length,
        bodyMeasurements: bodyMeasurements.length,
        strengthSessions: strengthSessions.length,
        gymPlaces: gymPlaces.length,
      },
      warnings,
    }
    return { ok: true, preview, fileName }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'That backup could not be read.' }
  }
}

// ─── Apply ────────────────────────────────────────────────────────────────────

export type RestoreMode = 'merge' | 'replace'

export interface RestoreApplyResult {
  mode: RestoreMode
  imported: { exercises: number; workoutPlans: number; dayCompletions: number; savedSplits: number; modeState: number; bodyMeasurements: number; strengthSessions: number; gymPlaces: number; profile: boolean }
  skipped: { exercises: number; workoutPlans: number; dayCompletions: number; savedSplits: number; modeState: number; bodyMeasurements: number; strengthSessions: number; gymPlaces: number; profile: number }
  failed: number
  errors: string[]
  warnings: string[]
}

export interface RestoreApplyOptions {
  mode: RestoreMode
  /** Must be explicitly true for destructive replace; merge never deletes. */
  confirmReplace?: boolean
}

const emptyResult = (mode: RestoreMode, warnings: string[]): RestoreApplyResult => ({
  mode,
  imported: { exercises: 0, workoutPlans: 0, dayCompletions: 0, savedSplits: 0, modeState: 0, bodyMeasurements: 0, strengthSessions: 0, gymPlaces: 0, profile: false },
  skipped: { exercises: 0, workoutPlans: 0, dayCompletions: 0, savedSplits: 0, modeState: 0, bodyMeasurements: 0, strengthSessions: 0, gymPlaces: 0, profile: 0 },
  failed: 0,
  errors: [],
  warnings: [...warnings],
})

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Restore step failed.'
}

/**
 * Replace-mode cleanup runs as one owner-scoped transactional RPC so every
 * restorable table is cleared (including revoked-DML tables such as
 * user_mode_state) or none is. Strength tombstones are recorded for the cleared
 * sessions and explicitly bypassed by restore_strength_session for restored ids.
 */
async function clearRestorableData(): Promise<void> {
  await runDb<Json>(
    async () => {
      const { data, error } = await supabase.rpc('clear_user_restore_data')
      return { data: (data as Json) ?? null, error }
    },
    { fallback: 'Could not clear existing data for replace restore.' },
  )
}

/** Applies a validated backup. Merge is idempotent and never deletes existing rows. */
export async function applyDataRestore(preview: RestorePreview, options: RestoreApplyOptions): Promise<RestoreApplyResult> {
  if (options.mode === 'replace' && options.confirmReplace !== true) {
    throw new Error('Replacing existing data needs explicit confirmation.')
  }
  const userId = await getAuthUserId()
  const result = emptyResult(options.mode, preview.warnings)
  const fail = (error: unknown) => {
    result.failed += 1
    if (result.errors.length < 20) result.errors.push(errorMessage(error))
  }

  // Restore is a data-epoch transition: stop queued/in-flight sync and wipe
  // user-scoped offline mutations, drafts, temp IDs, caches and mode revisions
  // before any server write so pre-restore edits cannot replay over restored data.
  try {
    await clearOfflineUserData(userId, { throwOnFailure: true })
  } catch {
    throw new Error('Could not clear pending offline changes before restoring. Please try again.')
  }
  try {
    if (options.mode === 'replace') {
      try {
        await clearRestorableData()
      } catch (error) {
        fail(error)
        result.warnings.push('Restore stopped before writing any data because existing data could not be cleared.')
        return result
      }
    }

  // Merge exercises by normalized name/slug; build old → current id mapping.
  const library = await loadExerciseLibrary().catch(() => [])
  const byName = new Map<string, number>()
  const bySlug = new Map<string, number>()
  for (const ex of library) {
    byName.set(ex.name.trim().toLowerCase(), ex.id)
    if (ex.slug) bySlug.set(ex.slug, ex.id)
  }
  const exerciseIdMap = new Map<number, number>()
  for (const exercise of preview.exercises) {
    const nameKey = exercise.name.trim().toLowerCase()
    const existing = (exercise.slug ? bySlug.get(exercise.slug) : undefined) ?? byName.get(nameKey)
    if (existing !== undefined) {
      exerciseIdMap.set(exercise.oldId, existing)
      result.skipped.exercises += 1
      continue
    }
    try {
      const created = await addExercise({
        name: exercise.name,
        description: exercise.description,
        exercise_type: exercise.exerciseType as never,
        impact_areas: exercise.impactAreas,
        default_sets: exercise.defaultSets,
        default_reps: exercise.defaultReps,
        sort_order: exercise.sortOrder,
        slug: exercise.slug,
        primary_muscles: exercise.primaryMuscles,
        secondary_muscles: exercise.secondaryMuscles,
        equipment: exercise.equipment,
        difficulty: exercise.difficulty as never,
        instructions: exercise.instructions,
        aliases: exercise.aliases,
      })
      exerciseIdMap.set(exercise.oldId, created.id)
      byName.set(nameKey, created.id)
      result.imported.exercises += 1
    } catch (error) {
      fail(error)
    }
  }

  // Profile preferences (never the username).
  if (preview.profile) {
    try {
      if (preview.profile.preferredMode !== null) {
        await savePreferredMode(preview.profile.preferredMode as never)
        result.imported.profile = true
      }
      if (preview.profile.weekSplit) {
        await saveAccountSplit(userId, preview.profile.weekSplit)
        result.imported.profile = true
      }
      if (preview.profile.preferredMode === null && preview.profile.weekSplit === null) result.skipped.profile += 1
    } catch (error) {
      fail(error)
    }
  }

  // Workout slots: merge skips a matching row (week, day, exercise, notes, sets/reps).
  const existingWeeks = new Map<string, Awaited<ReturnType<typeof loadWeekWorkout>>>()
  for (const plan of preview.workoutPlans) {
    const newExerciseId = exerciseIdMap.get(plan.oldExerciseId)
    if (newExerciseId === undefined) {
      result.skipped.workoutPlans += 1
      fail(new Error(`Could not restore a planned entry because exercise ${plan.oldExerciseId} was not restored.`))
      continue
    }
    try {
      let existing = existingWeeks.get(plan.weekStart)
      if (!existing) {
        existing = await loadWeekWorkout(plan.weekStart).catch(() => [])
        existingWeeks.set(plan.weekStart, existing)
      }
      const duplicate = existing.some(slot =>
        slot.weekday === plan.weekday
        && slot.exercise_id === newExerciseId
        && slot.custom_sets === plan.customSets
        && slot.custom_reps === plan.customReps
        && slot.notes === plan.notes
        && slot.sort_order === plan.sortOrder)
      if (duplicate) {
        result.skipped.workoutPlans += 1
        continue
      }
      const created = await addWorkoutSlot({
        week_start: plan.weekStart,
        weekday: plan.weekday,
        exercise_id: newExerciseId,
        custom_sets: plan.customSets,
        custom_reps: plan.customReps,
        notes: plan.notes,
      }, plan.sortOrder)
      if (plan.completedAt) await setWorkoutSlotsCompleted([created.id], true, plan.completedAt)
      existing.push({ ...created, completed: plan.completedAt !== null })
      result.imported.workoutPlans += 1
    } catch (error) {
      fail(error)
    }
  }

  // Day completions (only completed days are stored; absent rows mean not complete).
  for (const completion of preview.dayCompletions) {
    if (!completion.completedAt) {
      result.skipped.dayCompletions += 1
      continue
    }
    try {
      await setDayCompletion(completion.weekStart, completion.weekday, true)
      result.imported.dayCompletions += 1
    } catch (error) {
      fail(error)
    }
  }

  // Saved splits: skip existing names; create missing with their original id when valid.
  const savedByName = new Map<string, string>()
  try {
    const current = await loadSavedSplits()
    for (const split of current) savedByName.set(split.name.trim().toLowerCase(), split.id)
  } catch { /* create will surface real failures */ }
  for (const split of preview.savedSplits) {
    const nameKey = split.name.trim().toLowerCase()
    if (savedByName.has(nameKey)) {
      result.skipped.savedSplits += 1
      continue
    }
    try {
      const created = await createSavedSplit(split.name, split.split, split.id ?? undefined)
      savedByName.set(nameKey, created.id)
      result.imported.savedSplits += 1
    } catch (error) {
      fail(error)
    }
  }

  // Saved mode state: replace mode cleared server+cache revision above; merge
  // mode reads the current revision first so versioned writes do not conflict.
  for (const [modeId, payload] of Object.entries(preview.modeState)) {
    try {
      const current = await loadModeState(userId, modeId as never)
      if (options.mode !== 'replace' && JSON.stringify(current) === JSON.stringify(payload)) {
        result.skipped.modeState += 1
        continue
      }
      await saveModeState(userId, modeId as never, payload)
      result.imported.modeState += 1
    } catch (error) {
      fail(error)
    }
  }

  // Body measurements: UUID upsert is idempotent.
  for (const measurement of preview.bodyMeasurements) {
    try {
      await saveBodyMeasurement(measurement)
      result.imported.bodyMeasurements += 1
    } catch (error) {
      fail(error)
    }
  }

  // Strength sessions: UUID upsert, respecting source_uid uniqueness. Count a
  // session as imported only when the server RPC confirms it persisted.
  const existingSessions = await loadStrengthSessions().catch(() => [])
  const existingIds = new Set(existingSessions.map(session => session.id))
  const sourceUids = new Set(
    existingSessions.filter(session => session.sourceUid).map(session => `${session.source}:${session.sourceUid}`),
  )
  for (const session of preview.strengthSessions) {
    if (existingIds.has(session.id)) {
      result.skipped.strengthSessions += 1
      continue
    }
    if (session.sourceUid && sourceUids.has(`${session.source}:${session.sourceUid}`)) {
      result.skipped.strengthSessions += 1
      result.warnings.push(`A workout with the same source id (“${session.name}”) already exists and was skipped.`)
      continue
    }
    // Remap exercise references through the old → current exercise mapping;
    // never fall back to a donor id (F-04 applies to strength sessions too).
    const mappedExercises = []
    let missingExercise: number | null = null
    for (const exercise of session.exercises) {
      const mappedId = exerciseIdMap.get(exercise.exerciseId)
      if (mappedId === undefined) {
        missingExercise = exercise.exerciseId
        break
      }
      mappedExercises.push({ ...exercise, exerciseId: mappedId })
    }
    if (missingExercise !== null) {
      result.skipped.strengthSessions += 1
      fail(new Error(`Could not restore workout “${session.name}” because exercise ${missingExercise} was not restored.`))
      continue
    }
    try {
      const outcome = await restoreStrengthSessionFromBackup(userId, { ...session, exercises: mappedExercises }, {
        replace: options.mode === 'replace',
      })
      if (!outcome.persisted) {
        result.skipped.strengthSessions += 1
        if (outcome.status === 'deleted') {
          result.warnings.push(`Workout “${session.name}” was deleted on this account and was skipped.`)
        } else if (outcome.status === 'duplicate') {
          result.warnings.push(`A workout with the same source id (“${session.name}”) already exists and was skipped.`)
        } else {
          fail(new Error(`Workout “${session.name}” could not be restored (${outcome.status}).`))
        }
        continue
      }
      existingIds.add(session.id)
      if (session.sourceUid) sourceUids.add(`${session.source}:${session.sourceUid}`)
      result.imported.strengthSessions += 1
    } catch (error) {
      fail(error)
    }
  }

  // Gym places: UUID upsert is idempotent; skip ids already present in merge mode.
  const existingPlaces = await loadGymPlaces().catch(() => [])
  const existingPlaceIds = new Set(existingPlaces.map(place => place.id))
  for (const place of preview.gymPlaces) {
    if (existingPlaceIds.has(place.id)) {
      result.skipped.gymPlaces += 1
      continue
    }
    try {
      await saveGymPlaceFromReplay(userId, place)
      existingPlaceIds.add(place.id)
      result.imported.gymPlaces += 1
    } catch (error) {
      fail(error)
    }
  }

  // Stale caches are safer to drop after a bulk restore than to reconcile individually.
  await clearUserReadCache(userId).catch(() => undefined)
  return result
  } finally {
    // Resume normal sync for this user with the (cleared) post-restore queue.
    setActiveOfflineUser(userId)
  }
}
