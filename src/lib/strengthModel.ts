import type {
  StrengthExercise, StrengthSession, StrengthSessionInput, StrengthSessionSource, StrengthSet,
  StrengthSetKind,
} from '../types'

// ─── Strength domain model (Phase 2A) ────────────────────────────────────────
// Pure types, bounds and validation shared by the session editor, offline
// queue validation, replay and tests. Values are canonical: kilograms and
// metres. Times are ISO strings; localDate is the device's calendar day.

export const STRENGTH_LIMITS = {
  maxExercises: 100,
  maxSetsPerExercise: 50,
  maxSetsTotal: 1000,
  maxNameLength: 80,
  maxNotesLength: 1000,
  maxExerciseNameLength: 120,
  maxSetNoteLength: 500,
  maxRestSec: 3600,
  maxDurationSec: 86400,
  maxReps: 1000,
  maxWeightKg: 99999.999,
  maxDistanceM: 99999999.99,
  maxSetPosition: 199,
  maxExercisePosition: 99,
  defaultRestSec: 90,
} as const

export const STRENGTH_SET_KINDS: readonly StrengthSetKind[] = ['working', 'warmup', 'drop', 'failure']
export const STRENGTH_SESSION_SOURCES: readonly StrengthSessionSource[] = ['manual', 'import', 'template']

export const DEFAULT_REST_SEC = STRENGTH_LIMITS.defaultRestSec

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

type Obj = Record<string, unknown>

function isObj(value: unknown): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}
function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}
function isNullableInt(value: unknown, min: number, max: number): value is number | null {
  return value === null || isInt(value, min, max)
}
function isNullableNumberInRange(value: unknown, min: number, max: number): value is number | null {
  return value === null || (isFiniteNumber(value) && value >= min && value <= max)
}
function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (year < 1900 || year > 2100) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
}
function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') return false
  return Number.isFinite(Date.parse(value))
}
function isSetKind(value: unknown): value is StrengthSetKind {
  return typeof value === 'string' && (STRENGTH_SET_KINDS as readonly string[]).includes(value)
}
function isSource(value: unknown): value is StrengthSessionSource {
  return typeof value === 'string' && (STRENGTH_SESSION_SOURCES as readonly string[]).includes(value)
}

export function isUuidString(value: unknown): value is string {
  return isUuid(value)
}

export function newStrengthId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    /* fall through */
  }
  const hex = () => Math.floor(Math.random() * 16).toString(16)
  const block = (length: number) => Array.from({ length }, hex).join('')
  return `${block(8)}-${block(4)}-4${block(3)}-a${block(3)}-${block(12)}`
}

export function emptySet(position = 0): StrengthSet {
  return {
    id: newStrengthId(),
    position,
    reps: null,
    weightKg: null,
    setKind: 'working',
    rpe: null,
    rir: null,
    durationSec: null,
    distanceM: null,
    repsLeft: null,
    repsRight: null,
    note: null,
  }
}

export function defaultSetFor(position: number, reps: number | null = 8): StrengthSet {
  return { ...emptySet(position), reps }
}

/** First integer in a planner reps string such as "8-12" or "30 sec". */
export function parseRepsHint(repsText: string | null | undefined, fallback = 8): number {
  if (!repsText) return fallback
  const match = repsText.match(/\d+/)
  if (!match) return fallback
  const value = Number(match[0])
  return Number.isInteger(value) && value >= 0 && value <= STRENGTH_LIMITS.maxReps ? value : fallback
}

export function parseSetsHint(sets: number | null | undefined, fallback = 3): number {
  if (sets === null || sets === undefined || !Number.isFinite(sets)) return fallback
  return Math.min(STRENGTH_LIMITS.maxSetsPerExercise, Math.max(1, Math.round(sets)))
}

export function newStrengthExercise(
  exerciseId: number,
  exerciseName: string,
  position: number,
  options: { sets?: number; reps?: number; restSec?: number | null; notes?: string | null } = {},
): StrengthExercise {
  const setCount = parseSetsHint(options.sets, 3)
  const reps = options.reps ?? null
  return {
    id: newStrengthId(),
    exerciseId,
    exerciseName,
    position,
    notes: options.notes?.trim() ? options.notes.trim() : null,
    restSec: options.restSec ?? null,
    sets: Array.from({ length: setCount }, (_, index) => defaultSetFor(index, reps)),
  }
}

export function createEmptySession(options: {
  now?: Date
  timezone?: string
  localDate?: string
  name?: string
  source?: StrengthSessionSource
  sourceUid?: string | null
} = {}): StrengthSessionInput {
  const now = options.now ?? new Date()
  const iso = now.toISOString()
  const localDate = options.localDate ?? localISODate(now)
  return {
    id: newStrengthId(),
    name: options.name?.trim() || 'Workout',
    notes: null,
    startedAt: iso,
    endedAt: iso,
    durationSec: 0,
    timezone: options.timezone ?? deviceTimezone(),
    localDate,
    isDeload: false,
    source: options.source ?? 'manual',
    sourceUid: options.sourceUid ?? null,
    clientUpdatedAt: iso,
    exercises: [],
  }
}

export function localISODate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function deviceTimezone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (typeof zone === 'string' && zone.length >= 1 && zone.length <= 64) return zone
  } catch {
    /* fall through */
  }
  return 'UTC'
}

/** Re-index positions after add/remove/reorder. */
export function reindexSession(session: StrengthSessionInput): StrengthSessionInput {
  return {
    ...session,
    exercises: session.exercises.map((exercise, exerciseIndex) => ({
      ...exercise,
      position: exerciseIndex,
      sets: exercise.sets.map((set, setIndex) => ({ ...set, position: setIndex })),
    })),
  }
}

export function sanitizeSession(input: StrengthSessionInput): StrengthSessionInput {
  return {
    ...input,
    name: input.name.trim() || 'Workout',
    notes: input.notes?.trim() ? input.notes.trim().slice(0, STRENGTH_LIMITS.maxNotesLength) : null,
    sourceUid: input.sourceUid?.trim() ? input.sourceUid.trim() : null,
    exercises: input.exercises.map(exercise => ({
      ...exercise,
      exerciseName: exercise.exerciseName.trim(),
      notes: exercise.notes?.trim() ? exercise.notes.trim().slice(0, STRENGTH_LIMITS.maxNotesLength) : null,
      sets: exercise.sets.map(set => ({
        ...set,
        note: set.note?.trim() ? set.note.trim().slice(0, STRENGTH_LIMITS.maxSetNoteLength) : null,
      })),
    })),
  }
}

function validateSet(set: unknown, seenIds: Set<string>, label: string, allowEmptySets = false): string | null {
  if (!isObj(set)) return `${label}: set must be an object.`
  if (!isUuid(set.id)) return `${label}: set id is invalid.`
  if (seenIds.has(set.id)) return `${label}: duplicate set id.`
  seenIds.add(set.id)
  if (!isInt(set.position, 0, STRENGTH_LIMITS.maxSetPosition)) return `${label}: set position is invalid.`
  if (!isNullableInt(set.reps, 0, STRENGTH_LIMITS.maxReps)) return `${label}: reps must be 0 to ${STRENGTH_LIMITS.maxReps}.`
  if (!isNullableNumberInRange(set.weightKg, 0, STRENGTH_LIMITS.maxWeightKg)) return `${label}: weight is out of range.`
  if (!isSetKind(set.setKind)) return `${label}: invalid set kind.`
  if (!isNullableNumberInRange(set.rpe, 1, 10)) return `${label}: RPE must be between 1 and 10.`
  if (!isNullableInt(set.rir, 0, 10)) return `${label}: RIR must be between 0 and 10.`
  if (!isNullableInt(set.durationSec, 0, STRENGTH_LIMITS.maxDurationSec)) return `${label}: duration is out of range.`
  if (!isNullableNumberInRange(set.distanceM, 0, STRENGTH_LIMITS.maxDistanceM)) return `${label}: distance is out of range.`
  if (!isNullableInt(set.repsLeft, 0, STRENGTH_LIMITS.maxReps)) return `${label}: left reps are out of range.`
  if (!isNullableInt(set.repsRight, 0, STRENGTH_LIMITS.maxReps)) return `${label}: right reps are out of range.`
  if (!isNullableString(set.note) || (typeof set.note === 'string' && set.note.length > STRENGTH_LIMITS.maxSetNoteLength)) {
    return `${label}: note is too long.`
  }
  if (!allowEmptySets && set.reps === null && set.durationSec === null && set.distanceM === null) {
    return `${label}: record reps, duration or distance.`
  }
  return null
}

/** Validates a full session payload before saving, queueing or replaying. */
export function validateStrengthSessionInput(input: unknown, options: { allowEmptySets?: boolean } = {}): string | null {
  if (!isObj(input)) return 'Session payload must be an object.'
  if (!isUuid(input.id)) return 'Session id is invalid.'
  if (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.trim().length > STRENGTH_LIMITS.maxNameLength) {
    return `Session name must be 1 to ${STRENGTH_LIMITS.maxNameLength} characters.`
  }
  if (!isNullableString(input.notes) || (typeof input.notes === 'string' && input.notes.length > STRENGTH_LIMITS.maxNotesLength)) {
    return `Session notes must be at most ${STRENGTH_LIMITS.maxNotesLength} characters.`
  }
  if (!isValidIsoTimestamp(input.startedAt)) return 'Start time is invalid.'
  if (!isValidIsoTimestamp(input.endedAt)) return 'End time is invalid.'
  if (Date.parse(input.endedAt) < Date.parse(input.startedAt)) return 'Session cannot end before it starts.'
  if (!isInt(input.durationSec, 0, STRENGTH_LIMITS.maxDurationSec)) return 'Session duration is out of range.'
  if (typeof input.timezone !== 'string' || input.timezone.length < 1 || input.timezone.length > 64) return 'Timezone is invalid.'
  if (!isValidIsoDate(input.localDate)) return 'Local date is invalid.'
  if (typeof input.isDeload !== 'boolean') return 'Deload flag is invalid.'
  if (!isSource(input.source)) return 'Session source is invalid.'
  if (!isNullableString(input.sourceUid) || (typeof input.sourceUid === 'string' && input.sourceUid.length > 200)) {
    return 'Session source id is invalid.'
  }
  if (!isValidIsoTimestamp(input.clientUpdatedAt)) return 'Updated time is invalid.'
  if (!Array.isArray(input.exercises)) return 'Exercises must be a list.'
  if (input.exercises.length > STRENGTH_LIMITS.maxExercises) {
    return `A session can have at most ${STRENGTH_LIMITS.maxExercises} exercises.`
  }
  const exerciseIds = new Set<string>()
  const setIds = new Set<string>()
  const exercisePositions = new Set<number>()
  let totalSets = 0
  for (const [index, exercise] of input.exercises.entries()) {
    const label = `Exercise ${index + 1}`
    if (!isObj(exercise)) return `${label}: must be an object.`
    if (!isUuid(exercise.id)) return `${label}: id is invalid.`
    if (exerciseIds.has(exercise.id)) return `${label}: duplicate exercise id.`
    exerciseIds.add(exercise.id)
    if (!isInt(exercise.exerciseId, 1, Number.MAX_SAFE_INTEGER)) return `${label}: choose a valid exercise.`
    if (typeof exercise.exerciseName !== 'string' || exercise.exerciseName.trim().length < 1
      || exercise.exerciseName.trim().length > STRENGTH_LIMITS.maxExerciseNameLength) {
      return `${label}: exercise name is invalid.`
    }
    if (!isInt(exercise.position, 0, STRENGTH_LIMITS.maxExercisePosition)) return `${label}: position is invalid.`
    if (exercisePositions.has(exercise.position)) return `${label}: duplicate position.`
    exercisePositions.add(exercise.position)
    if (!isNullableString(exercise.notes) || (typeof exercise.notes === 'string' && exercise.notes.length > STRENGTH_LIMITS.maxNotesLength)) {
      return `${label}: notes are too long.`
    }
    if (!isNullableInt(exercise.restSec, 0, STRENGTH_LIMITS.maxRestSec)) return `${label}: rest must be 0 to ${STRENGTH_LIMITS.maxRestSec} seconds.`
    if (!Array.isArray(exercise.sets)) return `${label}: sets must be a list.`
    if (exercise.sets.length > STRENGTH_LIMITS.maxSetsPerExercise) {
      return `${label}: at most ${STRENGTH_LIMITS.maxSetsPerExercise} sets.`
    }
    totalSets += exercise.sets.length
    if (totalSets > STRENGTH_LIMITS.maxSetsTotal) {
      return `A session can have at most ${STRENGTH_LIMITS.maxSetsTotal} sets.`
    }
    const setPositions = new Set<number>()
    for (const [setIndex, set] of exercise.sets.entries()) {
      const error = validateSet(set, setIds, `${label}, set ${setIndex + 1}`, options.allowEmptySets === true)
      if (error) return error
      const position = (set as StrengthSet).position
      if (setPositions.has(position)) return `${label}: duplicate set position.`
      setPositions.add(position)
    }
  }
  return null
}

/** Checks whether an arbitrary persisted value looks like a session (draft store). */
export function isStrengthSessionInput(value: unknown): value is StrengthSessionInput {
  return validateStrengthSessionInput(value) === null
}

export function sessionExerciseCount(session: Pick<StrengthSession, 'exercises'>): number {
  return session.exercises.length
}

export function sessionTotalSets(session: Pick<StrengthSession, 'exercises'>): number {
  return session.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0)
}

export function sessionWorkingSets(session: Pick<StrengthSession, 'exercises'>): number {
  return session.exercises.reduce(
    (sum, exercise) => sum + exercise.sets.filter(set => set.setKind === 'working').length, 0,
  )
}

export function exerciseDisplaySummary(exercise: Pick<StrengthExercise, 'sets'>): string {
  const working = exercise.sets.filter(set => set.setKind !== 'warmup')
  if (working.length === 0) return 'No working sets'
  const reps = working.map(set => set.reps).filter((value): value is number => value !== null)
  if (reps.length === working.length) {
    const unique = [...new Set(reps)]
    const repsText = unique.length === 1 ? String(unique[0]) : `${Math.min(...reps)}–${Math.max(...reps)}`
    return `${working.length} × ${repsText}`
  }
  return `${working.length} set${working.length === 1 ? '' : 's'}`
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${secs.toString().padStart(2, '0')}s`
  return `${secs}s`
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds))
  const minutes = Math.floor(safe / 60)
  const secs = safe % 60
  return `${minutes}:${secs.toString().padStart(2, '0')}`
}

export function isDeloadSession(session: Pick<StrengthSession, 'isDeload'>): boolean {
  return session.isDeload === true
}

/** True if the exercise is archived; the editor should hide archived choices for new sets. */
export function canUseExerciseForNewSession(exercise: { archived_at?: string | null }): boolean {
  return !exercise.archived_at
}

/**
 * Finalizes an in-progress session at finish time: stamps endedAt, elapsed
 * duration from the draft's wall-clock start (so background time counts) and a
 * fresh clientUpdatedAt. Callers validate the result before saving.
 */
export function finalizeStrengthSession(
  session: StrengthSessionInput,
  options: { startedAtWall?: number; now?: Date; clientUpdatedAt?: string } = {},
): StrengthSessionInput {
  const now = options.now ?? new Date()
  const nowMs = now.getTime()
  const startedAt = session.startedAt
  let endedMs = nowMs
  if (typeof options.startedAtWall === 'number' && Number.isFinite(options.startedAtWall)) {
    endedMs = Math.max(options.startedAtWall, nowMs)
  } else {
    endedMs = Math.max(Date.parse(startedAt), nowMs)
  }
  const startedMs = typeof options.startedAtWall === 'number' && Number.isFinite(options.startedAtWall)
    ? options.startedAtWall
    : Date.parse(startedAt)
  const rawDuration = Math.round((endedMs - startedMs) / 1000)
  const durationSec = Math.min(STRENGTH_LIMITS.maxDurationSec, Math.max(0, Number.isFinite(rawDuration) ? rawDuration : 0))
  const endedAt = new Date(endedMs).toISOString()
  return {
    ...session,
    endedAt: Date.parse(endedAt) < Date.parse(startedAt) ? startedAt : endedAt,
    durationSec,
    clientUpdatedAt: options.clientUpdatedAt ?? now.toISOString(),
  }
}
