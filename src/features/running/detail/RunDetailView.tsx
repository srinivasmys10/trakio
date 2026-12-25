import { lazy, Suspense, useState } from 'react'
import type { RunActivity } from '../../../lib/running/activityRecord'
import type { RunSyncState } from '../../../lib/offline/runActivityStore'
import RouteDiagram from './RouteDiagram'
import { DistanceChart, SplitBars, SplitsTableView } from './RunCharts'
import { MAPS_ENABLED } from './mapConfig'
import {
  formatDistanceKm, formatRunDateTime, gpsQualityLine, rpeLabel, sourceLabel, splitTable, summaryMetrics,
  type ChartSeries, type RouteGeometry,
} from './runDetailModel'

const RouteMap = lazy(() => import('./RouteMap'))

export type RouteState =
  | { status: 'loading' }
  | { status: 'ready'; geometry: RouteGeometry }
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
  onRetryRoute: () => void
}

/** Route block: the diagram always, with the map laid over it once tiles are drawn. */
function RouteSection({ route, online, dark, distance, onRetry }: {
  route: RouteState
  online: boolean
  dark: boolean
  distance: string
  onRetry: () => void
}) {
  const [map, setMap] = useState<'loading' | 'ready' | 'failed'>('loading')
  if (route.status === 'none') return null
  if (route.status === 'loading') {
    return <div className="rd-card rd-route-box rd-route-box--empty" role="status">Loading route…</div>
  }
  if (route.status === 'unavailable') {
    return (
      <div className="rd-card rd-route-box rd-route-box--empty">
        <p>{route.reason === 'offline'
          ? 'The route for this run isn’t on this device yet. Connect to the internet to load it.'
          : 'The route data for this run couldn’t be read.'}</p>
        {route.reason === 'offline' ? <button type="button" className="rd-btn rd-btn--ghost" onClick={onRetry}>Try again</button> : null}
      </div>
    )
  }
  const geometry = route.geometry
  const sections = geometry.paths.length
  const label = `Route map, ${distance}${sections > 1 ? `, in ${sections} sections because GPS was interrupted` : ''}. Green dot is the start, red the finish.`
  const showMap = MAPS_ENABLED && online && map !== 'failed'
  return (
    <div className="rd-card rd-route-box">
      <div className={`rd-map ${map === 'ready' ? 'is-ready' : ''}`}>
        <RouteDiagram geometry={geometry} label={label} />
        {showMap ? (
          <Suspense fallback={null}>
            <RouteMap lines={geometry.lines} dark={dark} onReady={() => setMap('ready')} onFail={() => setMap('failed')} />
          </Suspense>
        ) : null}
      </div>
      {!online || map === 'failed'
        ? <p className="rd-note">{online ? 'Map tiles couldn’t load, so the route is shown on its own.' : 'Offline: the route is shown without the map.'}</p>
        : null}
    </div>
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
          <span aria-hidden="true">←</span>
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
          route={props.route}
          online={props.online}
          dark={props.dark}
          distance={formatDistanceKm(a.distanceM)}
          onRetry={props.onRetryRoute}
        />

        <section className="rd-card" aria-labelledby="rd-summary-title">
          <h2 id="rd-summary-title" className="rd-h2">Summary</h2>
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

        <div className="rd-actions">
          <button type="button" className="rd-btn rd-btn--ghost" onClick={props.onEdit}>Edit details</button>
          <button type="button" className="rd-btn rd-btn--danger-ghost" onClick={props.onDelete}>Delete run</button>
        </div>
      </main>
    </div>
  )
}
