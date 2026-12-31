import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useToast } from '../../components/toastContext'
import Icon from '../../components/Icon'
import { toErrorMessage } from '../../lib/errors'
import { hasHealthConnect, TrakioHealthConnect, type HcStatus } from '../../lib/native/healthConnect'
import { canRead, canWrite, canWriteStrength, defaultHealthSync, type HealthSettings } from '../../lib/health/healthSync'
import { loadRunning } from '../running/runningStore'
import { availabilityText, importSummaryText } from './healthModel'
import '../running/detail/runDetail.css'
import '../running/record/record.css'

// ─── /health — Google Health (Health Connect) settings (M9/M10, Android) ─────

export default function HealthSettingsPage() {
  const { user } = useAuth()
  const owner = user?.id ?? 'signed-out'
  const navigate = useNavigate()
  const toast = useToast()
  const toastRef = useRef(toast)
  toastRef.current = toast
  const available = hasHealthConnect()
  const [status, setStatus] = useState<HcStatus | null>(null)
  const [settings, setSettings] = useState<HealthSettings | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [summary, setSummary] = useState<string | null>(null)
  const refreshSeq = useRef(0)

  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current
    try {
      const sync = defaultHealthSync()
      const [nextStatus, nextSettings] = await Promise.all([sync.status(), sync.settings()])
      if (seq !== refreshSeq.current) return
      setStatus(nextStatus)
      setSettings(nextSettings)
    } catch (e) {
      if (seq !== refreshSeq.current) return
      toastRef.current({ title: 'Google Health', description: toErrorMessage(e, 'Couldn’t refresh Google Health status.'), tone: 'error' })
    }
  }, [])

  useEffect(() => { if (available) void refresh() }, [available, refresh])

  const run = async (label: string, task: () => Promise<void>) => {
    setBusy(label)
    try { await task() } catch (e) {
      toast({ title: 'Google Health', description: toErrorMessage(e, 'Something went wrong. Please try again.'), tone: 'error' })
    } finally {
      setBusy(null)
      void refresh()
    }
  }

  const connect = () => run('connect', async () => {
    if (status?.availability === 'update_required') { await TrakioHealthConnect.openHealthConnect(); return }
    setStatus(await TrakioHealthConnect.requestAccess({ write: true, read: true }))
  })

  const update = (patch: Partial<HealthSettings>) => run('settings', async () => {
    setSettings(await defaultHealthSync().updateSettings(patch))
  })

  const syncNow = () => run('sync', async () => {
    const sync = defaultHealthSync()
    const fresh = await sync.status()
    setStatus(fresh)
    await sync.processQueue()
    if (canRead(fresh)) {
      const result = await sync.importSessions()
      setSummary(importSummaryText(result))
      if (result.imported > 0) void loadRunning(owner, true)
    } else {
      setSummary(canWrite(fresh)
        ? 'Sent any waiting runs. Allow reading all run data in Health Connect to bring in runs from other apps.'
        : 'Allow Trakio to save all run data and read runs in Health Connect first.')
    }
  })

  const info = availabilityText(status)
  return (
    <div className="rd-page">
      <header className="rd-header">
        <button type="button" className="rd-back" onClick={() => navigate(-1)} aria-label="Back"><Icon name="arrow-left" size={20} /></button>
        <div className="rd-header__text">
          <h1 className="rd-title">Google Health</h1>
          <p className="rd-subtitle">Health Connect on this phone</p>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="rd-main">
        {!available ? (
          <section className="rd-card"><p className="rd-note">Google Health sync is only available in the Trakio Android app.</p></section>
        ) : (
          <>
            <section className="rd-card" aria-labelledby="hc-status">
              <h2 id="hc-status" className="rd-h2">{info.title}</h2>
              <p className="rd-note">{info.body}</p>
              <div className="rec-controls">
                {info.action ? (
                  <button type="button" className="rd-btn" disabled={busy !== null} onClick={() => { void connect() }}>
                    {info.action === 'update' ? 'Update Health Connect' : status?.granted.length ? 'Change permissions' : 'Connect'}
                  </button>
                ) : null}
                {status?.availability === 'available' ? (
                  <button type="button" className="rd-btn rd-btn--ghost" onClick={() => { void TrakioHealthConnect.openHealthConnect().catch(() => undefined) }}>Open Health Connect</button>
                ) : null}
              </div>
            </section>

            {settings && status?.availability === 'available' ? (
              <section className="rd-card" aria-labelledby="hc-sync">
                <h2 id="hc-sync" className="rd-h2">Sync</h2>
                <label className="rec-toggle">
                  <input type="checkbox" checked={settings.exportEnabled} disabled={!canWrite(status) || busy !== null} onChange={e => { void update({ exportEnabled: e.target.checked }) }} />
                  <span>Save runs I record with Trakio to Google Health</span>
                </label>
                <p className="rd-note">Includes the route, distance, pace, heart rate and elevation. Edits and deletes are sent too. Runs you imported are never sent back.</p>
                <label className="rec-toggle">
                  <input type="checkbox" checked={settings.strengthExportEnabled} disabled={!canWriteStrength(status) || busy !== null} onChange={e => { void update({ strengthExportEnabled: e.target.checked }) }} />
                  <span>Save finished strength workouts to Google Health</span>
                </label>
                <p className="rd-note">Opt-in and off by default. Sends the workout name, start/end time and strength-training exercise type only — never sets, weights, bodyweight, body measurements or notes. Edits, deletes and workout names are sent as changes; Health Connect limits what can be changed.</p>
                <label className="rec-toggle">
                  <input type="checkbox" checked={settings.importOnOpen} disabled={!canRead(status) || busy !== null} onChange={e => { void update({ importOnOpen: e.target.checked }) }} />
                  <span>Bring in runs from other apps when Trakio opens</span>
                </label>
                <p className="rd-note">Looks at the last 30 days. A run that matches one already in Trakio is skipped, never overwritten.</p>
                <div className="rec-controls">
                  <button type="button" className="rd-btn" disabled={busy !== null || (!canWrite(status) && !canRead(status))} onClick={() => { void syncNow() }}>
                    {busy === 'sync' ? 'Syncing…' : 'Sync now'}
                  </button>
                </div>
                {summary ? <p className="rd-note" role="status">{summary}</p> : null}
                {!summary && settings.lastImportError ? <p className="rd-note" role="status">Last import failed: {settings.lastImportError}</p> : null}
                {!summary && settings.lastImport ? <p className="rd-note">Last import: {importSummaryText(settings.lastImport)}</p> : null}
              </section>
            ) : null}
          </>
        )}
      </main>
    </div>
  )
}
