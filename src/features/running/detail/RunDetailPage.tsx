import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useTheme } from '../../../hooks/useTheme'
import { useOfflineStatus } from '../../../hooks/useOfflineStatus'
import { useToast } from '../../../components/toastContext'
import { toErrorMessage } from '../../../lib/errors'
import { loadRunActivityStream, loadRunActivityView, type RunActivityView } from '../../../lib/runActivities'
import type { RunActivity, RunActivityDetails } from '../../../lib/running/activityRecord'
import { streamToRawTrace, type ActivityStreamV1 } from '../../../lib/running/streamCodec'
import { processTrack } from '../../../lib/running/trackProcessing'
import { bestEfforts, effortRank, effortTimes } from '../../../lib/running/bestEfforts'
import { METERS_PER_MILE, setUnits } from '../../../lib/units'
import { gainLoss, lookupElevations, terrainSamples } from '../../../lib/running/terrainElevation'
import { ELEVATION_API_URL, TERRAIN_ENABLED } from './mapConfig'
import { useUnits } from '../../../hooks/useUnits'
import { deleteRichRun, undoDeleteRichRun, updateRichRunDetails } from '../runningStore'
import RunDetailView, { type RouteState } from './RunDetailView'
import { ModeThemeScope } from '../modeTheme'
import { useRequestedMode } from '../modeQuery'
import { ConfirmDeleteDialog, EditRunDialog } from './RunDetailDialogs'
import ExportRunDialog from './ExportRunDialog'
import { hasHealthConnect } from '../../../lib/native/healthConnect'
import { linkText } from '../../health/healthModel'

// The snapshot and replay-clip renderers (and the map capture they may load) only load when asked for.
const SnapshotDialog = lazy(() => import('../snapshot/SnapshotDialog'))
const ShareReplayDialog = lazy(() => import('../replayShare/ShareReplayDialog'))
import { chartSeries, pauseSummary, routeGeometry } from './runDetailModel'
import { buildRouteReplay } from './routeReplay'
import { REPLAY_DEFAULT_SPEED, type ReplaySpeed } from './useRouteReplay'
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
  const requestedMode = useRequestedMode()
  const toast = useToast()
  const { theme } = useTheme()
  const { status: offline } = useOfflineStatus()
  const online = offline.online

  const [view, setView] = useState<RunActivityView | null>(null)
  const [stream, setStream] = useState<StreamState>({ status: 'loading' })
  const [dialog, setDialog] = useState<'edit' | 'delete' | 'export' | 'snapshot' | 'replayShare' | null>(null)
  const [replayShare, setReplayShare] = useState<{ speed: ReplaySpeed; timeMs: number }>({
    speed: REPLAY_DEFAULT_SPEED, timeMs: 0,
  })
  const request = useRef(0)
  const [healthLine, setHealthLine] = useState<string | null>(null)
  useEffect(() => {
    if (!hasHealthConnect()) return
    let cancelled = false
    void import('../../../lib/health/healthSync')
      .then(m => m.defaultHealthSync().link(activityId))
      .then(link => { if (!cancelled) setHealthLine(linkText(link)) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [activityId])

  const goBack = useCallback(() => {
    // Opened from inside the app: go back; opened directly (link, reload): go to the run list.
    if (location.key !== 'default') navigate(-1)
    else navigate('/running?tab=runs', { replace: true })
  }, [location.key, navigate])

  const load = useCallback(async () => {
    const id = ++request.current
    let next: RunActivityView
    try {
      next = await loadRunActivityView(activityId)
    } catch (e) {
      if (request.current !== id) return
      toast({ title: 'Could not load that run', description: toErrorMessage(e, 'Please try again.'), tone: 'error' })
      setView({ status: 'missing' })
      return
    }
    if (request.current !== id) return
    setView(next)
    if (next.status !== 'ready' || !hasStreamData(next.activity)) {
      setStream({ status: 'none' })
      return
    }
    try {
      const result = await loadRunActivityStream(activityId)
      if (request.current !== id) return
      setStream(result)
    } catch {
      // Keep the activity page available: only the route/charts are unavailable.
      if (request.current !== id) return
      setStream({ status: 'unavailable', reason: 'corrupt' })
    }
  }, [activityId, toast])

  useEffect(() => { void load() }, [load])

  const pageTitle = view?.status === 'ready' ? view.activity.title : 'Activity'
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
  const replay = useMemo(
    () => (processed && geometry ? buildRouteReplay(processed, geometry.lineIndices) : null),
    [processed, geometry],
  )
  const series = useMemo(
    () => (processed && stream.status === 'ready' ? chartSeries(processed, stream.stream) : []),
    [processed, stream],
  )
  const breaks = processed ? pauseSummary(processed.pauses, processed.gaps) : null

  // M13: miles (splits re-cut from the stream) and best efforts with PR ranks.
  const units = useUnits()
  const mileSplits = useMemo(
    () => (units === 'imperial' && stream.status === 'ready'
      ? processTrack(streamToRawTrace(stream.stream), { config: { splitDistanceM: METERS_PER_MILE } }).splits
      : null),
    [units, stream],
  )
  // Walks are never compared for best efforts or personal records: running only.
  const isWalk = view?.status === 'ready' && view.activity.activityType === 'walk'
  const efforts = useMemo(
    () => (processed && !isWalk ? bestEfforts(processed.points, processed.pauses, processed.gaps) : []),
    [processed, isWalk],
  )
  const [ranks, setRanks] = useState<Record<string, 1 | 2 | 3 | null>>({})
  // M13: terrain elevation for runs measured with GPS altitude only (no barometer). Display-only.
  const [terrain, setTerrain] = useState<{ status: 'idle' | 'loading' | 'ready' | 'failed'; gainM?: number; lossM?: number }>({ status: 'idle' })
  const terrainRequest = useRef(0)
  const terrainInFlight = useRef(false)
  useEffect(() => {
    terrainRequest.current++
    terrainInFlight.current = false
    setTerrain({ status: 'idle' })
  }, [activityId, processed])
  const terrainOffered = TERRAIN_ENABLED && online && processed !== null && processed.summary.hasRoute && processed.summary.elevationSource !== 'baro'
  const requestTerrain = () => {
    if (!processed || terrainInFlight.current) return
    const generation = ++terrainRequest.current
    terrainInFlight.current = true
    setTerrain({ status: 'loading' })
    void lookupElevations(terrainSamples(processed.points), ELEVATION_API_URL, async (url) => {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    })
      .then((values) => {
        if (terrainRequest.current !== generation) return
        terrainInFlight.current = false
        setTerrain({ status: 'ready', ...gainLoss(values) })
      })
      .catch(() => {
        if (terrainRequest.current !== generation) return
        terrainInFlight.current = false
        setTerrain({ status: 'failed' })
      })
  }
  useEffect(() => {
    if (efforts.length === 0) return
    let cancelled = false
    void import('../../../lib/running/effortIndex')
      .then(m => m.saveRunEfforts(activityId, effortTimes(efforts)))
      .then((index) => {
        if (cancelled) return
        const others = Object.entries(index).filter(([id]) => id !== activityId).map(([, t]) => t)
        setRanks(Object.fromEntries(efforts.map(e => [e.id, effortRank(e.id, e.timeMs, others)])))
      })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [efforts, activityId])

  const route: RouteState = stream.status === 'loading'
    ? { status: 'loading' }
    : stream.status === 'unavailable'
      ? stream
      : geometry
        ? { status: 'ready', geometry, replay }
        : { status: 'none' }

  if (view === null) {
    return (
      <ModeThemeScope mode={requestedMode}>
        <div className="rd-page rd-page--center" role="status" aria-live="polite"><p className="rd-note">Loading run…</p></div>
      </ModeThemeScope>
    )
  }
  if (view.status === 'offline') {
    return (
      <ModeThemeScope mode={requestedMode}>
        <Centered title="Run not on this device">
          <p className="rd-note">This run hasn’t been opened on this device before. Connect to the internet to load it.</p>
          <div className="rd-actions">
            <button type="button" className="rd-btn" onClick={() => { void load() }}>Try again</button>
            <button type="button" className="rd-btn rd-btn--ghost" onClick={goBack}>Back</button>
          </div>
        </Centered>
      </ModeThemeScope>
    )
  }
  if (view.status === 'missing') {
    return (
      <ModeThemeScope mode={requestedMode}>
        <Centered title="Run not found">
          <p className="rd-note">It may have been deleted on this or another device.</p>
          <div className="rd-actions">
            <button type="button" className="rd-btn" onClick={() => navigate('/running?tab=runs', { replace: true })}>Your runs</button>
          </div>
        </Centered>
      </ModeThemeScope>
    )
  }

  const activity = view.activity
  const shown = mileSplits ? { ...activity, splits: mileSplits } : activity

  const saveDetails = async (details: RunActivityDetails) => {
    const updated = await updateRichRunDetails(activity.id, details)
    setView(prev =>
      prev?.status === 'ready' && prev.activity.id === updated.id
        ? { ...prev, activity: updated }
        : prev,
    )
    toast({ title: `${updated.activityType === 'walk' ? 'Walk' : 'Run'} updated`, tone: 'success' })
  }

  const confirmDelete = () => {
    const noun = activity.activityType === 'walk' ? 'Walk' : 'Run'
    const lower = noun.toLowerCase()
    setDialog(null)
    deleteRichRun(activity.id)
      .then(() => {
        toast({
          title: `${noun} deleted`,
          description: activity.title,
          tone: 'info',
          action: {
            label: 'Undo',
            onAction: () => {
              undoDeleteRichRun(activity.id)
                .then(() => toast({ title: `${noun} restored`, tone: 'success' }))
                .catch(e => toast({ title: `Could not restore that ${lower}`, description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
            },
          },
        })
        goBack()
      })
      .catch(e => toast({ title: `Could not delete that ${lower}`, description: toErrorMessage(e, 'Please try again.'), tone: 'error' }))
  }

  return (
    <ModeThemeScope mode={requestedMode}>
      <RunDetailView
        activity={shown}
        units={units}
        onUnits={setUnits}
        efforts={efforts.map(e => ({ id: e.id, label: e.label, timeS: e.timeMs / 1000, rank: ranks[e.id] ?? null }))}
        syncState={view.syncState}
        route={route}
        series={series}
        breaks={breaks}
        online={online}
        dark={theme === 'dark'}
        onBack={goBack}
        onEdit={() => setDialog('edit')}
        onDelete={() => setDialog('delete')}
        onExport={() => setDialog('export')}
        onSnapshot={() => setDialog('snapshot')}
        onShareReplay={(info) => {
          setReplayShare(info)
          setDialog('replayShare')
        }}
        healthLine={healthLine}
        terrain={terrainOffered ? { ...terrain, onRequest: requestTerrain } : undefined}
        onRetryRoute={() => { setStream({ status: 'loading' }); void load() }}
      />
      {dialog === 'edit' ? (
        <EditRunDialog
          initial={{ title: activity.title, notes: activity.notes, rpe: activity.rpe }}
          onSave={saveDetails}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'export' ? (
        <ExportRunDialog
          activity={activity}
          stream={stream.status === 'ready' ? stream.stream : null}
          streamStatus={stream.status}
          onClose={() => setDialog(null)}
          onDone={(result, fileName) => {
            setDialog(null)
            toast({ title: result === 'downloaded' ? 'File downloaded' : 'File ready', description: fileName, tone: 'success' })
          }}
        />
      ) : null}
      {dialog === 'snapshot' ? (
        <Suspense fallback={null}>
          <SnapshotDialog
            activity={shown}
            processed={processed}
            stream={stream.status === 'ready' ? stream.stream : null}
            streamStatus={stream.status}
            dark={theme === 'dark'}
            online={online}
            onClose={() => setDialog(null)}
            onDone={(result) => {
              setDialog(null)
              toast({ title: result === 'downloaded' ? 'Image downloaded' : result === 'copied' ? 'Summary copied' : 'Image ready', tone: 'success' })
            }}
          />
        </Suspense>
      ) : null}
      {dialog === 'replayShare' ? (
        <Suspense fallback={null}>
          <ShareReplayDialog
            activity={shown}
            processed={processed}
            replay={replay}
            speed={replayShare.speed}
            timeMs={replayShare.timeMs}
            units={units}
            dark={theme === 'dark'}
            online={online}
            onClose={() => setDialog(null)}
            onDone={(result) => {
              setDialog(null)
              toast({
                title: result === 'downloaded' ? 'Replay saved' : 'Replay shared',
                description: activity.title,
                tone: 'success',
              })
            }}
          />
        </Suspense>
      ) : null}
      {dialog === 'delete' ? (
        <ConfirmDeleteDialog title={activity.title} onConfirm={confirmDelete} onClose={() => setDialog(null)} />
      ) : null}
    </ModeThemeScope>
  )
}
