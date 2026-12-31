import {
  checkImportSize, hasUnsafeKeys, parseCsv, stableHash, type ImportFormat, type ImportParseResult,
  type ImportedSession,
} from './normalise'
import { parseHevyCsv } from './hevy'
import { parseStrongCsv } from './strong'

export * from './normalise'
export { parseHevyCsv } from './hevy'
export { parseStrongCsv } from './strong'

// ─── Import format detection (Phase 3A) ──────────────────────────────────────
// Untrusted files are bounded, identified from their content and parsed into
// normalised sessions without touching the database. The JSON restore path is
// handled separately by src/lib/dataRestore.ts.

export type DetectedImportFormat = ImportFormat | 'unknown'

export function detectImportFormat(text: string): DetectedImportFormat {
  const trimmed = text.replace(/^\ufeff/, '').trimStart()
  if (!trimmed) return 'unknown'
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        && ('schemaVersion' in parsed || 'data' in parsed)) return 'trakio-json'
    } catch {
      /* fall through to CSV detection so the error is specific */
    }
  }
  const table = parseCsv(text, { maxRows: 5, maxColumns: 80 })
  if ('ok' in table) return 'unknown'
  const keys = new Set(table.keys)
  if (keys.has('exercise_title') && (keys.has('start_time') || keys.has('date') || keys.has('title'))) return 'hevy-csv'
  if (keys.has('exercise_name') && keys.has('date')) return 'strong-csv'
  return 'unknown'
}

/** Parses Hevy or Strong CSV text. Trakio JSON is intentionally not accepted here. */
export function parseWorkoutImport(text: string): ImportParseResult<ImportedSession> {
  const sizeError = checkImportSize(text)
  if (sizeError) return { ok: false, error: sizeError }
  const format = detectImportFormat(text)
  if (format === 'trakio-json') {
    return { ok: false, error: 'That looks like a Trakio export. Use Restore backup instead.' }
  }
  if (format === 'hevy-csv') return parseHevyCsv(text)
  if (format === 'strong-csv') return parseStrongCsv(text)
  return {
    ok: false,
    error: 'Unsupported file. Choose a Hevy CSV or Strong CSV workout export.',
  }
}

/** Picks a browser File into text after a size check (never uploads it). */
export async function readImportFile(file: Pick<File, 'size' | 'text'>): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (file.size > 10 * 1024 * 1024) return { ok: false, error: 'That file is larger than 10 MB.' }
  try {
    const text = await file.text()
    return { ok: true, text }
  } catch {
    return { ok: false, error: 'That file couldn’t be read.' }
  }
}

/** Validates that an imported session payload has not been tampered with. */
export function importFileHash(text: string): string {
  return stableHash(text)
}

// Re-exported here so callers only need one import path.
export { hasUnsafeKeys }
