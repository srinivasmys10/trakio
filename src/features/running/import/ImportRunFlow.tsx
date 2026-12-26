import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../../hooks/useAuth'
import { useToast } from '../../../components/toastContext'
import { toErrorMessage } from '../../../lib/errors'
import { loadRunActivityIndex, saveRunActivity } from '../../../lib/runActivities'
import { deviceTimezone, MAX_TITLE_LENGTH } from '../../../lib/running/activityRecord'
import { ImportError } from '../../../lib/running/files/importTypes'
import { findDuplicateRun, prepareImport, type DuplicateMatch, type ImportPreview } from '../../../lib/running/files/importRun'
import { newRecordingId } from '../record/browserDeps'
import { DetailDialog } from '../detail/RunDetailDialogs'
import { formatRunDateTime, summaryMetrics } from '../detail/runDetailModel'
import { loadRunning } from '../runningStore'
import { duplicateNotice, formatName, importedSummary } from './importModel'
import '../detail/runDetail.css'

// ─── Import flow: read → preview → save (milestone M7, lazy-loaded) ─────────
// Parsing happens on the device. The preview shows what Trakio will save,
// warns about duplicates, then saves through the same path as a recorded run.

type State =
  | { status: 'reading'; fileName: string }
  | { status: 'error'; fileName: string; message: string }
  | { status: 'preview'; preview: ImportPreview; duplicate: DuplicateMatch | null }

export default function ImportRunFlow({ file, onClose, onChooseAnother }: {
  file: File
  onClose: () => void
  onChooseAnother: () => void
}) {
  const { user } = useAuth()
  const owner = user?.id ?? 'signed-out'
  const navigate = useNavigate()
  const toast = useToast()
  const [state, setState] = useState<State>({ status: 'reading', fileName: file.name })
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const close = onClose

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const preview = await prepareImport(file.name, bytes, { id: newRecordingId(), timezone: deviceTimezone() })
        let duplicate: DuplicateMatch | null = null
        try {
          duplicate = findDuplicateRun(preview.activity, await loadRunActivityIndex())
        } catch {
          /* offline without a cached list: the server still refuses the same file twice */
        }
        if (cancelled) return
        setTitle(preview.activity.title)
        setState({ status: 'preview', preview, duplicate })
      } catch (e) {
        if (cancelled) return
        const message = e instanceof ImportError ? e.message : toErrorMessage(e, 'This file couldn’t be read.')
        setState({ status: 'error', fileName: file.name, message })
      }
    })()
    return () => { cancelled = true }
  }, [file])

  const save = async () => {
    if (state.status !== 'preview') return
    setSaving(true)
    setSaveError(null)
    try {
      const trimmed = title.trim()
      const activity = await saveRunActivity({
        activity: { ...state.preview.activity, title: trimmed || state.preview.activity.title },
        stream: state.preview.stream,
      })
      void loadRunning(owner, true)
      toast({ title: 'Run imported', description: importedSummary(activity), tone: 'success' })
      close()
      navigate(`/runs/${encodeURIComponent(activity.id)}`)
    } catch (e) {
      setSaveError(toErrorMessage(e, 'Could not save the run. Please try again.'))
      setSaving(false)
    }
  }

  if (state.status === 'reading') {
    return <p className="rd-sr-only" role="status" aria-live="polite">Reading {state.fileName}…</p>
  }

  return (
    <>
      {state.status === 'error' ? (
        <DetailDialog
          title="Couldn’t import that file"
          description={state.fileName}
          onClose={close}
          footer={(
            <>
              <button type="button" className="rd-btn rd-btn--ghost" onClick={close}>Close</button>
              <button type="button" className="rd-btn" onClick={onChooseAnother}>Choose another file</button>
            </>
          )}
        >
          <p role="alert" className="rd-note" style={{ margin: 0 }}>{state.message}</p>
        </DetailDialog>
      ) : null}

      {state.status === 'preview' ? (() => {
        const { preview, duplicate } = state
        const a = preview.activity
        const notice = duplicateNotice(duplicate)
        return (
          <DetailDialog
            title="Import this run?"
            description={`${formatName(preview.format)} file · ${formatRunDateTime(a.startedAt, a.timezone)}`}
            onClose={close}
            footer={(
              <>
                <button type="button" className="rd-btn rd-btn--ghost" onClick={close}>Cancel</button>
                {notice?.blocksSave && duplicate ? (
                  <button type="button" className="rd-btn" onClick={() => { close(); navigate(`/runs/${encodeURIComponent(duplicate.run.id)}`) }}>Open it</button>
                ) : (
                  <button type="button" className="rd-btn" disabled={saving} onClick={() => { void save() }}>
                    {saving ? 'Saving…' : notice ? 'Import anyway' : 'Import run'}
                  </button>
                )}
              </>
            )}
          >
            <div className="rd-form">
              <label className="rd-field">
                <span>Title</span>
                <input type="text" value={title} maxLength={MAX_TITLE_LENGTH} onChange={e => setTitle(e.target.value)} autoComplete="off" />
              </label>
            </div>
            <dl className="rd-metrics" style={{ marginTop: 12 }}>
              {summaryMetrics(a).map(m => (
                <div key={m.id} className={`rd-metric rd-metric--${m.id}`}>
                  <dt>{m.label}</dt>
                  <dd>{m.value}</dd>
                </div>
              ))}
            </dl>
            <ul className="rd-import-list">
              <li>{a.hasRoute ? 'GPS route included.' : 'No GPS route.'}</li>
              {a.splits.length > 0 ? <li>{a.splits.length} split{a.splits.length === 1 ? '' : 's'}.</li> : null}
              {preview.messages.map(m => <li key={m}>{m}</li>)}
            </ul>
            {notice ? <p className="rd-import-warn" role="status">{notice.text}</p> : null}
            {saveError ? <p role="alert" className="rd-form__error" style={{ marginTop: 10 }}>{saveError}</p> : null}
          </DetailDialog>
        )
      })() : null}
    </>
  )
}
