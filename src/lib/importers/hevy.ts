import type { ImportedExercise, ImportedSession, ImportedSet, ImportParseResult } from './normalise'
import {
  MAX_IMPORT_SESSIONS, STRENGTH_LIMITS, checkImportSize, cleanImportText, clampWeightKg,
  makeRowReader, parseCsv, parseDurationSeconds, parseImportDate, parseImportNumber, parseSetKind, stableHash,
} from './normalise'

const LBS_TO_KG = 0.45359237

interface DraftSession {
  key: string
  name: string
  notes: string | null
  startedAt: string
  endedAt: string
  durationSec: number
  localDate: string
  exercises: Map<string, DraftExercise>
}

interface DraftExercise {
  name: string
  notes: string | null
  sets: Array<ImportedSet & { order: number; row: number }>
}

const MAX_WARNINGS = 40

/** Clean-room Hevy CSV parser. Supports the common header variants and kg/lb weight columns. */
export function parseHevyCsv(text: string): ImportParseResult<ImportedSession> {
  const sizeError = checkImportSize(text)
  if (sizeError) return { ok: false, error: sizeError }
  const table = parseCsv(text)
  if ('ok' in table) return table

  const keySet = new Set(table.keys)
  if (!keySet.has('exercise_title') && !keySet.has('exercise_name')) {
    return { ok: false, error: 'This doesn’t look like a Hevy CSV: the exercise title column is missing.' }
  }
  if (!keySet.has('start_time') && !keySet.has('date') && !keySet.has('start')) {
    return { ok: false, error: 'This doesn’t look like a Hevy CSV: the start time column is missing.' }
  }

  const warnings: string[] = []
  const warn = (message: string) => {
    if (warnings.length < MAX_WARNINGS) warnings.push(message)
  }
  const sessions = new Map<string, DraftSession>()
  let totalRows = 0
  let skippedRows = 0

  for (const [rowIndex, row] of table.rows.entries()) {
    totalRows += 1
    const read = makeRowReader(table.keys, row)
    const rowNumber = rowIndex + 2
    const exerciseName = cleanImportText(read('exercise_title') || read('exercise_name'), 120)
    if (!exerciseName) {
      skippedRows += 1
      warn(`Row ${rowNumber}: missing exercise name.`)
      continue
    }
    const start = parseImportDate(read('start_time') || read('date') || read('start'))
    if (!start) {
      skippedRows += 1
      warn(`Row ${rowNumber}: invalid start time.`)
      continue
    }

    const weightKgRaw = read('weight_kg') !== ''
      ? parseImportNumber(read('weight_kg'))
      : read('weight_lbs') !== ''
        ? (() => { const lbs = parseImportNumber(read('weight_lbs')); return lbs === null ? null : lbs * LBS_TO_KG })()
        : read('weight') !== ''
          ? parseImportNumber(read('weight'))
          : null
    if ((read('weight_kg') || read('weight_lbs') || read('weight')) && weightKgRaw === null) {
      skippedRows += 1
      warn(`Row ${rowNumber}: invalid weight.`)
      continue
    }
    const weightKg = clampWeightKg(weightKgRaw)
    if (weightKgRaw !== null && weightKg === null) {
      skippedRows += 1
      warn(`Row ${rowNumber}: weight is out of range.`)
      continue
    }

    const repsRaw = read('reps')
    const reps = repsRaw ? parseImportNumber(repsRaw, { integer: true, min: 0, max: STRENGTH_LIMITS.maxReps }) : null
    if (repsRaw && reps === null) {
      skippedRows += 1
      warn(`Row ${rowNumber}: invalid reps.`)
      continue
    }

    const durationRaw = read('duration_seconds') || read('duration_s') || read('duration')
    const setDurationSec = durationRaw ? parseDurationSeconds(durationRaw) : null
    if (durationRaw && setDurationSec === null) {
      skippedRows += 1
      warn(`Row ${rowNumber}: invalid duration.`)
      continue
    }

    const kmRaw = read('distance_km')
    const metersRaw = read('distance_m') || read('distance')
    let distanceM: number | null = null
    if (kmRaw) {
      const km = parseImportNumber(kmRaw, { min: 0, max: STRENGTH_LIMITS.maxDistanceM / 1000 })
      if (km === null) { skippedRows += 1; warn(`Row ${rowNumber}: invalid distance.`); continue }
      distanceM = Math.round(km * 1000 * 100) / 100
    } else if (metersRaw) {
      const meters = parseImportNumber(metersRaw, { min: 0, max: STRENGTH_LIMITS.maxDistanceM })
      if (meters === null) { skippedRows += 1; warn(`Row ${rowNumber}: invalid distance.`); continue }
      distanceM = Math.round(meters * 100) / 100
    }

    const rpeRaw = read('rpe')
    const rpe = rpeRaw ? parseImportNumber(rpeRaw, { min: 1, max: 10 }) : null
    if (rpeRaw && rpe === null) {
      skippedRows += 1
      warn(`Row ${rowNumber}: invalid RPE.`)
      continue
    }

    if (reps === null && setDurationSec === null && distanceM === null) {
      skippedRows += 1
      warn(`Row ${rowNumber}: no reps, duration or distance.`)
      continue
    }

    const orderRaw = read('set_index') || read('set_order')
    const orderParsed = orderRaw ? parseImportNumber(orderRaw, { integer: true, min: 0, max: 9999 }) : null
    const order = orderParsed ?? rowIndex

    const title = cleanImportText(read('title') || read('workout_title') || read('workout_name'), 80) ?? 'Workout'
    const end = read('end_time') || read('end') ? parseImportDate(read('end_time') || read('end')) : null
    const endedAt = end && Date.parse(end.iso) >= Date.parse(start.iso) ? end.iso : start.iso
    const durationSec = endedAt !== start.iso
      ? Math.min(STRENGTH_LIMITS.maxDurationSec, Math.round((Date.parse(endedAt) - Date.parse(start.iso)) / 1000))
      : 0
    const sessionKey = `${start.iso}|${title.toLowerCase()}`
    let session = sessions.get(sessionKey)
    if (!session) {
      if (sessions.size >= MAX_IMPORT_SESSIONS) {
        skippedRows += 1
        warn('This file has more workouts than can be imported at once.')
        continue
      }
      session = {
        key: sessionKey,
        name: title.slice(0, STRENGTH_LIMITS.maxNameLength),
        notes: cleanImportText(read('description'), STRENGTH_LIMITS.maxNotesLength),
        startedAt: start.iso,
        endedAt,
        durationSec,
        localDate: start.localDate,
        exercises: new Map(),
      }
      sessions.set(sessionKey, session)
    } else if (session.notes === null) {
      session.notes = cleanImportText(read('description'), STRENGTH_LIMITS.maxNotesLength)
    }

    const exerciseKey = exerciseName.toLowerCase()
    let exercise = session.exercises.get(exerciseKey)
    if (!exercise) {
      if (session.exercises.size >= STRENGTH_LIMITS.maxExercises) {
        skippedRows += 1
        warn(`Row ${rowNumber}: too many exercises in one workout.`)
        continue
      }
      exercise = {
        name: exerciseName,
        notes: cleanImportText(read('exercise_notes') || read('notes'), STRENGTH_LIMITS.maxNotesLength),
        sets: [],
      }
      session.exercises.set(exerciseKey, exercise)
    }
    if (exercise.sets.length >= STRENGTH_LIMITS.maxSetsPerExercise) {
      skippedRows += 1
      warn(`Row ${rowNumber}: too many sets for ${exerciseName}.`)
      continue
    }
    exercise.sets.push({
      order,
      row: rowIndex,
      position: 0,
      reps,
      weightKg,
      setKind: parseSetKind(read('set_type') || read('set_kind')),
      rpe,
      durationSec: setDurationSec,
      distanceM,
      note: cleanImportText(read('notes'), STRENGTH_LIMITS.maxSetNoteLength),
    })
  }

  if (totalRows === 0) return { ok: false, error: 'That CSV file has a header but no workout rows.' }
  if (sessions.size === 0) return { ok: false, error: 'No valid workout rows were found in that file.' }

  const result: ImportedSession[] = []
  const occurrences = new Map<string, number>()
  for (const draft of sessions.values()) {
    const base = `${draft.localDate}|${draft.name.toLowerCase()}`
    const occurrence = occurrences.get(base) ?? 0
    occurrences.set(base, occurrence + 1)
    const exercises: ImportedExercise[] = []
    for (const draftEx of draft.exercises.values()) {
      const sets = [...draftEx.sets]
        .sort((a, b) => a.order - b.order || a.row - b.row)
        .map((set, index): ImportedSet => ({
          position: index,
          reps: set.reps,
          weightKg: set.weightKg,
          setKind: set.setKind,
          rpe: set.rpe,
          durationSec: set.durationSec,
          distanceM: set.distanceM,
          note: set.note,
        }))
      exercises.push({
        sourceName: draftEx.name,
        position: exercises.length,
        notes: draftEx.notes,
        sets,
      })
    }
    if (exercises.length === 0) continue
    const sourceKey = `hevy:${stableHash(`hevy|${draft.startedAt}|${base}`)}:${occurrence}`
    result.push({
      sourceKey,
      name: draft.name,
      notes: draft.notes,
      startedAt: draft.startedAt,
      endedAt: draft.endedAt,
      durationSec: draft.durationSec,
      timezone: 'UTC',
      localDate: draft.localDate,
      exercises,
    })
  }
  if (result.length === 0) return { ok: false, error: 'No valid workout rows were found in that file.' }
  return {
    ok: true,
    format: 'hevy-csv',
    sessions: result,
    warnings,
    skippedRows,
    totalRows,
    fileHash: stableHash(text),
  }
}
