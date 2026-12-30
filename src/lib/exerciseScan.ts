import type { ExerciseLibraryItem, ExerciseType } from '../types'
import { exerciseMatchNames } from './exerciseMetadata'

// ─── Exercise list scanning ───────────────────────────────────────────────────
// Pure logic for "scan a list" in Build day: parse pasted/OCR text, match
// names against the exercise library, and turn the reviewed rows into the
// exact ids / new library items to add. No browser or database access here.

export const DEFAULT_SCAN_SETS = 3
export const DEFAULT_SCAN_REPS = '10'
export const MIN_SCAN_SETS = 1
export const MAX_SCAN_SETS = 20
export const SUGGESTION_DECISION_THRESHOLD = 0.55
const MAX_NAME_LENGTH = 120
const MAX_REPS_LENGTH = 50
const MAX_EXERCISE_NAME_WORDS = 8

const NON_EXERCISE_HEADINGS = new Set([
  'workout', 'workout list', 'workout plan', 'workout routine', 'workout schedule', 'workout log',
  'exercise list', 'exercise plan', 'exercise', 'exercises', 'training', 'training plan', 'training log',
  'gym', 'routine', 'session', 'program', 'plan', 'schedule', 'list', 'notes', 'note', 'date',
  'upper body', 'lower body', 'full body', 'push', 'pull', 'legs', 'arms', 'chest', 'back',
  'shoulders', 'core', 'rest', 'today', "today's workout", 'my workout',
  'warm up', 'warmup', 'warm-up', 'cool down', 'cool-down', 'cooldown', 'summary', 'total',
  'duration', 'time', 'comments', 'comment',
])
const DAY_WORD = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)'
const DAY_HEADING = new RegExp(`^${DAY_WORD}(?:\\s+(?:workout|plan|routine|session))?$`, 'i')
const DAY_PLAN_HEADING = /^(?:[a-z][a-z /&'-]{0,24}\s+)?day(?:\s*\d+)?$/i
const WEEK_HEADING = /^week\s*\d+(?:\s+(?:workout|plan|routine|schedule))?$/i
const PROSE_SENTENCE = /[.!?]\s+\p{L}/u

function nonExerciseReason(name: string, strippedLine: string, hasSetsOrReps: boolean): string | null {
  const normalized = name.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()
  if (!hasSetsOrReps && strippedLine.trim().endsWith(':')) return 'looks like a heading'
  if (NON_EXERCISE_HEADINGS.has(normalized)) return 'looks like a heading'
  if (DAY_HEADING.test(normalized) || DAY_PLAN_HEADING.test(normalized) || WEEK_HEADING.test(normalized)) {
    return 'looks like a heading'
  }
  if (normalized.split(' ').length > MAX_EXERCISE_NAME_WORDS) return 'too long to be an exercise name'
  if (PROSE_SENTENCE.test(name)) return 'looks like a note, not an exercise'
  return null
}

export interface ParsedExerciseCandidate {
  /** Cleaned exercise name, e.g. "Bench Press". */
  name: string
  /** Parsed set count, when the line included one. */
  sets: number | null
  /** Parsed reps/duration hint, e.g. "10", "8-12", "30 sec". */
  reps: string | null
  /** The original (trimmed) line this came from. */
  sourceLine: string
  warnings: string[]
}

export interface ParsedExerciseList {
  items: ParsedExerciseCandidate[]
  /** Lines that looked like a set/rep entry but had no usable name. */
  warnings: string[]
}

// A compact reps token: "10", "8-12", "30 sec", "AMRAP", "to failure", etc.
const REPS_TOKEN = String.raw`(?:\d{1,3}(?:\s*[-–—]\s*\d{1,3})?(?:\s*(?:sec(?:onds?)?|s|min(?:utes?)?|m|reps?|repetitions?))?(?:\s*(?:each\s+side|per\s+side))?|amrap|max(?:\s+reps?)?|to\s+failure)`

const SETS_X_REPS = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(\d{1,2})\s*(?:sets?\s*)?(?:x|×|\*|✕|times)\s*(${REPS_TOKEN})(?![\p{L}\p{N}])`,
  'iu',
)
const SETS_OF_REPS = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(\d{1,2})\s*sets?\s*(?:of\s+|x\s+|×\s*)?(${REPS_TOKEN})(?![\p{L}\p{N}])`,
  'iu',
)
const STANDALONE_DURATION = /(?<![\p{L}\p{N}])(\d{1,3}\s*(?:sec(?:onds?)?|s|min(?:utes?)?|m))(?=$|[^\p{L}\p{N}])/iu
const STANDALONE_REPS = /(?<![\p{L}\p{N}])(\d{1,3}\s*(?:reps?|repetitions?))(?=$|[^\p{L}\p{N}])/iu

function stripListMarker(line: string): string {
  let value = line.trim()
  for (let i = 0; i < 3; i += 1) {
    const before = value
    value = value.replace(/^[-*•·●○◦▪▫‣⁃→➤✓✔☑☐]+\s*/u, '')
    value = value.replace(/^\[\s*[xX✓✔]?\s*\]\s*/u, '')
    value = value.replace(/^\(?\d{1,3}[.)]\s+/u, '')
    if (value === before) break
  }
  return value.trim()
}

function normalizeReps(raw: string): string {
  let value = raw.replace(/\s+/g, ' ').trim()
  value = value.replace(/[–—]/g, '-')
  value = value.replace(/\s*-\s*/g, '-')
  value = value.replace(/\s*(?:repetitions?|reps?)\s*$/i, '').trim()
  if (!value) return ''
  const unit = value.match(/^(\d+(?:-\d+)?)\s*(secs?|seconds?|s|mins?|minutes?|m)$/i)
  if (unit) {
    const amount = unit[1]
    const suffix = unit[2].toLowerCase()
    return suffix.startsWith('s') ? `${amount} sec` : `${amount} min`
  }
  if (/^amrap$/i.test(value)) return 'AMRAP'
  if (/^(max|to failure)$/i.test(value)) return value.toLowerCase()
  return value
}

function cleanExerciseName(value: string): string {
  return value
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/^[\s:–—.,|/-]+/u, '')
    .replace(/[\s:–—.,|/-]+$/u, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function clampParsedSets(
  raw: string,
  warnings: string[],
): number | null {
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed)) return null
  if (parsed < MIN_SCAN_SETS || parsed > MAX_SCAN_SETS) {
    const clamped = Math.min(MAX_SCAN_SETS, Math.max(MIN_SCAN_SETS, parsed))
    warnings.push(`Sets adjusted to ${clamped} (was ${parsed}).`)
    return clamped
  }
  return parsed
}

function parseLine(sourceLine: string): ParsedExerciseCandidate | string | null {
  const stripped = stripListMarker(sourceLine)
  if (!stripped) return null

  const warnings: string[] = []
  let remainder = stripped
  let sets: number | null = null
  let reps: string | null = null

  const pair = SETS_X_REPS.exec(stripped) ?? SETS_OF_REPS.exec(stripped)
  if (pair) {
    sets = clampParsedSets(pair[1], warnings)
    reps = normalizeReps(pair[2]) || null
    remainder = stripped.replace(pair[0], ' ')
  } else {
    const duration = STANDALONE_DURATION.exec(stripped)
    if (duration) {
      reps = normalizeReps(duration[1]) || null
      remainder = stripped.replace(duration[0], ' ')
    } else {
      const repOnly = STANDALONE_REPS.exec(stripped)
      if (repOnly) {
        reps = normalizeReps(repOnly[1]) || null
        remainder = stripped.replace(repOnly[0], ' ')
      }
    }
  }

  const name = cleanExerciseName(remainder)
  const letterCount = name.replace(/[^\p{L}]/gu, '').length
  if (name.length < 2 || letterCount < 2) {
    if (sets !== null || reps !== null) {
      return `Skipped “${sourceLine}” — no exercise name found.`
    }
    return null
  }

  const rejected = nonExerciseReason(name, stripped, sets !== null || reps !== null)
  if (rejected) {
    return `Skipped “${sourceLine}” — ${rejected}.`
  }

  let finalName = name
  if (finalName.length > MAX_NAME_LENGTH) {
    finalName = finalName.slice(0, MAX_NAME_LENGTH).trim()
    warnings.push('Name shortened to 120 characters.')
  }

  return { name: finalName, sets, reps, sourceLine, warnings }
}

/**
 * Parses a pasted or OCR'd workout list into exercise candidates.
 * One exercise per line; bullets, numbering, checkboxes and common
 * sets/reps formats are stripped out of the name.
 */
export function parseExerciseListText(text: string): ParsedExerciseList {
  const items: ParsedExerciseCandidate[] = []
  const warnings: string[] = []
  const chunks = text.replace(/\r\n?/g, '\n').split(/\n|;/)

  for (const chunk of chunks) {
    const sourceLine = chunk.trim()
    if (!sourceLine) continue
    const parsed = parseLine(sourceLine)
    if (!parsed) continue
    if (typeof parsed === 'string') {
      warnings.push(parsed)
      continue
    }
    items.push(parsed)
  }

  return { items, warnings }
}

// ─── Library matching ────────────────────────────────────────────────────────

export function normalizeExerciseName(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function bigramCounts(value: string): Map<string, number> {
  const counts = new Map<string, number>()
  if (value.length < 2) {
    if (value) counts.set(value, 1)
    return counts
  }
  for (let i = 0; i < value.length - 1; i += 1) {
    const gram = value.slice(i, i + 2)
    counts.set(gram, (counts.get(gram) ?? 0) + 1)
  }
  return counts
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const aCounts = bigramCounts(a)
  const bCounts = bigramCounts(b)
  let aTotal = 0
  let bTotal = 0
  let overlap = 0
  for (const count of aCounts.values()) aTotal += count
  for (const [gram, count] of bCounts) {
    bTotal += count
    const aCount = aCounts.get(gram)
    if (aCount) overlap += Math.min(aCount, count)
  }
  return aTotal + bTotal === 0 ? 0 : (2 * overlap) / (aTotal + bTotal)
}

export function exerciseNameSimilarity(a: string, b: string): number {
  const na = normalizeExerciseName(a)
  const nb = normalizeExerciseName(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  const compactA = na.replace(/ /g, '')
  const compactB = nb.replace(/ /g, '')
  if (compactA && compactA === compactB) return 0.98

  const tokensA = new Set(na.split(' '))
  const tokensB = new Set(nb.split(' '))
  let shared = 0
  for (const token of tokensA) if (tokensB.has(token)) shared += 1
  const tokenScore = shared / Math.max(tokensA.size, tokensB.size)
  const dice = diceSimilarity(na, nb)
  let score = Math.max(dice * 0.9 + tokenScore * 0.1, tokenScore * 0.85)
  if (na.includes(nb) || nb.includes(na)) {
    const ratio = Math.min(na.length, nb.length) / Math.max(na.length, nb.length)
    score = Math.max(score, 0.65 + ratio * 0.25)
  }
  return Math.min(1, Math.max(0, score))
}

export interface ExerciseMatchResult {
  /** Only a high-confidence, normalized exact match is auto-selected. */
  match: ExerciseLibraryItem | null
  suggestions: ExerciseLibraryItem[]
  /** Best fuzzy suggestion when there is no exact match. */
  topSuggestion: ExerciseLibraryItem | null
  topSuggestionScore: number
  confidence: number
}

export function matchScannedExercise(
  name: string,
  library: readonly ExerciseLibraryItem[],
): ExerciseMatchResult {
  const normalized = normalizeExerciseName(name)
  if (!normalized) {
    return { match: null, suggestions: [], topSuggestion: null, topSuggestionScore: 0, confidence: 0 }
  }

  const scored = library
    .map(exercise => ({
      exercise,
      normalizedNames: exerciseMatchNames(exercise)
        .map(normalizeExerciseName)
        .filter(name => name.length > 0),
    }))
    .filter(entry => entry.normalizedNames.length > 0)

  const exact = scored.find(entry => entry.normalizedNames.includes(normalized))?.exercise ?? null
  const matchId = exact?.id ?? null
  const scoredSuggestions = scored
    .filter(entry => entry.exercise.id !== matchId)
    .map(entry => ({
      exercise: entry.exercise,
      score: entry.normalizedNames.reduce(
        (best, candidate) => Math.max(best, exerciseNameSimilarity(normalized, candidate)),
        0,
      ),
    }))
    .filter(entry => entry.score >= 0.35)
    .sort((a, b) => b.score - a.score || a.exercise.name.localeCompare(b.exercise.name))
  const suggestions = scoredSuggestions.slice(0, 5).map(entry => entry.exercise)
  const top = exact ? null : scoredSuggestions[0] ?? null

  return {
    match: exact,
    suggestions,
    topSuggestion: top?.exercise ?? null,
    topSuggestionScore: top?.score ?? 0,
    confidence: exact ? 1 : 0,
  }
}

// ─── Review rows and submission planning ─────────────────────────────────────

export function clampScanSets(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SCAN_SETS
  return Math.min(MAX_SCAN_SETS, Math.max(MIN_SCAN_SETS, Math.round(value)))
}

export function parseImpactAreaList(value: string): string[] {
  const seen = new Set<string>()
  const areas: string[] = []
  for (const raw of value.split(',')) {
    const area = raw.trim()
    if (!area) continue
    const key = area.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    areas.push(area)
  }
  return areas.slice(0, 20)
}

export interface ScanRow {
  id: string
  sourceLine: string
  name: string
  sets: number
  reps: string
  include: boolean
  /** Library exercise id to add, or null when unmatched. */
  matchId: number | null
  /** Best fuzzy suggestion that needs an explicit match-or-create decision. */
  suggestedMatchId: number | null
  /** User explicitly chose to create this unmatched row as a new exercise. */
  createNew: boolean
  exerciseType: ExerciseType
  impactAreasText: string
  warnings: string[]
}

export type ScanRowMatchState = Pick<ScanRow, 'matchId' | 'suggestedMatchId' | 'include' | 'createNew'>

/**
 * Exact matches are pre-selected. Unmatched rows start unchecked, and a strong
 * fuzzy suggestion marks the row as needing a decision instead of defaulting to
 * creating a duplicate library exercise.
 */
export function resolveScanRowMatch(
  name: string,
  library: readonly ExerciseLibraryItem[],
): ScanRowMatchState {
  const result = matchScannedExercise(name, library)
  if (result.match) {
    return { matchId: result.match.id, suggestedMatchId: null, include: true, createNew: false }
  }
  const suggested = result.topSuggestion && result.topSuggestionScore >= SUGGESTION_DECISION_THRESHOLD
    ? result.topSuggestion
    : null
  return {
    matchId: null,
    suggestedMatchId: suggested?.id ?? null,
    include: false,
    createNew: false,
  }
}

export function scanRowNeedsDecision(
  row: Pick<ScanRow, 'matchId' | 'suggestedMatchId' | 'createNew'>,
): boolean {
  return row.matchId === null && !row.createNew && row.suggestedMatchId !== null
}

/** Turns parsed candidates into editable review rows with defaults filled in. */
export function createScanRows(
  items: readonly ParsedExerciseCandidate[],
  library: readonly ExerciseLibraryItem[],
  idPrefix = 'scan-row',
): ScanRow[] {
  return items.map((item, index) => ({
    id: `${idPrefix}-${index}`,
    sourceLine: item.sourceLine,
    name: item.name,
    sets: clampScanSets(item.sets ?? DEFAULT_SCAN_SETS),
    reps: item.reps?.trim() || DEFAULT_SCAN_REPS,
    ...resolveScanRowMatch(item.name, library),
    exerciseType: 'other',
    impactAreasText: '',
    warnings: [...item.warnings],
  }))
}

export type ScanRowKind = 'match' | 'new'
export type ScanSkipReason = 'excluded' | 'empty-name' | 'needs-decision' | 'already-planned' | 'duplicate'

export interface ResolvedScanRow {
  id: string
  outcome: 'add' | 'skip'
  reason: ScanSkipReason | null
  kind: ScanRowKind
}

export interface NewScanExercise {
  rowId: string
  name: string
  sets: number
  reps: string
  exerciseType: ExerciseType
  impactAreas: string[]
}

export interface ResolvedScanSelection {
  /** Existing library exercise ids to add, in review order and deduped. */
  matchedIds: number[]
  /** New exercises to create, in review order and deduped by normalized name. */
  newExercises: NewScanExercise[]
  /** Per-row decisions, one per input row in the same order. */
  rows: ResolvedScanRow[]
  readyCount: number
  needsDecisionCount: number
  alreadyPlannedCount: number
}

/**
 * Resolves reviewed scan rows against a day's existing exercise ids:
 * unchecked rows, already-planned matches and duplicate selections are skipped.
 */
export function resolveScanSelection(
  rows: readonly ScanRow[],
  existingIds: readonly number[],
): ResolvedScanSelection {
  const existing = new Set(existingIds)
  const seenIds = new Set<number>()
  const seenNewNames = new Set<string>()
  const matchedIds: number[] = []
  const newExercises: NewScanExercise[] = []
  const resolvedRows: ResolvedScanRow[] = []
  let needsDecisionCount = 0
  let alreadyPlannedCount = 0

  for (const row of rows) {
    const kind: ScanRowKind = row.matchId !== null ? 'match' : 'new'
    const name = row.name.trim()

    if (scanRowNeedsDecision(row)) {
      needsDecisionCount += 1
      resolvedRows.push({ id: row.id, outcome: 'skip', reason: 'needs-decision', kind })
      continue
    }

    if (row.matchId !== null) {
      if (!row.include) {
        resolvedRows.push({ id: row.id, outcome: 'skip', reason: 'excluded', kind })
        continue
      }
      if (existing.has(row.matchId)) {
        alreadyPlannedCount += 1
        resolvedRows.push({ id: row.id, outcome: 'skip', reason: 'already-planned', kind })
        continue
      }
      if (seenIds.has(row.matchId)) {
        resolvedRows.push({ id: row.id, outcome: 'skip', reason: 'duplicate', kind })
        continue
      }
      seenIds.add(row.matchId)
      matchedIds.push(row.matchId)
      resolvedRows.push({ id: row.id, outcome: 'add', reason: null, kind })
      continue
    }

    const normalized = normalizeExerciseName(name)
    if (!normalized) {
      resolvedRows.push({ id: row.id, outcome: 'skip', reason: 'empty-name', kind })
      continue
    }
    if (!row.include || !row.createNew) {
      resolvedRows.push({ id: row.id, outcome: 'skip', reason: 'excluded', kind })
      continue
    }
    if (seenNewNames.has(normalized)) {
      resolvedRows.push({ id: row.id, outcome: 'skip', reason: 'duplicate', kind })
      continue
    }
    seenNewNames.add(normalized)
    newExercises.push({
      rowId: row.id,
      name,
      sets: clampScanSets(row.sets),
      reps: row.reps.trim().slice(0, MAX_REPS_LENGTH) || DEFAULT_SCAN_REPS,
      exerciseType: row.exerciseType,
      impactAreas: parseImpactAreaList(row.impactAreasText),
    })
    resolvedRows.push({ id: row.id, outcome: 'add', reason: null, kind })
  }

  return {
    matchedIds,
    newExercises,
    rows: resolvedRows,
    readyCount: matchedIds.length + newExercises.length,
    needsDecisionCount,
    alreadyPlannedCount,
  }
}
