import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useTheme } from '../../../hooks/useTheme'
import { useOfflineStatus } from '../../../hooks/useOfflineStatus'
import { useToast } from '../../../components/toastContext'
import { toErrorMessage } from '../../../lib/errors'
import { loadRunActivityStream, loadRunActivityView, type RunActivityView } from '../../../lib/runActivities'
import type { RunActivity, RunActivityDetails } from '../../../lib/running/activityRecord'
import { streamToRawTrace, type ActivityStreamV1 } from '../../../lib/running/streamCodec'
import { processTrack } from '../../../lib/running/trackProcessing'
import { deleteRichRun, undoDeleteRichRun, updateRichRunDetails } from '../runningStore'
import RunDetailView, { type RouteState } from './RunDetailView'
import { ConfirmDeleteDialog, EditRunDialog } from './RunDetailDialogs'
import { chartSeries, pauseSummary, routeGeometry } from './runDetailModel'
import './runDetail.css'

// ─── /runs/:activityId — one recorded or imported run (milestone M3) ────────
// A focused page outside the standard shell and the mode routes, so a run
// opened from any mode stays here. Works offline for runs saved or viewed on
// this device; the route and charts come from the stored stream, re-processed
// by the same engine that saved the run.

type StreamState =
  | { status: 'loading' }
  | { status: 'ready'; stream: ActivityStreamV1 }
  | { status: 'none' }
  | { status: 'unavailable'; reason: 'offline' | 'corrupt' }

function hasStreamData(activity: RunActivity): boolean {
  return activity.hasRoute || activity.avgHeartRateBpm !== null || activity.avgCadenceSpm !== null
}

function Centered({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rd-page rd-page--center">
      <main id="main-content" tabIndex={-1} className="rd-main rd-empty">
        <h1 className="rd-title">{title}</h1>
        {children}
      </main>
    </div>
  )
}

export default function RunDetailPage() {
  const { activityId = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const { theme } = useTheme()
  const { status: offline } = useOfflineStatus()
  const online = offline.online

  const [view, setView] = useState<RunActivityView | null>(null)
  const [stream, setStream] = useState<StreamState>({ status: 'loading' })
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const request = useRef(0)

  const goBack = useCallback(() => {
    // Opened from inside the app: go back; opened directly (link, reload): go to the run list.
    if (location.key !== 'default') navigate(-1)
    else navigate('/running?tab=runs', { replace: true })
  }, [location.key, navigate])

  const load = useCallback(async () => {
    const id = ++request.current
    try {
      const next = await loadRunActivityView(activityId)
      if (request.current !== id) return
      setView(next)
      if (next.status !== 'ready' || !hasStreamData(next.activity)) {
        setStream({ status: 'none' })
        return
      }
      const result = await loadRunActivityStream(activityId)
      if (request.current !== id) return
      setStream(result)
    } catch (e) {
      if (request.current !== id) return
      toast({ title: 'Could not load that run', description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
      setView({ status: 'missing' })
    }
  }, [activityId, toast])

  useEffect(() => { void load() }, [load])

  const pageTitle = view?.status === 'ready' ? view.activity.title : 'Run'
  useEffect(() => {
    const previous = document.title
    document.title = `${pageTitle} — Trakio`
    return () => { document.title = previous }
  }, [pageTitle])

  // Refresh after a sync (the pending banner clears, another device's edits appear).
  useEffect(() => {
    const onSynced = () => { void load() }
    window.addEventListener('trakio:offline-synced', onSynced)
    return () => window.removeEventListener('trakio:offline-synced', onSynced)
  }, [load])

  const processed = useMemo(
    () => (stream.status === 'ready' ? processTrack(streamToRawTrace(stream.stream)) : null),
    [stream],
  )
  const geometry = useMemo(() => (processed ? routeGeometry(processed.points) : null), [processed])
  const series = useMemo(
    () => (processed && stream.status === 'ready' ? chartSeries(processed, stream.stream) : []),
    [processed, stream],
  )
  const breaks = processed ? pauseSummary(processed.pauses, processed.gaps) : null

  const route: RouteState = stream.status === 'loading'
    ? { status: 'loading' }
    : stream.status === 'unavailable'
      ? stream
      : geometry
        ? { status: 'ready', geometry }
        : { status: 'none' }

  if (view === null) {
    return <div className="rd-page rd-page--center" role="status" aria-live="polite"><p className="rd-note">Loading run…</p></div>
  }
  if (view.status === 'offline') {
    return (
      <Centered title="Run not on this device">
        <p className="rd-note">This run hasn’t been opened on this device before. Connect to the internet to load it.</p>
        <div className="rd-actions">
          <button type="button" className="rd-btn" onClick={() => { void load() }}>Try again</button>
          <button type="button" className="rd-btn rd-btn--ghost" onClick={goBack}>Back</button>
        </div>
      </Centered>
    )
  }
  if (view.status === 'missing') {
    return (
      <Centered title="Run not found">
        <p className="rd-note">It may have been deleted on this or another device.</p>
        <div className="rd-actions">
          <button type="button" className="rd-btn" onClick={() => navigate('/running?tab=runs', { replace: true })}>Your runs</button>
        </div>
      </Centered>
    )
  }

  const activity = view.activity

  const saveDetails = async (details: RunActivityDetails) => {
    const updated = await updateRichRunDetails(activity.id, details)
    setView({ ...view, activity: updated, syncState: view.syncState })
    toast({ title: 'Run updated', tone: 'success' })
  }

  const confirmDelete = () => {
    setDialog(null)
    deleteRichRun(activity.id)
      .then(() => {
        toast({
          title: 'Run deleted',
          description: activity.title,
          tone: 'info',
          action: {
            label: 'Undo',
            onAction: () => {
              undoDeleteRichRun(activity.id)
                .then(() => toast({ title: 'Run restored', tone: 'success' }))
                .catch(e => toast({ title: 'Could not restore that run', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
            },
          },
        })
        goBack()
      })
      .catch(e => toast({ title: 'Could not delete that run', description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
  }

  return (
    <>
      <RunDetailView
        activity={activity}
        syncState={view.syncState}
        route={route}
        series={series}
        breaks={breaks}
        online={online}
        dark={theme === 'dark'}
        onBack={goBack}
        onEdit={() => setDialog('edit')}
        onDelete={() => setDialog('delete')}
        onRetryRoute={() => { setStream({ status: 'loading' }); void load() }}
      />
      {dialog === 'edit' ? (
        <EditRunDialog
          initial={{ title: activity.title, notes: activity.notes, rpe: activity.rpe }}
          onSave={saveDetails}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'delete' ? (
        <ConfirmDeleteDialog title={activity.title} onConfirm={confirmDelete} onClose={() => setDialog(null)} />
      ) : null}
    </>
  )
}
