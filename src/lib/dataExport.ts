import type { Json } from '../types/json'
import type { GymPlaceInput, StrengthSession, StrengthSessionSource, StrengthSet, StrengthSetKind } from '../types'

// ─── Data export v1 (pure serializer + format) ────────────────────────────────
// Generates a versioned, human-readable JSON backup on the device. No tokens,
// account ids or auth secrets are included: every field is explicitly picked.
// The file is only handed to the user's chosen share/download destination.

export const DATA_EXPORT_SCHEMA_VERSION = 1
export const DATA_EXPORT_MIME = 'application/json'
/** Documented soft cap: above this, optional sections are omitted, then the export fails safely. */
export const MAX_DATA_EXPORT_BYTES = 8 * 1024 * 1024

export interface ExportProfile {
  username: string | null
  preferredMode: string | null
  weekSplit: Json | null
}

export interface ExportWorkoutPlan {
  id: number
  weekStart: string
  weekday: string
  exerciseId: number
  customSets: number | null
  customReps: string | null
  notes: string
  sortOrder: number
  completedAt: string | null
  createdAt: string
}

export interface ExportDayCompletion {
  id: number
  weekStart: string
  weekday: string
  completedAt: string | null
}

export interface ExportExercise {
  id: number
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
  isStarter: boolean
  archivedAt: string | null
  createdAt: string
}

export interface ExportSavedSplit {
  id: string
  name: string
  days: Json
  createdAt: string
  updatedAt: string
}

export interface ExportBodyMeasurement {
  id: string
  measuredOn: string
  metric: string
  value: number
  secondaryValue: number | null
  unit: string
  side: string | null
  note: string | null
  createdAt: string
}

export interface ExportGymPlace extends GymPlaceInput {
  createdAt?: string
  updatedAt?: string
}

export interface DataExportSnapshot {
  profile: ExportProfile | null
  workoutPlans: readonly ExportWorkoutPlan[]
  dayCompletions: readonly ExportDayCompletion[]
  exerciseLibraryOwned: readonly ExportExercise[]
  savedWeekSplits: readonly ExportSavedSplit[]
  modeState?: Readonly<Record<string, Json>> | null
  bodyMeasurements?: readonly ExportBodyMeasurement[]
  strengthSessions?: readonly StrengthSession[]
  gymPlaces?: readonly ExportGymPlace[]
}

export interface DataExportDocument {
  schemaVersion: typeof DATA_EXPORT_SCHEMA_VERSION
  exportedAt: string
  appVersion: string
  data: {
    profile: ExportProfile | null
    workoutPlans: ExportWorkoutPlan[]
    dayCompletions: ExportDayCompletion[]
    exerciseLibraryOwned: ExportExercise[]
    savedWeekSplits: ExportSavedSplit[]
    modeState?: Record<string, Json>
    bodyMeasurements?: ExportBodyMeasurement[]
    strengthSessions?: StrengthSession[]
    gymPlaces?: ExportGymPlace[]
  }
}

export interface CreateDataExportOptions {
  appVersion: string
  exportedAt?: string | Date
  maxBytes?: number
  includeModeState?: boolean
}

export type DataExportResult =
  | {
      ok: true
      document: DataExportDocument
      json: string
      fileName: string
      byteLength: number
      warnings: string[]
    }
  | { ok: false; error: string }

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isoString(value: string | Date | undefined): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString()
  }
  return new Date().toISOString()
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function jsonValue(value: unknown): Json {
  if (value === undefined) return null
  try {
    return JSON.parse(JSON.stringify(value)) as Json
  } catch {
    return null
  }
}

/**
 * Explicitly picks the fields allowed in an export. Even if a caller passes a
 * wider row object (with user ids, tokens or timestamps not meant for export),
 * only the allowlisted fields below survive.
 */
export function sanitizeExportSnapshot(snapshot: DataExportSnapshot): {
  profile: ExportProfile | null
  workoutPlans: ExportWorkoutPlan[]
  dayCompletions: ExportDayCompletion[]
  exerciseLibraryOwned: ExportExercise[]
  savedWeekSplits: ExportSavedSplit[]
  modeState: Record<string, Json>
  bodyMeasurements: ExportBodyMeasurement[]
  strengthSessions: StrengthSession[]
  gymPlaces: ExportGymPlace[]
} {
  const profile = snapshot.profile
    ? {
        username: nullableString(snapshot.profile.username),
        preferredMode: nullableString(snapshot.profile.preferredMode),
        weekSplit: snapshot.profile.weekSplit === undefined ? null : jsonValue(snapshot.profile.weekSplit),
      }
    : null

  const workoutPlans = snapshot.workoutPlans.map(plan => ({
    id: finiteNumber(plan.id),
    weekStart: String(plan.weekStart ?? ''),
    weekday: String(plan.weekday ?? ''),
    exerciseId: finiteNumber(plan.exerciseId),
    customSets: nullableNumber(plan.customSets),
    customReps: nullableString(plan.customReps),
    notes: typeof plan.notes === 'string' ? plan.notes : '',
    sortOrder: finiteNumber(plan.sortOrder),
    completedAt: nullableString(plan.completedAt),
    createdAt: String(plan.createdAt ?? ''),
  }))

  const dayCompletions = snapshot.dayCompletions.map(day => ({
    id: finiteNumber(day.id),
    weekStart: String(day.weekStart ?? ''),
    weekday: String(day.weekday ?? ''),
    completedAt: nullableString(day.completedAt),
  }))

  const exerciseLibraryOwned = snapshot.exerciseLibraryOwned.map(ex => ({
    id: finiteNumber(ex.id),
    slug: nullableString(ex.slug),
    name: String(ex.name ?? ''),
    description: typeof ex.description === 'string' ? ex.description : '',
    exerciseType: String(ex.exerciseType ?? 'other'),
    impactAreas: stringList(ex.impactAreas),
    primaryMuscles: stringList(ex.primaryMuscles),
    secondaryMuscles: stringList(ex.secondaryMuscles),
    equipment: stringList(ex.equipment),
    difficulty: nullableString(ex.difficulty),
    instructions: stringList(ex.instructions),
    aliases: stringList(ex.aliases),
    defaultSets: finiteNumber(ex.defaultSets, 3),
    defaultReps: String(ex.defaultReps ?? '10'),
    sortOrder: finiteNumber(ex.sortOrder),
    isStarter: ex.isStarter === true,
    archivedAt: nullableString(ex.archivedAt),
    createdAt: String(ex.createdAt ?? ''),
  }))

  const savedWeekSplits = snapshot.savedWeekSplits.map(split => ({
    id: String(split.id ?? ''),
    name: String(split.name ?? ''),
    days: jsonValue(split.days),
    createdAt: String(split.createdAt ?? ''),
    updatedAt: String(split.updatedAt ?? ''),
  }))

  const modeState: Record<string, Json> = {}
  if (snapshot.modeState && typeof snapshot.modeState === 'object' && !Array.isArray(snapshot.modeState)) {
    for (const [key, value] of Object.entries(snapshot.modeState)) {
      if (UNSAFE_KEYS.has(key) || !key.trim()) continue
      modeState[key] = jsonValue(value)
    }
  }

  const bodyMeasurements = (snapshot.bodyMeasurements ?? []).map(measurement => ({
    id: String(measurement.id ?? ''),
    measuredOn: String(measurement.measuredOn ?? ''),
    metric: String(measurement.metric ?? ''),
    value: finiteNumber(measurement.value),
    secondaryValue: nullableNumber(measurement.secondaryValue),
    unit: String(measurement.unit ?? ''),
    side: nullableString(measurement.side),
    note: nullableString(measurement.note),
    createdAt: String(measurement.createdAt ?? ''),
  }))

  const setKinds: readonly StrengthSetKind[] = ['working', 'warmup', 'drop', 'failure']
  const sessionSources: readonly StrengthSessionSource[] = ['manual', 'import', 'template']
  const strengthSessions = (snapshot.strengthSessions ?? []).map((session): StrengthSession => ({
    id: String(session.id ?? ''),
    name: String(session.name ?? 'Workout'),
    notes: nullableString(session.notes),
    startedAt: String(session.startedAt ?? ''),
    endedAt: String(session.endedAt ?? ''),
    durationSec: finiteNumber(session.durationSec),
    timezone: String(session.timezone ?? 'UTC'),
    localDate: String(session.localDate ?? ''),
    isDeload: session.isDeload === true,
    source: sessionSources.includes(session.source) ? session.source : 'manual',
    sourceUid: nullableString(session.sourceUid),
    clientUpdatedAt: String(session.clientUpdatedAt ?? ''),
    exercises: (Array.isArray(session.exercises) ? session.exercises : []).map(exercise => ({
      id: String(exercise.id ?? ''),
      exerciseId: finiteNumber(exercise.exerciseId),
      exerciseName: String(exercise.exerciseName ?? ''),
      position: finiteNumber(exercise.position),
      notes: nullableString(exercise.notes),
      restSec: nullableNumber(exercise.restSec),
      sets: (Array.isArray(exercise.sets) ? exercise.sets : []).map((set): StrengthSet => ({
        id: String(set.id ?? ''),
        position: finiteNumber(set.position),
        reps: nullableNumber(set.reps),
        weightKg: nullableNumber(set.weightKg),
        setKind: setKinds.includes(set.setKind) ? set.setKind : 'working',
        rpe: nullableNumber(set.rpe),
        rir: nullableNumber(set.rir),
        durationSec: nullableNumber(set.durationSec),
        distanceM: nullableNumber(set.distanceM),
        repsLeft: nullableNumber(set.repsLeft),
        repsRight: nullableNumber(set.repsRight),
        note: nullableString(set.note),
      })),
    })),
  }))

  const gymPlaces = (snapshot.gymPlaces ?? []).map(place => ({
    id: String(place.id ?? ''),
    name: String(place.name ?? ''),
    equipment: stringList(place.equipment),
    plates: Array.isArray(place.plates) ? place.plates.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)) : [],
    barKg: nullableNumber(place.barKg),
    dumbbellsKg: Array.isArray(place.dumbbellsKg) ? place.dumbbellsKg.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)) : [],
    ...(typeof place.createdAt === 'string' ? { createdAt: place.createdAt } : {}),
    ...(typeof place.updatedAt === 'string' ? { updatedAt: place.updatedAt } : {}),
  }))

  return {
    profile,
    workoutPlans,
    dayCompletions,
    exerciseLibraryOwned,
    savedWeekSplits,
    modeState,
    bodyMeasurements,
    strengthSessions,
    gymPlaces,
  }
}

export function exportFileName(exportedAt: string | Date): string {
  const iso = isoString(exportedAt)
  return `trakio-export-${iso.slice(0, 10)}.json`
}

export function serializeDataExport(document: DataExportDocument): string {
  return JSON.stringify(document, null, 2)
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

/** Builds and serializes the export, applying the documented size cap. */
export function createDataExport(
  snapshot: DataExportSnapshot,
  options: CreateDataExportOptions,
): DataExportResult {
  const exportedAt = isoString(options.exportedAt)
  const appVersion = String(options.appVersion ?? '').trim()
  if (!appVersion) return { ok: false, error: 'App version is missing.' }
  const maxBytes = options.maxBytes ?? MAX_DATA_EXPORT_BYTES
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) return { ok: false, error: 'Invalid export size limit.' }

  const clean = sanitizeExportSnapshot(snapshot)
  const warnings: string[] = []
  const includeModeState = options.includeModeState !== false
  const hasModeState = includeModeState && Object.keys(clean.modeState).length > 0

  const buildDocument = (withModeState: boolean, withBody: boolean, withSessions: boolean, withPlaces: boolean): DataExportDocument => {
    const data: DataExportDocument['data'] = {
      profile: clean.profile,
      workoutPlans: clean.workoutPlans,
      dayCompletions: clean.dayCompletions,
      exerciseLibraryOwned: clean.exerciseLibraryOwned,
      savedWeekSplits: clean.savedWeekSplits,
    }
    if (withModeState && hasModeState) data.modeState = clean.modeState
    if (withBody) data.bodyMeasurements = clean.bodyMeasurements
    if (withSessions) data.strengthSessions = clean.strengthSessions
    if (withPlaces) data.gymPlaces = clean.gymPlaces
    return {
      schemaVersion: DATA_EXPORT_SCHEMA_VERSION,
      exportedAt,
      appVersion,
      data,
    }
  }

  let document = buildDocument(true, true, true, true)
  let json = serializeDataExport(document)
  let size = byteLength(json)

  if (size > maxBytes && hasModeState) {
    document = buildDocument(false, true, true, true)
    json = serializeDataExport(document)
    size = byteLength(json)
    warnings.push('Saved mode data was omitted because the export would be too large.')
  }
  if (size > maxBytes && clean.gymPlaces.length > 0) {
    document = buildDocument(false, true, true, false)
    json = serializeDataExport(document)
    size = byteLength(json)
    warnings.push('Gym places were omitted because the export would be too large.')
  }
  if (size > maxBytes && clean.strengthSessions.length > 0) {
    document = buildDocument(false, true, false, false)
    json = serializeDataExport(document)
    size = byteLength(json)
    warnings.push('Strength workout history was omitted because the export would be too large.')
  }
  if (size > maxBytes && clean.bodyMeasurements.length > 0) {
    const sessionsIncluded = clean.strengthSessions.length === 0 || document.data.strengthSessions !== undefined
    document = buildDocument(false, false, sessionsIncluded, false)
    json = serializeDataExport(document)
    size = byteLength(json)
    warnings.push('Body measurements were omitted because the export would be too large.')
  }
  if (size > maxBytes) {
    return {
      ok: false,
      error: `Your data is larger than the ${Math.floor(maxBytes / (1024 * 1024))} MB export limit.`,
    }
  }

  return {
    ok: true,
    document,
    json,
    fileName: exportFileName(exportedAt),
    byteLength: size,
    warnings,
  }
}
