import { lazy, Suspense, useRef, useState } from 'react'
import type { RunActivity } from '../../../lib/running/activityRecord'
import type { RunSyncState } from '../../../lib/offline/runActivityStore'
import RouteDiagram from './RouteDiagram'
import { RouteReplayControls } from './RouteReplayControls'
import { DistanceChart, SplitBars, SplitsTableView } from './RunCharts'
import { MAPS_ENABLED } from './mapConfig'
import {
  formatClock, formatDistanceKm, formatMetres, formatRunDateTime, gpsQualityLine, rpeLabel, sourceLabel, splitTable, summaryMetrics,
  type ChartSeries, type RouteGeometry,
} from './runDetailModel'
import type { ReplayProgress, RouteReplay } from './routeReplay'
import { useRouteReplay, type ReplaySpeed } from './useRouteReplay'
import { useReplayFullscreen } from './useReplayFullscreen'
import { readReplayFullscreen } from '../../../lib/deviceSettings'
import Icon from '../../../components/Icon'

const RouteMap = lazy(() => import('./RouteMap'))

export type RouteState =
  | { status: 'loading' }
  | { status: 'ready'; geometry: RouteGeometry; replay: RouteReplay | null }
  | { status: 'none' }
  | { status: 'unavailable'; reason: 'offline' | 'corrupt' }

export interface RunDetailViewProps {
  activity: RunActivity
  syncState: RunSyncState
  route: RouteState
  series: readonly ChartSeries[]
  breaks: string | null
  online: boolean
  dark: boolean
  onBack: () => void
  onEdit: () => void
  onDelete: () => void
  onExport: () => void
  onSnapshot: () => void
  /** Opens the replay clip share dialog at the speed/position the user shared from. */
  onShareReplay?: (info: { speed: ReplaySpeed; timeMs: number }) => void
  /** Android: Google Health sync status for this run (M9). */
  healthLine?: string | null
  /** M13: distance units and best efforts (rank 1 = personal record among runs seen on this device). */
  units?: 'metric' | 'imperial'
  onUnits?: (units: 'metric' | 'imperial') => void
  efforts?: { id: string; label: string; timeS: number; rank: 1 | 2 | 3 | null }[]
  /** M13: elevation from a terrain model for runs without a barometer. */
  terrain?: { status: 'idle' | 'loading' | 'ready' | 'failed'; gainM?: number; lossM?: number; onRequest: () => void }
  onRetryRoute: () => void
}

function RouteSection({ route, online, dark, distance, onRetry, onShareReplay }: {
  route: RouteState
  online: boolean
  dark: boolean
  distance: string
  onRetry: () => void
  onShareReplay?: (info: { speed: ReplaySpeed; timeMs: number }) => void
}) {
  if (route.status === 'none') return null
  if (route.status === 'loading') {
    return <div className="rd-hero rd-hero--state" role="status">Loading route…</div>
  }
  if (route.status === 'unavailable') {
    return (
      <div className="rd-hero rd-hero--state">
        <p>{route.reason === 'offline'
          ? 'The route for this run isn’t on this device yet. Connect to the internet to load it.'
          : 'The route data for this run couldn’t be read.'}</p>
        {route.reason === 'offline' ? <button type="button" className="rd-btn rd-btn--ghost" onClick={onRetry}>Try again</button> : null}
      </div>
    )
  }
  return (
    <RouteReady
      geometry={route.geometry}
      replay={route.replay}
      online={online}
      dark={dark}
      distance={distance}
      onShareReplay={onShareReplay}
    />
  )
}

/** Route block: the diagram always, with the map laid over it once tiles are drawn. */
function RouteReady({ geometry, replay, online, dark, distance, onShareReplay }: {
  geometry: RouteGeometry
  replay: RouteReplay | null
  online: boolean
  dark: boolean
  distance: string
  onShareReplay?: (info: { speed: ReplaySpeed; timeMs: number }) => void
}) {
  const [map, setMap] = useState<'loading' | 'ready' | 'failed'>('loading')
  const replayState = useRouteReplay(replay)
  const mapRef = useRef<HTMLDivElement>(null)
  const fullscreen = useReplayFullscreen(mapRef, replayState.pause)
  const progress: ReplayProgress | null = replayState.progress
  const sections = geometry.paths.length
  const label = `Route map, ${distance}${sections > 1 ? `, in ${sections} sections because GPS was interrupted` : ''}. Green dot is the start, red the finish.`
  const showMap = MAPS_ENABLED && online && map !== 'failed'
  const startPlayback = (trigger?: HTMLElement | null) => {
    if (replayState.playing) {
      replayState.pause()
      return
    }
    if (!fullscreen.active && readReplayFullscreen()) void fullscreen.enter(trigger)
    replayState.play()
  }
  const toggleFullscreen = (trigger?: HTMLElement | null) => {
    if (fullscreen.active) void fullscreen.exit()
    else void fullscreen.enter(trigger)
  }
  const shareReplay = () => {
    if (!onShareReplay) return
    const info = { speed: replayState.speed, timeMs: replayState.timeMs }
    if (!fullscreen.active) {
      onShareReplay(info)
      return
    }
    // Leave full screen first so the modal dialog is never hidden behind the
    // native fullscreen element; exit also pauses playback and restores focus.
    void fullscreen.exit().then(() => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => onShareReplay(info))
      else onShareReplay(info)
    })
  }
  return (
    <section className="rd-hero" aria-label="Route">
      <div
        ref={mapRef}
        className={`rd-map ${map === 'ready' ? 'is-ready' : ''}${fullscreen.mode === 'fallback' ? ' rd-map--fullscreen' : ''}`}
      >
        <RouteDiagram geometry={geometry} label={label} progress={progress} />
        {showMap ? (
          <Suspense fallback={null}>
            <RouteMap
              lines={geometry.lines}
              dark={dark}
              replayEnabled={replay !== null}
              progress={progress}
              onReady={() => setMap('ready')}
              onFail={() => setMap('failed')}
            />
          </Suspense>
        ) : null}
        {replay && replayState.frame ? (
          <div className="rd-replay-dock">
            <RouteReplayControls
              replay={replay}
              state={replayState}
              onPlay={startPlayback}
              onShare={shareReplay}
              fullscreen={{ active: fullscreen.active, onToggle: toggleFullscreen }}
            />
          </div>
        ) : null}
      </div>
      {!online || map === 'failed'
        ? <p className="rd-hero__note">{online ? 'Map tiles couldn’t load, so the route is shown on its own.' : 'Offline: the route is shown without the map.'}</p>
        : null}
    </section>
  )
}

export default function RunDetailView(props: RunDetailViewProps) {
  const { activity: a } = props
  const metrics = summaryMetrics(a)
  const splits = splitTable(a.splits)
  const gps = gpsQualityLine(a)
  const totalKm = a.distanceM / 1000

  return (
    <div className="rd-page">
      <header className="rd-header">
        <button type="button" className="rd-back" onClick={props.onBack} aria-label="Back">
          <Icon name="arrow-left" size={20} />
        </button>
        <div className="rd-header__text">
          <h1 className="rd-title">{a.title}</h1>
          <p className="rd-subtitle">
            <time dateTime={a.startedAt}>{formatRunDateTime(a.startedAt, a.timezone)}</time>
            <span aria-hidden="true"> · </span>
            <span>{sourceLabel(a.source, a.recordingPlatform)}</span>
          </p>
        </div>
      </header>

      {props.syncState === 'pending'
        ? <p className="rd-banner" role="status">Saved on this device. It will sync when you’re online.</p>
        : null}

      <main id="main-content" tabIndex={-1} className="rd-main">
        <RouteSection
          key={a.id}
          route={props.route}
          online={props.online}
          dark={props.dark}
          distance={formatDistanceKm(a.distanceM)}
          onRetry={props.onRetryRoute}
          onShareReplay={props.onShareReplay}
        />

        <section className="rd-card" aria-labelledby="rd-summary-title">
          <div className="rd-summary-head">
            <h2 id="rd-summary-title" className="rd-h2">Summary</h2>
            {props.onUnits ? (
              <div className="rd-units" role="group" aria-label="Distance units">
                {(['metric', 'imperial'] as const).map(u => (
                  <button key={u} type="button" aria-pressed={props.units === u} onClick={() => props.onUnits?.(u)}>{u === 'metric' ? 'km' : 'mi'}</button>
                ))}
              </div>
            ) : null}
          </div>
          <dl className="rd-metrics">
            {metrics.map(m => (
              <div key={m.id} className={`rd-metric rd-metric--${m.id}`}>
                <dt>{m.label}</dt>
                <dd>{m.value}</dd>
              </div>
            ))}
          </dl>
          {props.breaks ? <p className="rd-note">{props.breaks}</p> : null}
          {gps ? <p className="rd-note">{gps}</p> : null}
          {a.movingTimeEstimated ? <p className="rd-note">This source didn’t record pauses, so moving time equals total time.</p> : null}
          {props.terrain ? (
            props.terrain.status === 'ready'
              ? <p className="rd-note">Terrain elevation: gain {formatMetres(props.terrain.gainM ?? 0)}, loss {formatMetres(props.terrain.lossM ?? 0)} (from a map of the ground; GPS altitude is less accurate).</p>
              : (
                <p className="rd-note">
                  This phone has no barometer, so elevation comes from GPS.{' '}
                  <button type="button" className="rd-link" disabled={props.terrain.status === 'loading'} onClick={props.terrain.onRequest}>
                    {props.terrain.status === 'loading' ? 'Checking terrain…' : props.terrain.status === 'failed' ? 'Couldn’t check terrain; try again' : 'Check terrain elevation'}
                  </button>
                </p>
              )
          ) : null}
        </section>

        {a.notes || a.rpe !== null ? (
          <section className="rd-card" aria-labelledby="rd-notes-title">
            <h2 id="rd-notes-title" className="rd-h2">Notes</h2>
            {a.rpe !== null ? <p className="rd-rpe">Effort {rpeLabel(a.rpe)}</p> : null}
            {a.notes ? <p className="rd-notes">{a.notes}</p> : null}
          </section>
        ) : null}

        {splits.rows.length > 0 ? (
          <section className="rd-card" aria-labelledby="rd-splits-title">
            <h2 id="rd-splits-title" className="rd-h2">Splits</h2>
            <SplitBars table={splits} />
            <SplitsTableView table={splits} />
          </section>
        ) : null}

        {props.series.length > 0 ? (
          <section className="rd-card" aria-labelledby="rd-charts-title">
            <h2 id="rd-charts-title" className="rd-h2">Charts</h2>
            {props.series.map(series => <DistanceChart key={series.id} series={series} totalKm={totalKm} />)}
          </section>
        ) : null}

        {props.efforts && props.efforts.length > 0 ? (
          <section className="rd-card" aria-labelledby="rd-efforts-title">
            <h2 id="rd-efforts-title" className="rd-h2">Best efforts</h2>
            <dl className="rd-efforts">
              {props.efforts.map(e => (
                <div key={e.id}>
                  <dt>{e.label}</dt>
                  <dd>
                    {formatClock(e.timeS)}
                    {e.rank ? <span className={`rd-pr rd-pr--${e.rank}`}>{e.rank === 1 ? 'PR' : e.rank === 2 ? '2nd' : '3rd'}</span> : null}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="rd-note">Fastest moving time over each distance in this run. Records compare runs opened on this device.</p>
          </section>
        ) : null}
        {props.healthLine ? <p className="rd-note" role="status">{props.healthLine}</p> : null}
        <div className="rd-actions">
          <button type="button" className="rd-btn rd-btn--ghost" onClick={props.onEdit}><Icon name="edit" size={17} /> Edit details</button>
          <button type="button" className="rd-btn" onClick={props.onSnapshot}><Icon name="share" size={17} /> Share image</button>
          <button type="button" className="rd-btn rd-btn--ghost" onClick={props.onExport}><Icon name="download" size={17} /> Export file</button>
          <button type="button" className="rd-btn rd-btn--danger-ghost" onClick={props.onDelete}><Icon name="trash" size={17} /> Delete run</button>
        </div>
      </main>
    </div>
  )
}
