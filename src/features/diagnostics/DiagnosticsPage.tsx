import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../../components/toastContext'
import Icon from '../../components/Icon'
import { toErrorMessage } from '../../lib/errors'
import { TrakioRunRecorder, nativeRecorderPlatform, type DiagnosticsState } from '../../lib/native/runRecorder'
import { shareNativeFile } from '../../lib/native/shareFile'
import { DetailDialog } from '../running/detail/RunDetailDialogs'
import { diagnosticsUnavailableMessage, sessionLabel } from './diagnosticsModel'
import '../running/detail/runDetail.css'
import '../running/record/record.css'

// ─── /diagnostics — M6 field-test mode (Android) ─────────────────────────────
// For field testing (docs/m6-field-testing.md), not for everyday use. Opened
// by tapping "Before you start" on the record screen seven times. While
// field-test mode is on, each recording's raw GPS fixes, barometer and event
// log are kept on the phone (newest 20) and can be shared as one JSONL file
// for the trace tools. The files contain exact locations.

export default function DiagnosticsPage() {
  const navigate = useNavigate()
  const toast = useToast()
  const platform = nativeRecorderPlatform()
  const android = platform === 'android'
  const unavailableMessage = diagnosticsUnavailableMessage(platform ?? 'web')
  const [state, setState] = useState<DiagnosticsState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      setState(await TrakioRunRecorder.getDiagnostics())
    } catch (e) {
      setLoadError(toErrorMessage(e, 'Update the app and try again.'))
    }
  }, [])

  useEffect(() => { if (android) void load() }, [android, load])

  const update = async (change: { fieldTestMode?: boolean; batchScreenOff?: boolean; deleteKept?: boolean }) => {
    try {
      setState(await TrakioRunRecorder.setDiagnostics(change))
    } catch (e) {
      toast({ title: 'Could not change that setting', description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
    }
  }

  const share = async (sessionId: string) => {
    setBusy(sessionId)
    try {
      const file = await TrakioRunRecorder.exportDiagnostics({ sessionId })
      await shareNativeFile(file.uri, file.fileName)
    } catch (e) {
      toast({ title: 'Could not export that run', description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const back = () => navigate('/record', { replace: true })

  return (
    <div className="rd-page">
      <header className="rd-header">
        <button type="button" className="rd-back" onClick={back} aria-label="Back">
          <Icon name="arrow-left" size={20} />
        </button>
        <div className="rd-header__text">
          <h1 className="rd-title">Field-test diagnostics</h1>
          <p className="rd-subtitle">For testing GPS accuracy and reliability</p>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="rd-main">
        {!android ? (
          <section className="rd-card">
            <p className="rd-note">{unavailableMessage}</p>
          </section>
        ) : state === null ? (
          loadError ? (
            <section className="rd-card">
              <h2 className="rd-h2">Couldn’t load diagnostics</h2>
              <p role="alert" className="rd-note">{loadError}</p>
              <div className="rd-actions">
                <button type="button" className="rd-btn" onClick={() => { void load() }}>Try again</button>
              </div>
            </section>
          ) : (
            <p className="rd-note" role="status">Loading…</p>
          )
        ) : (
          <>
            <section className="rd-card" aria-labelledby="dg-mode">
              <h2 id="dg-mode" className="rd-h2">Field-test mode</h2>
              <label className="rec-toggle">
                <input type="checkbox" checked={state.fieldTestMode} onChange={e => { void update({ fieldTestMode: e.target.checked }) }} />
                <span>Keep raw recordings for export</span>
              </label>
              <p className="rd-note">While on, every recording’s GPS fixes, barometer readings and event log (screen, battery, Location switch…) stay on this phone after the run, newest 20. They include your exact route.</p>
              <label className="rec-toggle">
                <input
                  type="checkbox"
                  checked={state.batchScreenOff}
                  disabled={!state.fieldTestMode}
                  onChange={e => { void update({ batchScreenOff: e.target.checked }) }}
                />
                <span>Experiment: batch GPS while the screen is off</span>
              </label>
              <p className="rd-note">Lets Android deliver fixes up to 5 s late to save battery (test B2). Leave off unless you’re running that test.</p>
              {state.device ? (
                <p className="rd-note">{state.device.manufacturer} {state.device.model} · Android {state.device.androidRelease} (API {state.device.sdkInt})</p>
              ) : null}
            </section>

            <section className="rd-card" aria-labelledby="dg-runs">
              <h2 id="dg-runs" className="rd-h2">Kept recordings</h2>
              {state.sessions.length === 0 ? (
                <p className="rd-note">{state.fieldTestMode ? 'Record a run; it appears here once it’s saved or discarded.' : 'Turn on field-test mode, then record a run.'}</p>
              ) : (
                <ul className="dg-list">
                  {state.sessions.map(s => (
                    <li key={s.sessionId}>
                      <span>{sessionLabel(s)}</span>
                      <button type="button" className="rd-btn rd-btn--ghost" disabled={busy !== null} onClick={() => { void share(s.sessionId) }}>
                        {busy === s.sessionId ? 'Preparing…' : 'Share trace'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {state.sessions.length > 0 ? (
                <div className="rd-actions">
                  <button type="button" className="rd-btn rd-btn--danger-ghost" onClick={() => setConfirmingDelete(true)}>
                    Turn off and delete all
                  </button>
                </div>
              ) : null}
            </section>
          </>
        )}
      </main>
      {confirmingDelete ? (
        <DetailDialog
          title="Turn off and delete all diagnostics?"
          description="This turns off field-test mode and deletes every kept recording on this phone. It can’t be undone."
          onClose={() => setConfirmingDelete(false)}
          footer={(
            <>
              <button type="button" className="rd-btn rd-btn--ghost" onClick={() => setConfirmingDelete(false)}>Cancel</button>
              <button
                type="button"
                className="rd-btn rd-btn--danger"
                onClick={() => {
                  setConfirmingDelete(false)
                  void update({ fieldTestMode: false, deleteKept: true })
                }}
              >
                Delete all
              </button>
            </>
          )}
        />
      ) : null}
    </div>
  )
}
