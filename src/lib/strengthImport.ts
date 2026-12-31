import type { ExerciseLibraryItem, StrengthExercise, StrengthSessionInput, StrengthSet } from '../types'
import { matchScannedExercise, normalizeExerciseName } from './exerciseScan'
import {
  deviceTimezone, newStrengthId, sanitizeSession, validateStrengthSessionInput,
} from './strengthModel'
import type { ImportedSession } from './importers/normalise'
import { loadStrengthSessions, saveStrengthSession } from './strengthSessions'

// ─── Workout import: exercise mapping + session persistence (Phase 3A) ───────
// Pure mapping/building lives here so the page and tests agree. Saves go
// through the existing strength session RPC with source='import' and a
// deterministic sourceUid derived from the file/session key, so re-importing
// the same file skips already-imported workouts.

export interface ImportExerciseSuggestion {
  /** Normalized source name used as the mapping key. */
  key: string
  sourceName: string
  /** The number of sets across the file that use this exercise. */
  setCount: number
  exactMatch: ExerciseLibraryItem | null
  suggestions: ExerciseLibraryItem[]
}

export interface ImportExerciseChoice {
  key: string
  action: 'existing' | 'new'
  exerciseId?: number
  exerciseName?: string
}

export interface ImportedSessionReport {
  sourceKey: string
  name: string
  localDate: string
  exercises: number
  sets: number
  status: 'imported' | 'skipped' | 'failed'
  reason?: string
}

export interface ImportSaveReport {
  imported: number
  skipped: number
  failed: number
  sessions: ImportedSessionReport[]
}

/** Collects every exercise name from normalized sessions once, keeping file order. */
export function collectImportExercises(sessions: readonly ImportedSession[]): Map<string, { sourceName: string; setCount: number }> {
  const out = new Map<string, { sourceName: string; setCount: number }>()
  for (const session of sessions) {
    for (const exercise of session.exercises) {
      const key = normalizeExerciseName(exercise.sourceName)
      if (!key) continue
      const existing = out.get(key)
      if (existing) existing.setCount += exercise.sets.length
      else out.set(key, { sourceName: exercise.sourceName, setCount: exercise.sets.length })
    }
  }
  return out
}

/** Exact matches are pre-selected; unmatched names get fuzzy suggestions for review. */
export function suggestImportExerciseMapping(
  sessions: readonly ImportedSession[],
  library: readonly ExerciseLibraryItem[],
): ImportExerciseSuggestion[] {
  const collected = collectImportExercises(sessions)
  const result: ImportExerciseSuggestion[] = []
  for (const [key, entry] of collected) {
    const match = matchScannedExercise(entry.sourceName, library)
    result.push({
      key,
      sourceName: entry.sourceName,
      setCount: entry.setCount,
      exactMatch: match.match,
      suggestions: match.suggestions,
    })
  }
  return result
}

export function defaultImportChoices(
  sessions: readonly ImportedSession[],
  library: readonly ExerciseLibraryItem[],
): Record<string, ImportExerciseChoice> {
  const choices: Record<string, ImportExerciseChoice> = {}
  for (const suggestion of suggestImportExerciseMapping(sessions, library)) {
    if (suggestion.exactMatch) {
      choices[suggestion.key] = {
        key: suggestion.key,
        action: 'existing',
        exerciseId: suggestion.exactMatch.id,
        exerciseName: suggestion.exactMatch.name,
      }
    } else {
      // Unmatched names default to creating a new exercise; the user can still
      // choose one of the fuzzy suggestions from the mapping dropdown.
      choices[suggestion.key] = {
        key: suggestion.key,
        action: 'new',
        exerciseName: suggestion.sourceName,
      }
    }
  }
  return choices
}

export interface BuildImportedSessionsOptions {
  /** Choices keyed by normalized source name. Existing choices carry a library id; new ones a name. */
  choices: Readonly<Record<string, ImportExerciseChoice>>
  /** Resolved library entries for created exercises, keyed by normalized source name. */
  created?: Readonly<Record<string, { id: number; name: string }>>
  now?: Date
  timezone?: string
  /** Optional deterministic id factory for tests. */
  idFactory?: () => string
}

export interface BuiltImportedSessions {
  sessions: StrengthSessionInput[]
  skipped: { sourceKey: string; name: string; reason: string }[]
}

/** Builds complete, validated StrengthSessionInputs from parsed sessions and user mapping. */
export function buildImportedSessions(
  parsed: readonly ImportedSession[],
  options: BuildImportedSessionsOptions,
): BuiltImportedSessions {
  const nowIso = (options.now ?? new Date()).toISOString()
  const timezone = options.timezone ?? deviceTimezone()
  const nextId = options.idFactory ?? newStrengthId
  const sessions: StrengthSessionInput[] = []
  const skipped: BuiltImportedSessions['skipped'] = []

  for (const source of parsed) {
    const exercises: StrengthExercise[] = []
    let skipReason: string | null = null
    for (const sourceExercise of source.exercises) {
      const key = normalizeExerciseName(sourceExercise.sourceName)
      const choice = options.choices[key]
      const created = options.created?.[key]
      const exerciseId = choice?.action === 'new' ? created?.id : choice?.exerciseId
      const exerciseName = choice?.action === 'new'
        ? (created?.name ?? choice.exerciseName ?? sourceExercise.sourceName)
        : (choice?.exerciseName ?? sourceExercise.sourceName)
      if (typeof exerciseId !== 'number' || !Number.isInteger(exerciseId) || exerciseId < 1) {
        skipReason = `Choose an exercise for “${sourceExercise.sourceName}”.`
        break
      }
      if (!exerciseName.trim()) {
        skipReason = `Exercise name for “${sourceExercise.sourceName}” is missing.`
        break
      }
      const sets: StrengthSet[] = sourceExercise.sets.map(set => ({
        id: nextId(),
        position: set.position,
        reps: set.reps,
        weightKg: set.weightKg,
        setKind: set.setKind,
        rpe: set.rpe,
        rir: null,
        durationSec: set.durationSec,
        distanceM: set.distanceM,
        repsLeft: null,
        repsRight: null,
        note: set.note,
      }))
      if (sets.length === 0) continue
      exercises.push({
        id: nextId(),
        exerciseId,
        exerciseName: exerciseName.trim().slice(0, 120),
        position: exercises.length,
        notes: sourceExercise.notes,
        restSec: null,
        sets: sets.map((set, index) => ({ ...set, position: index })),
      })
    }
    if (skipReason) {
      skipped.push({ sourceKey: source.sourceKey, name: source.name, reason: skipReason })
      continue
    }
    if (exercises.length === 0) {
      skipped.push({ sourceKey: source.sourceKey, name: source.name, reason: 'No sets to import.' })
      continue
    }
    const startedAt = Date.parse(source.startedAt)
    const endedAt = Date.parse(source.endedAt)
    const validDuration = Number.isFinite(startedAt) && Number.isFinite(endedAt) && endedAt >= startedAt
    const session: StrengthSessionInput = sanitizeSession({
      id: nextId(),
      name: source.name.trim().slice(0, 80) || 'Workout',
      notes: source.notes,
      startedAt: new Date(startedAt).toISOString(),
      endedAt: new Date(validDuration ? endedAt : startedAt).toISOString(),
      durationSec: validDuration
        ? Math.max(0, Math.min(86400, source.durationSec || Math.round((endedAt - startedAt) / 1000)))
        : 0,
      timezone,
      localDate: source.localDate,
      isDeload: false,
      source: 'import',
      sourceUid: source.sourceKey.slice(0, 200),
      clientUpdatedAt: nowIso,
      exercises: exercises.map((exercise, index) => ({ ...exercise, position: index })),
    })
    const validation = validateStrengthSessionInput(session)
    if (validation) {
      skipped.push({ sourceKey: source.sourceKey, name: source.name, reason: validation })
      continue
    }
    sessions.push(session)
  }
  return { sessions, skipped }
}

/**
 * Saves built sessions sequentially, skipping any sourceUid already present with
 * source='import'. Each session is one atomic RPC; failures are reported and
 * retrying the same import remains idempotent.
 */
export interface SaveImportedSessionsOptions {
  existingSessions?: readonly { source: string; sourceUid: string | null }[]
  saveSession?: (session: StrengthSessionInput) => Promise<unknown>
}

export async function saveImportedSessions(
  sessions: readonly StrengthSessionInput[],
  options: SaveImportedSessionsOptions = {},
): Promise<ImportSaveReport> {
  const existing = options.existingSessions ?? await loadStrengthSessions()
  const saveSession = options.saveSession ?? saveStrengthSession
  const seen = new Set(
    existing.filter(session => session.source === 'import' && session.sourceUid).map(session => session.sourceUid as string),
  )
  const report: ImportSaveReport = { imported: 0, skipped: 0, failed: 0, sessions: [] }
  for (const session of sessions) {
    const uid = session.sourceUid
    const setCount = session.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0)
    const base: ImportedSessionReport = {
      sourceKey: uid ?? session.id,
      name: session.name,
      localDate: session.localDate,
      exercises: session.exercises.length,
      sets: setCount,
      status: 'imported',
    }
    if (uid && seen.has(uid)) {
      report.skipped += 1
      report.sessions.push({ ...base, status: 'skipped', reason: 'Already imported.' })
      continue
    }
    try {
      await saveSession(session)
      if (uid) seen.add(uid)
      report.imported += 1
      report.sessions.push(base)
    } catch (error) {
      report.failed += 1
      const reason = error instanceof Error ? error.message : 'Could not save this workout.'
      report.sessions.push({ ...base, status: 'failed', reason })
    }
  }
  return report
}
