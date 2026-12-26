import { buildRunActivity, validateRunActivity, type RunActivity } from '../activityRecord'
import type { ActivitySource } from '../streamCodec'
import { buildActivityStream, type ActivityStreamV1 } from '../streamCodec'
import { processTrack } from '../trackProcessing'
import type { RawTrace } from '../trackTypes'
import { looksLikeFit, parseFit } from './fitImport'
import { ImportError, type ImportedRun, type ImportFormat } from './importTypes'
import { parseGpx, parseTcx } from './xmlImport'

// ─── File import pipeline (PLAN.md §3.10) ────────────────────────────────────
// bytes → (gunzip) → detect format → parse → Trakio engine → activity + stream.
// Everything here is pure or uses only Web APIs available in browsers, the
// Android WebView and Node 22, so it runs the same in tests.

export const MAX_IMPORT_BYTES = 25 * 1024 * 1024
export { IMPORT_ACCEPT } from './importAccept'

/** Same start within 2 min and similar length: almost certainly the same run from another source. */
const SOFT_START_TOLERANCE_MS = 2 * 60_000

export interface ImportPreview {
  format: ImportFormat
  fileName: string
  activity: RunActivity
  stream: ActivityStreamV1 | null
  /** The watch/app's own distance, when the file has one. */
  fileDistanceM: number | null
  /** Things worth telling the user before they save. */
  messages: string[]
}

export interface ImportOptions {
  id: string
  timezone: string
  nowMs?: number
}

const isGzip = (b: Uint8Array) => b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new ImportError('This browser can’t open .gz files. Unzip the file first.')
  try {
    const transform = new DecompressionStream('gzip')
    const writer = transform.writable.getWriter()
    const writing = writer.write(bytes as Uint8Array<ArrayBuffer>).then(() => writer.close())
    writing.catch(() => { /* surfaced by the reader below */ })
    const reader = transform.readable.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_IMPORT_BYTES) {
        await reader.cancel()
        throw new ImportError('This file is over 25 MB once unzipped, which is too big to import.')
      }
      chunks.push(value)
    }
    await writing
    const out = new Uint8Array(total)
    let offset = 0
    for (const c of chunks) { out.set(c, offset); offset += c.byteLength }
    return out
  } catch (e) {
    if (e instanceof ImportError) throw e
    throw new ImportError('This .gz file is damaged and can’t be unzipped.')
  }
}

function decodeText(bytes: Uint8Array): string {
  // UTF-16 files (rare, some Windows tools) carry a BOM.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  return new TextDecoder('utf-8').decode(bytes)
}

export interface DecodedFile {
  format: ImportFormat
  bytes: Uint8Array
  /** Set for GPX/TCX. */
  text: string | null
}

function skipMarkupDeclaration(text: string, start: number): number {
  let depth = 0
  let quote: string | null = null
  for (let i = start + 2; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '[') depth++
    else if (ch === ']' && depth > 0) depth--
    else if (ch === '>' && depth === 0) return i + 1
  }
  return -1
}

/** Finds the XML root element after any prolog, comments, PIs or DOCTYPE. */
function detectXmlFormat(text: string): ImportFormat | null {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i])) i++
    if (i >= text.length) return null
    if (text.startsWith('<?', i)) {
      const end = text.indexOf('?>', i + 2)
      if (end < 0) return null
      i = end + 2
      continue
    }
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4)
      if (end < 0) return null
      i = end + 3
      continue
    }
    if (text.slice(i, i + 9).toUpperCase() === '<!DOCTYPE') {
      const end = skipMarkupDeclaration(text, i)
      if (end < 0) return null
      i = end
      continue
    }
    if (text[i] !== '<') return null
    const match = /^<([A-Za-z_][\w:.-]*)/.exec(text.slice(i, i + 64))
    if (!match) return null
    const root = match[1]
    const local = root.includes(':') ? root.slice(root.indexOf(':') + 1) : root
    if (local === 'gpx') return 'gpx'
    if (local === 'TrainingCenterDatabase') return 'tcx'
    return null
  }
  return null
}

/** Size checks, gunzip and format detection by content (the extension is only a hint). */
export async function decodeImportFile(fileName: string, input: Uint8Array): Promise<DecodedFile> {
  if (input.byteLength === 0) throw new ImportError('This file is empty.')
  if (input.byteLength > MAX_IMPORT_BYTES) throw new ImportError('This file is over 25 MB, which is too big to import.')
  const bytes = isGzip(input) ? await gunzip(input) : input
  if (looksLikeFit(bytes)) return { format: 'fit', bytes, text: null }
  const text = decodeText(bytes)
  const format = detectXmlFormat(text)
  if (format) return { format, bytes, text }
  if (/\.(zip)$/i.test(fileName)) throw new ImportError('Zip archives aren’t supported. Unzip it and import the GPX, TCX or FIT file inside.')
  throw new ImportError('Trakio can import GPX, TCX and FIT files. This file isn’t one of those.')
}

export async function parseDecodedFile(file: DecodedFile): Promise<ImportedRun> {
  if (file.format === 'fit') return parseFit(file.bytes)
  const text = file.text ?? decodeText(file.bytes)
  return file.format === 'gpx' ? parseGpx(text) : parseTcx(text)
}

/** "file:<sha256 hex>" of the normalised content; null where Web Crypto is unavailable. */
export async function importSourceUid(file: DecodedFile): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return null
  const data = file.text === null
    ? file.bytes
    : new TextEncoder().encode(file.text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim())
  const digest = new Uint8Array(await subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>))
  return `file:${Array.from(digest, b => b.toString(16).padStart(2, '0')).join('')}`
}

const km = (m: number) => `${(m / 1000).toFixed(2)} km`

/** The activity and stream Trakio would save for an imported run (pure). */
export function buildImportedRun(
  run: ImportedRun,
  options: ImportOptions & { sourceUid: string | null; fileName: string; source?: Exclude<ActivitySource, 'phone'> },
): ImportPreview {
  const source = options.source ?? 'file_import'
  const own = source === 'health_connect' ? 'the recording app’s own distance' : 'the file’s own distance'
  const trace: RawTrace = {
    fixes: run.fixes,
    heartRateBpm: run.heartRate,
    cadenceSpm: run.cadence,
    manualPauses: run.manualPauses,
    endMs: run.endMs,
    platform: 'import',
    provider: 'import',
  }
  const processed = processTrack(trace)
  const hasRoute = processed.summary.hasRoute
  if (processed.summary.exceedsLimits) throw new ImportError('Runs longer than 200 km or 24 hours can’t be imported.')
  if (processed.summary.elapsedMs < 1000) throw new ImportError('This file has less than a second of recording in it.')

  const messages: string[] = []
  if (run.note) messages.push(run.note)
  // Without a route Trakio can't measure: trust the file's distance and timer.
  const movingTimeEstimated = !hasRoute && run.timerS === null && run.manualPauses.length === 0
  let activity = buildRunActivity({
    id: options.id,
    startedAtMs: run.startedAtWall,
    timezone: options.timezone,
    processed,
    source,
    sourceUid: options.sourceUid,
    recordingPlatform: null,
    title: run.title,
    notes: run.notes,
    movingTimeEstimated,
    caloriesKcal: run.caloriesKcal,
    nowMs: options.nowMs,
  })
  if (!hasRoute) {
    const distanceM = Math.round(run.totalDistanceM ?? 0)
    const movingS = run.timerS !== null ? Math.min(activity.elapsedS, Math.round(run.timerS)) : activity.movingS
    activity = { ...activity, distanceM, movingS, splits: [] }
    messages.push(run.fixes.length > 0
      ? `The GPS points in this ${source === 'health_connect' ? 'run' : 'file'} are too sparse to draw a route; ${own} was used.`
      : `This run has no GPS route (treadmill or indoor), so ${own} was used.`)
  } else if (run.totalDistanceM !== null) {
    const diff = Math.abs(activity.distanceM - run.totalDistanceM)
    if (diff > Math.max(50, run.totalDistanceM * 0.03)) {
      messages.push(`Your device recorded ${km(run.totalDistanceM)}; Trakio measures ${km(activity.distanceM)} from the GPS points.`)
    }
  }
  if (movingTimeEstimated) messages.push(`The ${source === 'health_connect' ? 'recording' : 'file'} has no pause information, so moving time equals elapsed time.`)
  if (activity.distanceM > 200_000) throw new ImportError('Runs longer than 200 km or 24 hours can’t be imported.')
  const problem = validateRunActivity(activity)
  if (problem) throw new ImportError(problem)

  const hasSensors = run.heartRate.length > 0 || run.cadence.length > 0
  const stream = processed.points.length >= 2 || hasSensors
    ? buildActivityStream(trace, processed, { source, platform: 'import', provider: 'import', movingTimeEstimated })
    : null
  return { format: run.format, fileName: options.fileName, activity, stream, fileDistanceM: run.totalDistanceM, messages }
}

/** The whole pipeline for one picked file. Throws ImportError with a user-facing message. */
export async function prepareImport(fileName: string, bytes: Uint8Array, options: ImportOptions): Promise<ImportPreview> {
  const decoded = await decodeImportFile(fileName, bytes)
  const [run, sourceUid] = await Promise.all([parseDecodedFile(decoded), importSourceUid(decoded)])
  return buildImportedRun(run, { ...options, sourceUid, fileName })
}

// ─── Duplicates ───────────────────────────────────────────────────────────────

export interface ExistingRun {
  id: string
  title: string
  startedAt: string
  distanceM: number
  movingS: number
  sourceUid?: string | null
}

export type DuplicateMatch =
  | { kind: 'same_file'; run: ExistingRun }
  | { kind: 'similar'; run: ExistingRun }

function close(a: number, b: number, relative: number, absolute: number): boolean {
  return Math.abs(a - b) <= Math.max(absolute, Math.max(a, b) * relative)
}

/**
 * The same file imported before (by content hash), or a run from any source
 * that starts within 2 minutes with a similar distance and moving time.
 * Shared with the Health Connect import (M10).
 */
export function findDuplicateRun(activity: RunActivity, existing: readonly ExistingRun[]): DuplicateMatch | null {
  if (activity.sourceUid) {
    const same = existing.find(r => r.sourceUid === activity.sourceUid)
    if (same) return { kind: 'same_file', run: same }
  }
  const start = Date.parse(activity.startedAt)
  if (!Number.isFinite(start)) return null
  for (const r of existing) {
    const t = Date.parse(r.startedAt)
    if (!Number.isFinite(t) || Math.abs(t - start) > SOFT_START_TOLERANCE_MS) continue
    const distanceClose = (activity.distanceM === 0 && r.distanceM === 0) || close(activity.distanceM, r.distanceM, 0.1, 300)
    if (distanceClose && close(activity.movingS, r.movingS, 0.15, 180)) return { kind: 'similar', run: r }
  }
  return null
}
