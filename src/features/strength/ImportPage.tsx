import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import {
  IMPORT_FORMAT_LABELS, parseWorkoutImport, readImportFile, type ImportedSession, type ImportFormat,
} from '../../lib/importers'
import { loadExerciseLibrary, addExercise } from '../../lib/exerciseLibrary'
import { isBrowserOffline } from '../../lib/offline/readCache'
import { toErrorMessage } from '../../lib/errors'
import {
  buildImportedSessions, defaultImportChoices, saveImportedSessions, suggestImportExerciseMapping,
  type ImportExerciseChoice, type ImportExerciseSuggestion, type ImportSaveReport,
} from '../../lib/strengthImport'
import type { ExerciseLibraryItem } from '../../types'
import './strength.css'

type ParsedImport = Extract<ReturnType<typeof parseWorkoutImport>, { ok: true }>

function countSets(sessions: readonly ImportedSession[]): number {
  return sessions.reduce((sum, session) => sum + session.exercises.reduce((n, exercise) => n + exercise.sets.length, 0), 0)
}

export default function ImportPage() {
  const id = useId()
  const fileRef = useRef<HTMLInputElement>(null)
  const [library, setLibrary] = useState<ExerciseLibraryItem[]>([])
  const [loadingLibrary, setLoadingLibrary] = useState(true)
  const [parsed, setParsed] = useState<ParsedImport | null>(null)
  const [fileName, setFileName] = useState('')
  const [choices, setChoices] = useState<Record<string, ImportExerciseChoice>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<ImportSaveReport | null>(null)
  const [builtSkipped, setBuiltSkipped] = useState<{ name: string; reason: string }[]>([])

  useEffect(() => {
    let cancelled = false
    void loadExerciseLibrary()
      .then(items => { if (!cancelled) setLibrary(items) })
      .catch(e => { if (!cancelled) setError(toErrorMessage(e, 'Could not load your exercise library.')) })
      .finally(() => { if (!cancelled) setLoadingLibrary(false) })
    return () => { cancelled = true }
  }, [])

  const suggestions: ImportExerciseSuggestion[] = useMemo(
    () => (parsed ? suggestImportExerciseMapping(parsed.sessions, library) : []),
    [parsed, library],
  )
  const libraryById = useMemo(() => new Map(library.map(item => [item.id, item])), [library])
  const unmatched = suggestions.filter(suggestion => !suggestion.exactMatch)

  const resetParsing = () => {
    setParsed(null)
    setChoices({})
    setReport(null)
    setBuiltSkipped([])
    setError('')
    setFileName('')
  }

  const handleFile = async (file: File | null) => {
    resetParsing()
    if (!file) return
    setFileName(file.name)
    const read = await readImportFile(file)
    if (!read.ok) { setError(read.error); return }
    const result = parseWorkoutImport(read.text)
    if (!result.ok) { setError(result.error); return }
    setParsed(result)
    setChoices(defaultImportChoices(result.sessions, library))
  }

  const updateChoice = (suggestion: ImportExerciseSuggestion, action: 'existing' | 'new', value: string) => {
    setChoices(current => {
      if (action === 'existing') {
        const exercise = libraryById.get(Number(value))
        return {
          ...current,
          [suggestion.key]: {
            key: suggestion.key,
            action: 'existing',
            exerciseId: exercise?.id,
            exerciseName: exercise?.name,
          },
        }
      }
      return {
        ...current,
        [suggestion.key]: { key: suggestion.key, action: 'new', exerciseName: value },
      }
    })
  }

  const save = async () => {
    if (!parsed) return
    setError('')
    setReport(null)
    setBuiltSkipped([])
    setBusy(true)
    try {
      if (isBrowserOffline()) {
        throw new Error('Connect to the internet to import workouts. Your file is only read on this device.')
      }
      const resolved: Record<string, ImportExerciseChoice> = { ...choices }
      const created: Record<string, { id: number; name: string }> = {}
      for (const suggestion of suggestions) {
        const choice = resolved[suggestion.key]
        if (!choice) {
          throw new Error(`Choose an exercise for “${suggestion.sourceName}”.`)
        }
        if (choice.action === 'new') {
          const name = (choice.exerciseName ?? suggestion.sourceName).trim()
          if (!name) throw new Error(`Enter a name for “${suggestion.sourceName}”.`)
          const item = await addExercise({
            name,
            description: '',
            exercise_type: 'other',
            impact_areas: [],
            default_sets: 3,
            default_reps: '10',
            sort_order: 0,
          })
          created[suggestion.key] = { id: item.id, name: item.name }
        } else if (choice.exerciseId === undefined) {
          throw new Error(`Choose an exercise for “${suggestion.sourceName}”.`)
        }
      }
      const built = buildImportedSessions(parsed.sessions, { choices: resolved, created })
      setBuiltSkipped(built.skipped.map(item => ({ name: item.name, reason: item.reason })))
      if (built.sessions.length === 0) {
        setError('No workouts could be prepared from this file.')
        return
      }
      const saved = await saveImportedSessions(built.sessions)
      setReport(saved)
    } catch (e: unknown) {
      setError(toErrorMessage(e, 'Could not import that file. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="strength-page">
      <Link to="/workout?tab=strength" className="strength-back"><Icon name="arrow-left" size={17} /> Back to workouts</Link>
      <section className="strength-hero">
        <div>
          <p className="strength-kicker">Bring your history</p>
          <h1 className="strength-title">Import workouts</h1>
          <p className="strength-lede">
            Import a Hevy or Strong CSV export. The file is read on this device and never uploaded;
            you review every workout before anything is saved. Re-importing the same file skips workouts already imported.
          </p>
        </div>
      </section>

      <section className="strength-card" aria-labelledby={`${id}-file`}>
        <h2 id={`${id}-file`} className="strength-card-title">Choose a file</h2>
        <p className="strength-muted">CSV only, up to 10 MB. Trakio JSON backups are restored from Settings → Data.</p>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          aria-label="Workout CSV file"
          onChange={event => { void handleFile(event.target.files?.[0] ?? null) }}
        />
        {fileName && <p className="strength-muted">Selected: {fileName}</p>}
        {loadingLibrary && <p className="strength-muted" role="status">Loading your exercise library…</p>}
        {error && <p className="strength-error" role="alert"><Icon name="alert" size={15} /> {error}</p>}
      </section>

      {parsed && (
        <>
          <section className="strength-card" aria-labelledby={`${id}-preview`}>
            <h2 id={`${id}-preview`} className="strength-card-title">Preview</h2>
            <p className="strength-muted">
              {IMPORT_FORMAT_LABELS[parsed.format as ImportFormat]} · {parsed.sessions.length} workout{parsed.sessions.length === 1 ? '' : 's'} · {countSets(parsed.sessions)} sets
              {parsed.skippedRows > 0 ? ` · ${parsed.skippedRows} row${parsed.skippedRows === 1 ? '' : 's'} skipped` : ''}
            </p>
            {parsed.warnings.map(warning => <p key={warning} className="strength-muted">· {warning}</p>)}
            <ul className="strength-import-list">
              {parsed.sessions.map(session => (
                <li key={session.sourceKey}>
                  <strong>{session.name}</strong> · {session.localDate} · {session.exercises.length} exercise{session.exercises.length === 1 ? '' : 's'}
                  <ul>
                    {session.exercises.map(exercise => (
                      <li key={`${session.sourceKey}-${exercise.position}`}>
                        {exercise.sourceName}: {exercise.sets.map(set => (
                          [set.weightKg !== null ? `${set.weightKg} kg` : null, set.reps !== null ? `× ${set.reps}` : null, set.setKind !== 'working' ? set.setKind : null]
                            .filter(Boolean).join(' ')
                        )).join(' · ')}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>

          <section className="strength-card" aria-labelledby={`${id}-mapping`}>
            <h2 id={`${id}-mapping`} className="strength-card-title">Exercise matching</h2>
            <p className="strength-muted">
              {suggestions.length - unmatched.length} of {suggestions.length} exercise names matched automatically.
              Review unmatched names and choose an existing exercise or create a new one.
            </p>
            <div className="strength-import-mapping">
              {suggestions.map(suggestion => {
                const choice = choices[suggestion.key]
                return (
                  <div key={suggestion.key} className="strength-import-map-row">
                    <div>
                      <strong>{suggestion.sourceName}</strong>
                      <span className="strength-muted"> · {suggestion.setCount} set{suggestion.setCount === 1 ? '' : 's'}</span>
                      {suggestion.exactMatch && <span className="strength-tag">Matched</span>}
                    </div>
                    <div className="strength-inline-actions">
                      <select
                        aria-label={`Map ${suggestion.sourceName}`}
                        value={choice?.action === 'existing' ? String(choice.exerciseId ?? '') : '__new__'}
                        onChange={event => updateChoice(suggestion, event.target.value === '__new__' ? 'new' : 'existing', event.target.value === '__new__' ? suggestion.sourceName : event.target.value)}
                        disabled={busy}
                      >
                        <option value="__new__">Create new exercise</option>
                        {suggestion.suggestions.map(ex => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
                        {suggestion.exactMatch && !suggestion.suggestions.some(ex => ex.id === suggestion.exactMatch?.id) && (
                          <option value={suggestion.exactMatch.id}>{suggestion.exactMatch.name}</option>
                        )}
                        {choice?.action === 'existing' && choice.exerciseId !== undefined && !suggestion.suggestions.some(ex => ex.id === choice.exerciseId) && suggestion.exactMatch?.id !== choice.exerciseId && (
                          <option value={choice.exerciseId}>{choice.exerciseName ?? libraryById.get(choice.exerciseId)?.name ?? 'Selected'}</option>
                        )}
                      </select>
                      {choice?.action === 'new' && (
                        <input
                          aria-label={`New exercise name for ${suggestion.sourceName}`}
                          value={choice.exerciseName ?? suggestion.sourceName}
                          onChange={event => updateChoice(suggestion, 'new', event.target.value)}
                          maxLength={120}
                          disabled={busy}
                        />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="strength-inline-actions">
              <button type="button" className="strength-primary-btn" onClick={() => void save()} disabled={busy || loadingLibrary || suggestions.length === 0}>
                <Icon name={busy ? 'refresh' : 'download'} size={16} /> {busy ? 'Importing…' : `Import ${parsed.sessions.length} workout${parsed.sessions.length === 1 ? '' : 's'}`}
              </button>
              <Link to="/workout?tab=strength" className="strength-secondary-btn">Cancel</Link>
            </div>
          </section>
        </>
      )}

      {(report || builtSkipped.length > 0) && (
        <section className="strength-card" aria-labelledby={`${id}-report`}>
          <h2 id={`${id}-report`} className="strength-card-title">Import report</h2>
          {report && (
            <p role="status">
              {report.imported} imported · {report.skipped} skipped · {report.failed} failed
            </p>
          )}
          {builtSkipped.map(item => (
            <p key={`${item.name}-${item.reason}`} className="strength-error" role="alert">{item.name}: {item.reason}</p>
          ))}
          {report?.sessions.map(session => (
            <p key={session.sourceKey} className="strength-muted">
              {session.name} ({session.localDate}) — {session.status}{session.reason ? `: ${session.reason}` : ''}
            </p>
          ))}
          {report && report.imported > 0 && (
            <Link to="/workout?tab=strength" className="strength-primary-btn">View workouts</Link>
          )}
        </section>
      )}
    </div>
  )
}
