import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import type { RecorderSnapshot } from '../../../lib/running/recorder'
import type { ActivityType } from '../../../lib/running/activityRecord'
import type { SavedRecording } from '../../../lib/offline/recordingStore'
import RouteDiagram from '../detail/RouteDiagram'
import { formatClock, formatDistanceKm, formatPacePerKm, routeGeometry } from '../detail/runDetailModel'
import {
  DIAGNOSTICS_TAPS, distanceUnitLabel, distanceValue, formatLiveClock, formatShortClock,
  gpsChip, locationOffNote, paceUnitLabel, paceValue, recordingNote, recoveredWhen,
  splitBarModel, splitBarsSummary, type Problem,
} from './recordModel'
import type { BatteryWarning } from './oemGuidance'
import Icon from '../../../components/Icon'

const LiveRecordMap = lazy(() => import('./LiveRecordMap'))

// ─── Recorder screen (presentational) ────────────────────────────────────────

export interface ReviewForm {
  title: string
  notes: string
  rpe: string
  defaultTitle: string
  saving: boolean
  error: string | null
  canSave: boolean
  onTitle: (v: string) => void
  onNotes: (v: string) => void
  onRpe: (v: string) => void
  onSave: () => void
}

export interface RecordViewProps {
  snapshot: RecorderSnapshot
  problem: Problem | null
  saved: SavedRecording | null | 'checking'
  nowWall: number
  /** Activity type chosen before Start. */
  activityType: ActivityType
  onActivityType: (type: ActivityType) => void
  review: ReviewForm
  onBack: () => void
  onStart: () => void
  onAutoPause: (enabled: boolean) => void
  onPause: () => void
  onResume: () => void
  onFinish: () => void
  onDiscard: () => void
  onRecover: (resume: boolean) => void
  onDiscardSaved: () => void
  onProblemAction?: (kind: NonNullable<Problem['action']>['kind']) => void
  /** Opens the "Recording runs" help page (M11). */
  onHelp?: () => void
  /** Effective dark appearance for the live map (follows mode palettes). Defaults to dark. */
  mapDark?: boolean
  /** Bluetooth heart-rate strap (M13): Web Bluetooth in Chrome, native on Android. */
  heartRate?: { available: boolean; connected: string | null; busy: boolean; error: string | null; onConnect: () => void; onDisconnect: () => void }
  /** Android only. */
  android?: {
    notificationsOff: boolean
    /** Battery setting that may stop the run, with steps for this phone brand. */
    battery: BatteryWarning | null
    onBattery: () => void
    onAppSettings: () => void
    /** Field-test diagnostics (M6), opened by tapping "Before you start" seven times. */
    onDiagnostics?: () => void
  }
}

function Stat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className={`rec-stat${big ? ' rec-stat--big' : ''}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path d="M7 4.8v14.4a1 1 0 0 0 1.52.85l11.3-7.2a1 1 0 0 0 0-1.7L8.52 3.95A1 1 0 0 0 7 4.8Z" fill="currentColor" />
    </svg>
  )
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <rect x="5.5" y="4" width="4.4" height="16" rx="1.2" fill="currentColor" />
      <rect x="14.1" y="4" width="4.4" height="16" rx="1.2" fill="currentColor" />
    </svg>
  )
}

function ExpandIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      {open ? (
        <>
          <path d="M9 4v5H4M15 20v-5h5M4 9l5-5M20 15l-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d="M14 4h6v6M10 20H4v-6M20 4l-6 6M4 20l6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  )
}

function LiveRoute({ snapshot }: { snapshot: RecorderSnapshot }) {
  const geometry = useMemo(() => routeGeometry(snapshot.points, 600, 24, 600), [snapshot.points])
  if (!geometry) return <div className="rd-card rec-route rec-route--empty">Your route appears here once GPS is moving.</div>
  return (
    <div className="rd-card rec-route">
      <RouteDiagram geometry={geometry} label={`Route so far, ${geometry.paths.length} section${geometry.paths.length === 1 ? '' : 's'}.`} />
    </div>
  )
}

/** Map background with an honest fallback when WebGL/tiles are unavailable. */
function MapBackdrop({
  snapshot, dark, mapState, setMapState,
}: {
  snapshot: RecorderSnapshot
  dark: boolean
  mapState: 'loading' | 'ready' | 'failed'
  setMapState: (state: 'loading' | 'ready' | 'failed') => void
}) {
  if (mapState === 'failed') return <div className="rec-map-fallback" aria-hidden="true" />
  return (
    <Suspense fallback={<div className="rec-map-fallback" aria-hidden="true" />}>
      <LiveRecordMap
        key={dark ? 'dark' : 'light'}
        position={snapshot.lastFix}
        points={snapshot.points}
        dark={dark}
        onReady={() => setMapState('ready')}
        onFail={() => setMapState('failed')}
      />
    </Suspense>
  )
}

const RPE_OPTIONS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']

export default function RecordView(props: RecordViewProps) {
  const { snapshot: s, problem, saved } = props
  const chip = gpsChip(s.signal, s.accuracyM)
  const live = s.live
  const recording = s.phase === 'recording' || s.phase === 'paused'
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const mapDark = props.mapDark ?? true
  const taps = useRef(0)
  const onHeadingTap = () => {
    if (!props.android?.onDiagnostics) return
    taps.current += 1
    if (taps.current >= DIAGNOSTICS_TAPS) {
      taps.current = 0
      props.android.onDiagnostics()
    }
  }
  const headingTap = props.android?.onDiagnostics
    ? {
        role: 'button' as const,
        tabIndex: 0,
        onClick: onHeadingTap,
        onKeyDown: (event: React.KeyboardEvent<HTMLHeadingElement>) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onHeadingTap()
          }
        },
      }
    : {}

  // ─── Active recording (sample_during_run) ─────────────────────────────────
  if (recording && live) {
    const split = live.currentSplit
    const recordingNoun = s.activityType === 'walk' ? 'walk' : 'run'
    const paused = s.phase === 'paused'
    const note = recordingNote(s.backgroundRecording, s.wakeLock, props.android?.notificationsOff ?? false, s.platform === 'ios' ? 'ios' : s.platform === 'android' ? 'android' : 'web')
    const bars = splitBarModel(live)
    return (
      <div className="rd-page rec-page rec-live">
        <main id="main-content" tabIndex={-1} className="rec-live__main">
          <h1 className="sr-only">{paused ? 'Run paused' : `Recording ${recordingNoun}`}</h1>
          <p className="sr-only" aria-live="polite" aria-atomic="true">{s.announcement?.text ?? ''}</p>
          <header className="rec-live__top">
            <button type="button" className="rd-back rec-round-btn rec-live__back" onClick={props.onBack} aria-label="Back (keeps recording)">
              <Icon name="arrow-left" size={20} />
            </button>
            <div className="rec-live__timer" role="timer" aria-label={`Elapsed ${formatClock(live.elapsedMs / 1000)}`}>
              {formatLiveClock(live.elapsedMs)}
            </div>
            <button
              type="button"
              className="rd-back rec-round-btn rec-live__expand"
              onClick={() => setDetailsOpen(open => !open)}
              aria-expanded={detailsOpen}
              aria-label={detailsOpen ? 'Hide run details' : 'Show run details'}
            >
              <ExpandIcon open={detailsOpen} />
            </button>
          </header>
          <div className="rec-live__status">
            <span className={`rec-chip rec-chip--${chip.tone}`}>{chip.text}</span>
            {paused ? <span className="rec-chip rec-chip--paused">Paused</span> : null}
            {!paused && live.autoPaused ? <span className="rec-chip rec-chip--paused">Auto-paused</span> : null}
          </div>

          {detailsOpen ? (
            <section className="rec-live__details" aria-label="Run details">
              <dl className="rec-stats rec-live__stats">
                <Stat big label="Distance" value={formatDistanceKm(live.distanceM)} />
                <Stat big label="Moving time" value={formatClock(live.movingMs / 1000)} />
                <Stat label="Current pace" value={formatPacePerKm(live.currentPaceSPerKm)} />
                <Stat label="Average pace" value={formatPacePerKm(live.avgPaceSPerKm)} />
                <Stat label="Elapsed" value={formatClock(live.elapsedMs / 1000)} />
                {split ? <Stat label={`${distanceUnitLabel() === 'mi' ? 'Mi' : 'Km'} ${split.index} pace`} value={formatPacePerKm(split.paceSPerKm)} /> : null}
                {s.heartRateBpm !== null ? <Stat label="Heart rate" value={`${s.heartRateBpm} bpm`} /> : null}
              </dl>
              {props.heartRate?.available ? (
                <div className="rec-controls">
                  {props.heartRate.connected
                    ? <button type="button" className="rd-btn rd-btn--ghost" onClick={props.heartRate.onDisconnect}>Disconnect {props.heartRate.connected}</button>
                    : <button type="button" className="rd-btn rd-btn--ghost" disabled={props.heartRate.busy} onClick={props.heartRate.onConnect}>{props.heartRate.busy ? 'Looking for straps…' : 'Connect heart-rate strap'}</button>}
                </div>
              ) : null}
              {props.heartRate?.error ? <p className="rd-note" role="alert">{props.heartRate.error}</p> : null}
              <div className="rec-live__map-wrap">
                {mapState === 'failed'
                  ? <LiveRoute snapshot={s} />
                  : (
                    <Suspense fallback={<div className="rec-map-fallback rec-map-fallback--card" aria-hidden="true" />}>
                      <LiveRecordMap
                        key={mapDark ? 'dark' : 'light'}
                        position={s.lastFix}
                        points={s.points}
                        dark={mapDark}
                        onReady={() => setMapState('ready')}
                        onFail={() => setMapState('failed')}
                      />
                    </Suspense>
                  )}
              </div>
              {live.completedSplits.length > 0 ? (
                <section className="rd-card" aria-labelledby="rec-splits-title">
                  <h2 id="rec-splits-title" className="rd-h2">Splits</h2>
                  <ol className="rec-splits">
                    {[...live.completedSplits].reverse().map(sp => (
                      <li key={sp.index}><span>Km {sp.index}</span><span>{formatPacePerKm(sp.paceSPerKm)}</span><span>{formatClock(sp.movingMs / 1000)}</span></li>
                    ))}
                  </ol>
                </section>
              ) : null}
              <div className="rec-controls rec-live__actions">
                <button type="button" className="rd-btn rec-btn--finish rec-btn--big" onClick={props.onFinish}>Finish</button>
                <button type="button" className="rd-btn rd-btn--danger-ghost rec-btn--big" onClick={props.onDiscard}>Discard {recordingNoun}</button>
              </div>
            </section>
          ) : (
            <section className="rec-live__primary" aria-label="Live stats">
              <div className="rec-live__pace">
                <div className="rec-live__big rec-live__pace-value">{paceValue(split?.paceSPerKm ?? null)}</div>
                <div className="rec-live__label">Split avg. pace ({paceUnitLabel()})</div>
              </div>
              <div className="rec-live__distance">
                <div className="rec-live__big rec-live__distance-value">{distanceValue(live.distanceM)}</div>
                <div className="rec-live__label">Distance ({distanceUnitLabel()})</div>
              </div>
              <section className="rec-live__splits" aria-label={`Splits (${distanceUnitLabel()}). ${splitBarsSummary(live)}`}>
                <ol className="rec-live__split-list" aria-hidden="true">
                  {bars.map(bar => (
                    <li key={bar.key} className={`rec-live__split rec-live__split--${bar.state}`}>
                      <span className="rec-live__split-pace">{bar.pace ?? ''}</span>
                      <span className="rec-live__split-bar" />
                    </li>
                  ))}
                </ol>
                <div className="rec-live__label">Splits ({distanceUnitLabel()})</div>
              </section>
            </section>
          )}

          <footer className="rec-live__bottom">
            {locationOffNote(s.locationError) ? <p className="rec-banner rec-banner--warn" role="alert">{locationOffNote(s.locationError)}</p> : null}
            {s.recovered && !s.backgroundRecording ? <p className="rec-banner">Recovered after the page closed. The time it was closed isn’t counted.</p> : null}
            <p className={`rec-live__note${note.warn ? ' rec-live__note--warn' : ''}`}>{note.text}</p>
            <button
              type="button"
              className="rec-live__pause"
              onClick={paused ? props.onResume : props.onPause}
            >
              {paused ? <PlayIcon /> : <PauseIcon />}
              <span>{paused ? 'Resume' : 'Pause'}</span>
            </button>
          </footer>
        </main>
      </div>
    )
  }

  // ─── Pre-start (sample_start_run) ─────────────────────────────────────────
  let classicBody: React.ReactNode = null
  if (s.phase === 'finished' && s.result) {
    const sum = s.result.processed.summary
    const r = props.review
    const finishedType = s.result.activityType
    const finishedNoun = finishedType === 'walk' ? 'walk' : 'run'
    classicBody = (
      <section className="rd-card" aria-labelledby="rec-review-title">
        <h2 id="rec-review-title" className="rd-h2">Save your {finishedNoun}</h2>
        <dl className="rec-stats">
          <Stat big label="Distance" value={formatDistanceKm(sum.distanceM)} />
          <Stat big label="Moving time" value={formatClock(sum.movingMs / 1000)} />
          <Stat label="Average pace" value={formatPacePerKm(sum.avgPaceSPerKm)} />
          <Stat label="Elapsed" value={formatClock(sum.elapsedMs / 1000)} />
        </dl>
        {!sum.hasRoute ? <p className="rd-note">No GPS route was recorded, so only the time is saved.</p> : null}
        {r.canSave ? (
          <form className="rd-form rec-form" onSubmit={(e) => { e.preventDefault(); r.onSave() }}>
            <label className="rd-field">
              <span>Title</span>
              <input type="text" value={r.title} placeholder={r.defaultTitle} maxLength={80} onChange={e => r.onTitle(e.target.value)} autoComplete="off" />
            </label>
            <label className="rd-field">
              <span>Notes</span>
              <textarea value={r.notes} maxLength={500} rows={3} onChange={e => r.onNotes(e.target.value)} />
            </label>
            <label className="rd-field">
              <span>Effort (RPE 1–10)</span>
              <select value={r.rpe} onChange={e => r.onRpe(e.target.value)}>
                {RPE_OPTIONS.map(v => <option key={v} value={v}>{v === '' ? 'Not set' : v}</option>)}
              </select>
            </label>
            {r.error ? <p role="alert" className="rd-form__error">{r.error}</p> : null}
            <div className="rec-controls">
              <button type="button" className="rd-btn rd-btn--danger-ghost" onClick={props.onDiscard}>Discard</button>
              <button type="submit" className="rd-btn rec-btn--primary" disabled={r.saving}>{r.saving ? 'Saving…' : `Save ${finishedNoun}`}</button>
            </div>
          </form>
        ) : (
          <>
            <p className="rd-note">{sum.exceedsLimits ? 'Activities longer than 200 km or 24 hours can’t be saved.' : 'Nothing was recorded long enough to save.'}</p>
            <div className="rec-controls">
              <button type="button" className="rd-btn rd-btn--danger" onClick={props.onDiscard}>Discard</button>
            </div>
          </>
        )}
      </section>
    )
  } else if (saved === 'checking') {
    classicBody = <p className="rd-note" role="status">Checking for an unfinished run…</p>
  } else if (saved) {
    const savedNoun = saved.meta.activityType === 'walk' ? 'walk' : 'run'
    classicBody = (
      <section className="rd-card" aria-labelledby="rec-recover-title">
        <h2 id="rec-recover-title" className="rd-h2">Unfinished {savedNoun}</h2>
        <p className="rd-note">A {savedNoun} you started {recoveredWhen(saved.meta.startedAtWall, props.nowWall)} wasn’t finished, probably because the page closed. Everything up to then is saved.</p>
        <div className="rec-controls">
          <button type="button" className="rd-btn rec-btn--primary" onClick={() => props.onRecover(true)}>Keep recording</button>
          <button type="button" className="rd-btn rd-btn--ghost" onClick={() => props.onRecover(false)}>Finish and save</button>
          <button type="button" className="rd-btn rd-btn--danger-ghost" onClick={props.onDiscardSaved}>Discard</button>
        </div>
      </section>
    )
  } else if (problem) {
    classicBody = (
      <section className="rd-card" role="alert" aria-labelledby="rec-problem-title">
        <h2 id="rec-problem-title" className="rd-h2">{problem.title}</h2>
        <p className="rd-note">{problem.body}</p>
        {problem.action && props.onProblemAction ? (
          <div className="rec-controls">
            <button type="button" className="rd-btn" onClick={() => { if (problem.action) props.onProblemAction?.(problem.action.kind) }}>{problem.action.label}</button>
          </div>
        ) : null}
      </section>
    )
  }

  if (classicBody) {
    return (
      <div className="rd-page rec-page">
        <header className="rd-header">
          <button type="button" className="rd-back" onClick={props.onBack} aria-label="Back">
            <Icon name="arrow-left" size={20} />
          </button>
          <div className="rd-header__text">
            <h1 className="rd-title">{s.phase === 'finished'
              ? `${s.result?.activityType === 'walk' ? 'Walk' : 'Run'} finished`
              : `Record a ${props.activityType === 'walk' ? 'walk' : 'run'}`}</h1>
          </div>
        </header>
        <p className="sr-only" aria-live="polite" aria-atomic="true">{s.announcement?.text ?? ''}</p>
        <main id="main-content" tabIndex={-1} className="rd-main">{classicBody}</main>
      </div>
    )
  }

  // Start screen: map backdrop, ready card, sheet with activity type + Start.
  const ready = s.signal === 'ready'
  const chosenNoun = props.activityType === 'walk' ? 'walk' : 'run'
  return (
    <div className="rd-page rec-page rec-start">
      <div className="rec-start__map">
        <MapBackdrop snapshot={s} dark={mapDark} mapState={mapState} setMapState={setMapState} />
        <div className="rec-start__shade" aria-hidden="true" />
      </div>
      <main id="main-content" tabIndex={-1} className="rec-start__ui">
        <h1 className="sr-only">Record a {chosenNoun}</h1>
        <p className="sr-only" aria-live="polite" aria-atomic="true">{s.announcement?.text ?? ''}</p>
        <header className="rec-start__top">
          <button type="button" className="rd-back rec-round-btn rec-start__back" onClick={props.onBack} aria-label="Back">
            <Icon name="arrow-left" size={20} />
          </button>
          <div className="rec-start__status">
            <span className={`rec-chip rec-chip--${chip.tone} rec-chip--float`} role="status">{chip.text}</span>
          </div>
        </header>

        <div className="rec-start__spacer" />

        <section className="rec-start__card" aria-label="Run summary before starting">
          <div className="rec-start__stat">
            <span className="rec-start__stat-value">{formatShortClock(0)}</span>
            <span className="rec-start__stat-label">Time</span>
          </div>
          <div className="rec-start__stat">
            <span className="rec-start__stat-value">{paceValue(null)}</span>
            <span className="rec-start__stat-label">Avg. pace ({paceUnitLabel()})</span>
          </div>
          <div className="rec-start__stat">
            <span className="rec-start__stat-value">{distanceValue(0)}</span>
            <span className="rec-start__stat-label">Distance ({distanceUnitLabel()})</span>
          </div>
        </section>

        <section className="rec-sheet" aria-label={`Start a ${chosenNoun}`}>
          <div className="rec-sheet__grip" aria-hidden="true" />
          <div role="group" aria-label="Activity type" className="rec-type rec-type--sheet">
            {(['run', 'walk'] as const).map(type => (
              <button
                key={type}
                type="button"
                aria-pressed={props.activityType === type}
                className={`rec-type__btn${props.activityType === type ? ' rec-type__btn--active' : ''}`}
                onClick={() => props.onActivityType(type)}
              >
                <span className="rec-type__icon" aria-hidden="true"><Icon name={type === 'run' ? 'running' : 'walk'} size={20} /></span>
                <span>{type === 'run' ? 'Run' : 'Walk'}</span>
                {props.activityType === type ? <span className="rec-type__check" aria-hidden="true"><Icon name="check" size={12} /></span> : null}
              </button>
            ))}
          </div>

          {props.android?.battery ? (
            <section className={`rec-sheet__notice${props.android.battery.severity === 'restricted' ? ' rec-card--warn' : ''}`} aria-labelledby="rec-battery-title">
              <h2 id="rec-battery-title" className="rec-sheet__h2">{props.android.battery.title}</h2>
              <p className="rec-note">{props.android.battery.body}</p>
              <ol className="rec-steps">
                {props.android.battery.guidance.steps.map(step => <li key={step}>{step}</li>)}
              </ol>
              <div className="rec-controls">
                <button type="button" className="rd-btn rd-btn--ghost" onClick={props.android.onAppSettings}>App settings</button>
                <button type="button" className="rd-btn rd-btn--ghost" onClick={props.android.onBattery}>Battery optimisation</button>
              </div>
            </section>
          ) : null}

          {!ready ? <p className="rec-sheet__hint">You can start now; distance counts from the first good GPS fix.</p> : null}

          <div className="rec-start__cta-wrap">
            <button type="button" className="rec-start__cta" onClick={props.onStart} aria-label={`Start ${chosenNoun}`}>
              <span className="rec-start__cta-circle" aria-hidden="true"><PlayIcon /></span>
              <span className="rec-start__cta-label">Start</span>
            </button>
          </div>

          <details className="rec-start__more">
            <summary>Before you start</summary>
            <div className="rec-start__more-body">
              <h2 className="rec-sheet__h2" {...headingTap}>Before you start</h2>
              {s.backgroundRecording ? (
                <ul className="rec-tips">
                  <li>You can lock the screen and put your phone away: Trakio keeps recording and shows a notification.</li>
                  <li>Start outdoors with a clear view of the sky, and wait for “GPS ready” for the most accurate distance.</li>
                  <li>Don’t swipe Trakio away from recent apps while you record; if your phone closes it anyway, reopen Trakio to recover the {chosenNoun}.</li>
                </ul>
              ) : (
                <ul className="rec-tips">
                  <li>Keep Trakio open and the screen on. Browsers stop GPS when the screen locks or you switch apps; that time is shown as a gap, not guessed.</li>
                  <li>Start outdoors with a clear view of the sky, and wait for “GPS ready” for the most accurate distance.</li>
                  <li>For screen-locked runs, use the Trakio Android app.</li>
                </ul>
              )}
              {props.onHelp ? <p className="rd-note"><button type="button" className="rd-link" onClick={props.onHelp}>How recording works</button></p> : null}
              <label className="rec-toggle">
                <input type="checkbox" checked={s.autoPause} onChange={e => props.onAutoPause(e.target.checked)} />
                <span>Auto-pause when I stop</span>
              </label>
            </div>
          </details>
        </section>
      </main>
    </div>
  )
}
