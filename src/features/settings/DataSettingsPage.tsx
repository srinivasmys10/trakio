import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../../components/Icon'
import { useToast } from '../../components/toastContext'
import { createDataExport } from '../../lib/dataExport'
import { loadDataExportSnapshot } from '../../lib/dataExportLoader'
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
          </ul>
          <p className="data-note">
            Run routes and full streams stay with the existing GPX/TCX run export. Account tokens and private
            identifiers are never included. Restore/import is coming in a later update.
          </p>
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
                {formatSize(summary.byteLength)} · {summary.workouts} planned exercises · {summary.completions} completed days · {summary.exercises} library entries · {summary.splits} saved splits · {summary.measurements} measurements · {summary.strengthSessions} strength workouts
              </p>
              {summary.warnings.map(warning => (
                <p key={warning} className="data-warning-text">{warning}</p>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
