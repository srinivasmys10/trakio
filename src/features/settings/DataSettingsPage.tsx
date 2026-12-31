import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useToast } from '../../components/toastContext'
import { createDataExport } from '../../lib/dataExport'
import { loadDataExportSnapshot } from '../../lib/dataExportLoader'
import {
  applyDataRestore, parseDataRestore, type RestoreApplyResult, type RestoreMode, type RestorePreview,
} from '../../lib/dataRestore'
import { checkImportSize, MAX_IMPORT_BYTES } from '../../lib/importers'
import { toErrorMessage } from '../../lib/errors'
import { shareFile } from '../../lib/native/shareFile'
import './dataSettings.css'

interface ExportSummary {
  fileName: string
  byteLength: number
  workouts: number
  completions: number
  exercises: number
  splits: number
  measurements: number
  strengthSessions: number
  gymPlaces: number
  warnings: string[]
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export default function DataSettingsPage() {
  const toast = useToast()
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState<ExportSummary | null>(null)
  const [preview, setPreview] = useState<RestorePreview | null>(null)
  const [restoreName, setRestoreName] = useState('')
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [restoreBusy, setRestoreBusy] = useState(false)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [restoreResult, setRestoreResult] = useState<RestoreApplyResult | null>(null)

  const handleRestoreFile = async (file: File | null) => {
    setPreview(null)
    setRestoreResult(null)
    setRestoreError(null)
    setConfirmReplace(false)
    setRestoreName(file?.name ?? '')
    if (!file) return
    if (file.size > MAX_IMPORT_BYTES) {
      setRestoreError('That file is larger than 10 MB.')
      return
    }
    try {
      const text = await file.text()
      const sizeError = checkImportSize(text)
      if (sizeError) { setRestoreError(sizeError); return }
      const parsed = parseDataRestore(text, file.name)
      if (!parsed.ok) { setRestoreError(parsed.error); return }
      setPreview(parsed.preview)
    } catch {
      setRestoreError('That file couldn’t be read.')
    }
  }

  const runRestore = async (mode: RestoreMode) => {
    if (!preview) return
    if (mode === 'replace' && !confirmReplace) {
      setRestoreError('Tick the confirmation box before replacing existing data.')
      return
    }
    setRestoreBusy(true)
    setRestoreError(null)
    try {
      const result = await applyDataRestore(preview, { mode, confirmReplace: mode === 'replace' ? confirmReplace : undefined })
      setRestoreResult(result)
      setPreview(null)
      setConfirmReplace(false)
      toast({
        title: mode === 'replace' ? 'Backup restored' : 'Backup merged',
        description: `${result.imported.strengthSessions} workouts · ${result.imported.workoutPlans} planned entries restored${result.failed ? ` · ${result.failed} failed` : ''}.`,
        tone: result.failed ? 'info' : 'success',
      })
    } catch (e: unknown) {
      const message = toErrorMessage(e, 'Could not restore that backup. Please try again.')
      setRestoreError(message)
      toast({ title: 'Restore failed', description: message, tone: 'error' })
    } finally {
      setRestoreBusy(false)
    }
  }

  const handleExport = async () => {
    setBusy(true)
    setError(null)
    setSummary(null)
    try {
      const snapshot = await loadDataExportSnapshot()
      const result = createDataExport(snapshot, {
        appVersion: __APP_VERSION__,
        exportedAt: new Date(),
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      const delivery = await shareFile(
        { fileName: result.fileName, mime: 'application/json', data: result.json },
        'Trakio data export',
      )
      setSummary({
        fileName: result.fileName,
        byteLength: result.byteLength,
        workouts: snapshot.workoutPlans.length,
        completions: snapshot.dayCompletions.length,
        exercises: snapshot.exerciseLibraryOwned.length,
        splits: snapshot.savedWeekSplits.length,
        measurements: result.document.data.bodyMeasurements?.length ?? 0,
        strengthSessions: result.document.data.strengthSessions?.length ?? 0,
        gymPlaces: result.document.data.gymPlaces?.length ?? 0,
        warnings: result.warnings,
      })
      if (delivery === 'cancelled') {
        toast({ title: 'Export cancelled', description: 'No file was shared or downloaded.', tone: 'info' })
      } else if (delivery === 'shared') {
        toast({ title: 'Export ready to share', description: 'Your data file was created on this device.', tone: 'success' })
      } else {
        toast({ title: 'Export downloaded', description: result.fileName, tone: 'success' })
      }
    } catch (e: unknown) {
      const message = toErrorMessage(e, 'Could not create your export. Please try again.')
      setError(message)
      toast({ title: 'Export failed', description: message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="data-page">
      <Link to="/workout" className="data-back">
        <Icon name="arrow-left" size={17} /> Back to planner
      </Link>

      <section className="data-hero" aria-labelledby={titleId}>
        <p className="data-kicker">Your data, on your device</p>
        <h2 id={titleId} className="data-title">Export my data</h2>
        <p className="data-lede">
          Create a readable JSON backup of your training setup. Nothing is uploaded — the file is made on this device
          and only goes wherever you choose to share or download it.
        </p>
      </section>

      <div className="data-grid">
        <section className="data-card" aria-labelledby={`${titleId}-scope`}>
          <h3 id={`${titleId}-scope`} className="data-card-title">What’s included</h3>
          <ul className="data-list">
            <li><Icon name="user" size={16} /> Profile preferences, username and week split</li>
            <li><Icon name="calendar" size={16} /> Workout plans and day completions</li>
            <li><Icon name="workout" size={16} /> Exercises you created in the shared library</li>
            <li><Icon name="plans" size={16} /> Saved week splits</li>
            <li><Icon name="modes" size={16} /> Saved mode data, when present</li>
            <li><Icon name="target" size={16} /> Body measurements, when present</li>
            <li><Icon name="workout" size={16} /> Strength workout history (exercises, sets, RPE), when present</li>
            <li><Icon name="map" size={16} /> Gym places and equipment profiles, when present</li>
          </ul>
          <p className="data-note">
            Run routes and full streams stay with the existing GPX/TCX run export. Account tokens and private
            identifiers are never included. Restore this file below; workout imports from Hevy or Strong live
            under Workouts → Import.
          </p>
          <Link to="/strength/import" className="data-btn data-btn--link">
            <Icon name="download" size={17} /> Import Hevy or Strong CSV
          </Link>
        </section>

        <section className="data-card data-card--action" aria-labelledby={`${titleId}-action`}>
          <h3 id={`${titleId}-action`} className="data-card-title">Create export</h3>
          <div className="data-warning" role="note">
            <Icon name="info" size={17} />
            <span>This file contains your training data. Keep it somewhere you control.</span>
          </div>
          <button
            type="button"
            className="data-btn"
            onClick={() => void handleExport()}
            disabled={busy}
          >
            <Icon name={busy ? 'refresh' : 'download'} size={18} />
            {busy ? 'Preparing your export…' : 'Export my data'}
          </button>
          {error && (
            <div role="alert" className="data-error">
              <Icon name="alert" size={16} /> {error}
            </div>
          )}
          {summary && (
            <div className="data-result" role="status">
              <p className="data-result-file"><Icon name="check" size={16} /> {summary.fileName}</p>
              <p className="data-result-meta">
                {formatSize(summary.byteLength)} · {summary.workouts} planned exercises · {summary.completions} completed days · {summary.exercises} library entries · {summary.splits} saved splits · {summary.measurements} measurements · {summary.strengthSessions} strength workouts · {summary.gymPlaces} gym places
              </p>
              {summary.warnings.map(warning => (
                <p key={warning} className="data-warning-text">{warning}</p>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="data-grid">
        <section className="data-card" aria-labelledby={`${titleId}-restore`}>
          <h3 id={`${titleId}-restore`} className="data-card-title">Restore from backup</h3>
          <p className="data-note">
            Choose a Trakio JSON export. Merge keeps your current data and only adds missing entries; replace
            removes your existing planner, measurements, splits, saved mode data, strength workouts and gym places first.
            Your file stays on this device.
          </p>
          <label htmlFor={`${titleId}-restore-file`} className="data-label">Backup file</label>
          <input
            id={`${titleId}-restore-file`}
            type="file"
            accept=".json,application/json"
            onChange={event => { void handleRestoreFile(event.target.files?.[0] ?? null) }}
          />
          {restoreName && <p className="data-note">Selected: {restoreName}</p>}
          {restoreError && (
            <div role="alert" className="data-error">
              <Icon name="alert" size={16} /> {restoreError}
            </div>
          )}
        </section>

        {preview && (
          <section className="data-card data-card--action" aria-labelledby={`${titleId}-preview`}>
            <h3 id={`${titleId}-preview`} className="data-card-title">Preview</h3>
            <p className="data-result-meta">
              {preview.counts.strengthSessions} strength workouts · {preview.counts.bodyMeasurements} measurements · {preview.counts.gymPlaces} gym places · {preview.counts.workoutPlans} planned entries · {preview.counts.dayCompletions} completed days · {preview.counts.exercises} exercises · {preview.counts.savedSplits} saved splits · {preview.counts.modeState} mode states
            </p>
            {preview.warnings.map(warning => <p key={warning} className="data-warning-text">{warning}</p>)}
            <div className="data-restore-actions">
              <button type="button" className="data-btn" disabled={restoreBusy} onClick={() => void runRestore('merge')}>
                <Icon name={restoreBusy ? 'refresh' : 'check'} size={18} /> {restoreBusy ? 'Restoring…' : 'Merge into my data'}
              </button>
            </div>
            <label className="data-check">
              <input type="checkbox" checked={confirmReplace} onChange={event => setConfirmReplace(event.target.checked)} disabled={restoreBusy} />
              <span>I understand replacing removes my current plans, measurements, splits, saved mode data, strength workouts and gym places first.</span>
            </label>
            <button type="button" className="data-btn data-btn--danger" disabled={restoreBusy || !confirmReplace} onClick={() => void runRestore('replace')}>
              <Icon name="trash" size={18} /> Replace existing data
            </button>
          </section>
        )}

        {restoreResult && (
          <section className="data-card" aria-labelledby={`${titleId}-done`}>
            <h3 id={`${titleId}-done`} className="data-card-title">Restore report</h3>
            <p role="status" className="data-result-meta">
              Restored {restoreResult.imported.strengthSessions} workouts, {restoreResult.imported.bodyMeasurements} measurements, {restoreResult.imported.gymPlaces} gym places, {restoreResult.imported.workoutPlans} planned entries, {restoreResult.imported.dayCompletions} completed days, {restoreResult.imported.exercises} exercises, {restoreResult.imported.savedSplits} splits, {restoreResult.imported.modeState} mode states.
              {restoreResult.failed > 0 ? ` ${restoreResult.failed} failed.` : ''}
            </p>
            {restoreResult.errors.map(item => <p key={item} className="data-error" role="alert">{item}</p>)}
            {restoreResult.warnings.map(item => <p key={item} className="data-warning-text">{item}</p>)}
          </section>
        )}
      </div>
    </div>
  )
}
