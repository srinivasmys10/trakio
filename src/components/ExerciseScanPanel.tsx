import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  EXERCISE_TYPES, EXERCISE_TYPE_LABELS,
  type ExerciseLibraryItem, type ExerciseType, type NewExerciseLibraryItem,
} from '../types'
import { toErrorMessage } from '../lib/errors'
import {
  DEFAULT_SCAN_REPS,
  clampScanSets, createScanRows, matchScannedExercise, normalizeExerciseName,
  parseExerciseListText, resolveScanSelection,
  type ResolvedScanSelection, type ScanRow,
} from '../lib/exerciseScan'
import {
  OcrError, recognizeExerciseListImage, validateOcrImage,
} from '../lib/ocr'
import './ExerciseScanPanel.css'

export interface ExerciseScanResult {
  /** How many exercises were added to the day. */
  added: number
  /** How many new library exercises were created. */
  created: number
}

export interface ExerciseScanPanelProps {
  exercises: readonly ExerciseLibraryItem[]
  /** Exercise ids already planned on the target day. */
  existingIds: readonly number[]
  saving?: boolean
  onCreateExercise: (item: NewExerciseLibraryItem) => Promise<ExerciseLibraryItem>
  /** Adds resolved library exercise ids to the day; returns how many were added. */
  onAdd: (exerciseIds: number[]) => Promise<number>
  onCancel: () => void
  onDone: (result: ExerciseScanResult) => void
  /** Notifies the surrounding dialog when submitting so it cannot be closed mid-save. */
  onBusyChange?: (busy: boolean) => void
}

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ')

function sameCachedName(cachedName: string, currentName: string): boolean {
  return normalizeExerciseName(cachedName) === normalizeExerciseName(currentName)
}

export default function ExerciseScanPanel({
  exercises, existingIds, saving = false, onCreateExercise, onAdd, onCancel, onDone, onBusyChange,
}: ExerciseScanPanelProps) {
  const rawId = useId()
  const baseId = rawId.replace(/[^a-zA-Z0-9_-]/g, '')
  const titleId = `${baseId}-title`

  const [phase, setPhase] = useState<'input' | 'review'>('input')
  const [text, setText] = useState('')
  const [rows, setRows] = useState<ScanRow[]>([])
  const [parseWarnings, setParseWarnings] = useState<string[]>([])
  const [inputError, setInputError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [ocrBusy, setOcrBusy] = useState(false)
  const [ocrLabel, setOcrLabel] = useState('')
  const [ocrPercent, setOcrPercent] = useState<number | null>(null)
  const [ocrError, setOcrError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const mountedRef = useRef(true)
  const ocrAbortRef = useRef<AbortController | null>(null)
  const createdRef = useRef(new Map<string, { name: string; id: number }>())

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      ocrAbortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    onBusyChange?.(submitting)
  }, [submitting, onBusyChange])

  useEffect(() => () => {
    onBusyChange?.(false)
  }, [onBusyChange])

  const locked = submitting || saving
  const busy = locked || ocrBusy

  const sortedExercises = useMemo(
    () => [...exercises].sort((a, b) => a.name.localeCompare(b.name)),
    [exercises],
  )
  const resolved = useMemo(() => resolveScanSelection(rows, existingIds), [rows, existingIds])
  const outcomeById = useMemo(
    () => new Map(resolved.rows.map(row => [row.id, row])),
    [resolved],
  )

  const updateRow = (id: string, patch: Partial<ScanRow>) => {
    setRows(prev => prev.map(row => (row.id === id ? { ...row, ...patch } : row)))
  }

  const handleImage = async (file: File | undefined, input: HTMLInputElement) => {
    input.value = ''
    if (!file || busy) return
    setOcrError(null)
    setInputError(null)
    setSubmitError(null)
    setNotice(null)

    const invalid = validateOcrImage(file)
    if (invalid) {
      setOcrError(invalid.message)
      return
    }

    const controller = new AbortController()
    ocrAbortRef.current = controller
    const sourceName = file.name || 'your photo'
    setOcrBusy(true)
    setOcrLabel('Preparing the image…')
    setOcrPercent(0)

    try {
      const extracted = await recognizeExerciseListImage(file, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (controller.signal.aborted) return
          setOcrLabel(progress.label)
          setOcrPercent(Number.isFinite(progress.progress)
            ? Math.round(Math.min(1, Math.max(0, progress.progress)) * 100)
            : null)
        },
      })
      if (controller.signal.aborted) return
      setText(extracted)
      setNotice(`Text extracted from ${sourceName} — check it and edit anything that looks wrong.`)
    } catch (error) {
      if (controller.signal.aborted) {
        if (mountedRef.current) {
          setNotice('Image reading cancelled. You can choose another image or paste the list as text.')
        }
        return
      }
      if (error instanceof OcrError) setOcrError(error.message)
      else setOcrError(toErrorMessage(error, 'Could not read text from that image.'))
    } finally {
      if (ocrAbortRef.current === controller) ocrAbortRef.current = null
      if (mountedRef.current) {
        setOcrBusy(false)
        setOcrLabel('')
        setOcrPercent(null)
      }
    }
  }

  const cancelOcr = () => {
    ocrAbortRef.current?.abort()
  }

  const handleParse = () => {
    if (busy) return
    setInputError(null)
    setSubmitError(null)
    const parsed = parseExerciseListText(text)
    if (parsed.items.length === 0) {
      setInputError(
        parsed.warnings[0] ?? 'No exercises found. Try one exercise per line, like “Bench Press 3x10”.',
      )
      return
    }
    createdRef.current.clear()
    setRows(createScanRows(parsed.items, exercises, `${baseId}-row`))
    setParseWarnings(parsed.warnings)
    setPhase('review')
  }

  const handleRowNameChange = (row: ScanRow, name: string) => {
    const match = matchScannedExercise(name, exercises).match
    updateRow(row.id, { name, matchId: match?.id ?? null })
  }

  const handleMatchChange = (row: ScanRow, value: string) => {
    if (value === 'new') {
      updateRow(row.id, { matchId: null })
      return
    }
    const id = Number(value)
    const exercise = exercises.find(ex => ex.id === id)
    if (!exercise) return
    updateRow(row.id, { matchId: exercise.id, name: exercise.name })
  }

  const countCachedCreated = (selection: ResolvedScanSelection) =>
    selection.newExercises.filter(item => {
      const cached = createdRef.current.get(item.rowId)
      return cached !== undefined && sameCachedName(cached.name, item.name)
    }).length

  const submit = async () => {
    if (locked) return
    setSubmitError(null)
    const selection = resolveScanSelection(rows, existingIds)
    if (selection.readyCount === 0) {
      setSubmitError('Choose at least one exercise to add.')
      return
    }

    setSubmitting(true)
    try {
      const ids = [...selection.matchedIds]
      for (const item of selection.newExercises) {
        const cached = createdRef.current.get(item.rowId)
        if (cached && sameCachedName(cached.name, item.name)) {
          ids.push(cached.id)
          continue
        }
        const created = await onCreateExercise({
          name: item.name,
          description: '',
          exercise_type: item.exerciseType,
          impact_areas: item.impactAreas,
          default_sets: item.sets,
          default_reps: item.reps,
          sort_order: 99,
        })
        createdRef.current.set(item.rowId, { name: item.name, id: created.id })
        ids.push(created.id)
      }

      const added = await onAdd(ids)
      if (added === 0) {
        throw new Error('Nothing was added. Another change may still be saving, so try again.')
      }
      const createdCount = countCachedCreated(selection)
      onDone({ added, created: createdCount })
    } catch (error) {
      const savedNew = countCachedCreated(selection)
      const detail = toErrorMessage(error, 'Could not add the scanned exercises.')
      const note = savedNew > 0
        ? ` ${savedNew} new exercise${savedNew === 1 ? ' was' : 's were'} saved to your library and won’t be created again.`
        : ''
      setSubmitError(`${detail}${note}`)
    } finally {
      setSubmitting(false)
    }
  }

  const statusText = ocrPercent !== null && !ocrLabel.includes('%')
    ? `${ocrLabel} ${ocrPercent}%`
    : ocrLabel

  return (
    <section className="exercise-scan" aria-labelledby={titleId}>
      <header className="es-head">
        <h3 id={titleId} className="es-title">
          <span aria-hidden="true" className="emoji">📷</span> Scan a workout list
        </h3>
        <p className="es-hint">
          Take a photo of a written list or paste text. Photos are read on this device — nothing is uploaded.
          You’ll review every match before anything is added.
        </p>
      </header>

      {phase === 'input' ? (
        <>
          <div className="es-upload-row">
            <label className={cx('es-file-btn', busy && 'is-disabled')}>
              <span aria-hidden="true" className="emoji">📷</span> Take photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="es-file-input"
                disabled={busy}
                onChange={(event) => void handleImage(event.target.files?.[0], event.currentTarget)}
              />
            </label>
            <label className={cx('es-file-btn', busy && 'is-disabled')}>
              <span aria-hidden="true" className="emoji">🖼</span> Choose image
              <input
                type="file"
                accept="image/*"
                className="es-file-input"
                disabled={busy}
                onChange={(event) => void handleImage(event.target.files?.[0], event.currentTarget)}
              />
            </label>
          </div>

          {ocrBusy && (
            <div className="es-status" role="status" aria-live="polite">
              <div className="es-status-row">
                <span>{statusText || 'Reading the image…'}</span>
                <button type="button" className="es-btn es-btn--ghost es-btn--small" onClick={cancelOcr}>
                  Cancel reading
                </button>
              </div>
              <progress max={100} value={ocrPercent ?? undefined} aria-label="Reading image progress" />
            </div>
          )}

          {ocrError && <p className="es-error" role="alert">⚠ {ocrError}</p>}
          {notice && !ocrBusy && !ocrError && <p className="es-note" role="status">{notice}</p>}

          <label className="es-field es-field--full">
            <span>Workout list</span>
            <textarea
              rows={7}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={'One exercise per line, e.g.\nBench Press 3x10\nBarbell Squat 4 x 8\nPlank 3 x 30 sec'}
              disabled={busy}
            />
          </label>
          <p className="es-note">
            You can edit the extracted text before matching. Sets and reps are read when present.
          </p>

          {inputError && <p className="es-error" role="alert">⚠ {inputError}</p>}

          <div className="es-actions">
            <button
              type="button"
              className="es-btn es-btn--primary"
              onClick={handleParse}
              disabled={busy || text.trim().length === 0}
            >
              Review exercises
            </button>
            <button
              type="button"
              className="es-btn es-btn--ghost"
              onClick={onCancel}
              disabled={locked}
            >
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="es-review-head">
            <p className="es-note" role="status">
              Review {rows.length} line{rows.length === 1 ? '' : 's'}. Uncheck anything you don’t want to add.
            </p>
            <button
              type="button"
              className="es-btn es-btn--ghost es-btn--small"
              onClick={() => {
                setPhase('input')
                setSubmitError(null)
                setParseWarnings([])
              }}
              disabled={locked}
            >
              Edit list
            </button>
          </div>

          {parseWarnings.length > 0 && (
            <ul className="es-warnings" aria-label="Lines that were skipped">
              {parseWarnings.map((warning, index) => (
                <li key={`${index}-${warning}`}>⚠ {warning}</li>
              ))}
            </ul>
          )}

          <ul className="es-rows" aria-label="Scanned exercises">
            {rows.map(row => {
              const outcome = outcomeById.get(row.id)
              const reason = outcome?.reason ?? null
              const isAdded = outcome?.outcome === 'add'
              const checkDisabled = busy || reason === 'already-planned' || reason === 'duplicate' || reason === 'empty-name'
              const suggestions = row.matchId === null
                ? matchScannedExercise(row.name, exercises).suggestions.slice(0, 3)
                : []
              const matched = row.matchId !== null
                ? exercises.find(ex => ex.id === row.matchId) ?? null
                : null

              return (
                <li key={row.id} className={cx('es-row', !isAdded && 'es-row--off')}>
                  <div className="es-row-top">
                    <label className="es-row-check">
                      <input
                        type="checkbox"
                        checked={isAdded}
                        disabled={checkDisabled}
                        onChange={() => updateRow(row.id, { include: !row.include })}
                        aria-label={`Include ${row.name.trim() || 'exercise'}`}
                      />
                    </label>

                    <div className="es-row-main">
                      <div className="es-row-fields">
                        <label className="es-field" htmlFor={`${row.id}-name`}>
                          <span>Exercise</span>
                          <input
                            id={`${row.id}-name`}
                            type="text"
                            value={row.name}
                            onChange={(event) => handleRowNameChange(row, event.target.value)}
                            disabled={busy}
                            autoComplete="off"
                          />
                        </label>
                        <label className="es-field" htmlFor={`${row.id}-match`}>
                          <span>Library match</span>
                          <select
                            id={`${row.id}-match`}
                            value={row.matchId === null ? 'new' : String(row.matchId)}
                            onChange={(event) => handleMatchChange(row, event.target.value)}
                            disabled={busy}
                          >
                            <option value="new">
                              {row.name.trim() ? `Create new: ${row.name.trim()}` : 'Create new exercise'}
                            </option>
                            {sortedExercises.map(exercise => (
                              <option key={exercise.id} value={exercise.id}>{exercise.name}</option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="es-row-badges">
                        <span className={cx('es-badge', row.matchId !== null ? 'es-badge--match' : 'es-badge--new')}>
                          {row.matchId !== null ? 'Matched' : 'New exercise'}
                        </span>
                        {reason === 'already-planned' && (
                          <span className="es-badge es-badge--warn">Already on this day</span>
                        )}
                        {reason === 'duplicate' && (
                          <span className="es-badge es-badge--warn">Duplicate — skipped</span>
                        )}
                        {reason === 'empty-name' && (
                          <span className="es-badge es-badge--warn">Needs a name</span>
                        )}
                        {reason === 'excluded' && (
                          <span className="es-badge es-badge--muted">Not added</span>
                        )}
                      </div>

                      {row.matchId === null && suggestions.length > 0 && (
                        <div className="es-suggestions">
                          <span className="es-sublabel">Did you mean</span>
                          <div className="es-chip-row">
                            {suggestions.map(exercise => (
                              <button
                                key={exercise.id}
                                type="button"
                                className="es-chip"
                                onClick={() => handleMatchChange(row, String(exercise.id))}
                                disabled={busy}
                              >
                                {exercise.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {row.matchId === null ? (
                        <div className="es-new-fields">
                          <div className="es-new-grid">
                            <label className="es-field" htmlFor={`${row.id}-sets`}>
                              <span>Sets</span>
                              <input
                                id={`${row.id}-sets`}
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={20}
                                value={row.sets}
                                onChange={(event) => {
                                  const value = Number(event.target.value)
                                  if (Number.isFinite(value) && event.target.value !== '') {
                                    updateRow(row.id, { sets: clampScanSets(value) })
                                  }
                                }}
                                disabled={busy}
                              />
                            </label>
                            <label className="es-field" htmlFor={`${row.id}-reps`}>
                              <span>Reps / duration</span>
                              <input
                                id={`${row.id}-reps`}
                                type="text"
                                value={row.reps}
                                placeholder={DEFAULT_SCAN_REPS}
                                onChange={(event) => updateRow(row.id, { reps: event.target.value })}
                                disabled={busy}
                                autoComplete="off"
                              />
                            </label>
                            <label className="es-field" htmlFor={`${row.id}-type`}>
                              <span>Type</span>
                              <select
                                id={`${row.id}-type`}
                                value={row.exerciseType}
                                onChange={(event) => updateRow(row.id, { exerciseType: event.target.value as ExerciseType })}
                                disabled={busy}
                              >
                                {EXERCISE_TYPES.map(type => (
                                  <option key={type} value={type}>{EXERCISE_TYPE_LABELS[type].label}</option>
                                ))}
                              </select>
                            </label>
                            <label className="es-field es-field--areas" htmlFor={`${row.id}-areas`}>
                              <span>Impact areas</span>
                              <input
                                id={`${row.id}-areas`}
                                type="text"
                                value={row.impactAreasText}
                                placeholder="e.g. chest, triceps"
                                onChange={(event) => updateRow(row.id, { impactAreasText: event.target.value })}
                                disabled={busy}
                                autoComplete="off"
                              />
                            </label>
                          </div>
                          <p className="es-note es-note--small">
                            Will be created in your exercise library with these defaults.
                          </p>
                        </div>
                      ) : matched ? (
                        <p className="es-matched-info">
                          {matched.name} · {EXERCISE_TYPE_LABELS[matched.exercise_type]?.label ?? 'Other'} ·{' '}
                          {matched.default_sets} × {matched.default_reps}
                        </p>
                      ) : null}

                      {row.warnings.length > 0 && (
                        <ul className="es-row-warnings">
                          {row.warnings.map((warning, index) => (
                            <li key={`${index}-${warning}`}>⚠ {warning}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>

          <div className="es-summary" role="status" aria-live="polite">
            <span>
              <b>{resolved.readyCount}</b> ready to add
              {resolved.newExercises.length > 0
                ? ` · ${resolved.newExercises.length} new`
                : ''}
            </span>
            {resolved.alreadyPlannedCount > 0 && (
              <span>{resolved.alreadyPlannedCount} already on this day</span>
            )}
          </div>

          {submitError && <p className="es-error" role="alert">⚠ {submitError}</p>}

          <div className="es-actions">
            <button
              type="button"
              className="es-btn es-btn--primary"
              onClick={() => void submit()}
              disabled={busy || resolved.readyCount === 0}
              data-testid="exercise-scan-add"
            >
              {submitting
                ? 'Adding…'
                : resolved.readyCount === 0
                  ? 'Add exercises'
                  : resolved.newExercises.length > 0
                    ? `Create ${resolved.newExercises.length} new & add ${resolved.readyCount}`
                    : `Add ${resolved.readyCount} exercise${resolved.readyCount === 1 ? '' : 's'}`}
            </button>
            <button
              type="button"
              className="es-btn es-btn--ghost"
              onClick={onCancel}
              disabled={locked}
            >
              Cancel
            </button>
          </div>
        </>
      )}
    </section>
  )
}
