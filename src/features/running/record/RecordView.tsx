import { useMemo, useRef } from 'react'
import type { RecorderSnapshot } from '../../../lib/running/recorder'
import type { ActivityType } from '../../../lib/running/activityRecord'
import type { SavedRecording } from '../../../lib/offline/recordingStore'
import RouteDiagram from '../detail/RouteDiagram'
import { formatClock, formatDistanceKm, formatPacePerKm, routeGeometry } from '../detail/runDetailModel'
import { DIAGNOSTICS_TAPS, gpsChip, locationOffNote, recordingNote, recoveredWhen, type Problem } from './recordModel'
import type { BatteryWarning } from './oemGuidance'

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

function LiveRoute({ snapshot }: { snapshot: RecorderSnapshot }) {
  const geometry = useMemo(() => routeGeometry(snapshot.points, 600, 24, 600), [snapshot.points])
  if (!geometry) return <div className="rd-card rec-route rec-route--empty">Your route appears here once GPS is moving.</div>
  return (
    <div className="rd-card rec-route">
      <RouteDiagram geometry={geometry} label={`Route so far, ${geometry.paths.length} section${geometry.paths.length === 1 ? '' : 's'}.`} />
    </div>
  )
}

const RPE_OPTIONS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']

export default function RecordView(props: RecordViewProps) {
  const { snapshot: s, problem, saved } = props
  const chip = gpsChip(s.signal, s.accuracyM)
  const live = s.live
  const recording = s.phase === 'recording' || s.phase === 'paused'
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

  let body: React.ReactNode
  if (s.phase === 'finished' && s.result) {
    const sum = s.result.processed.summary
    const r = props.review
    const finishedType = s.result.activityType
    const finishedNoun = finishedType === 'walk' ? 'walk' : 'run'
    body = (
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
  } else if (recording && live) {
    const split = live.currentSplit
    const recordingNoun = s.activityType === 'walk' ? 'walk' : 'run'
    const note = recordingNote(s.backgroundRecording, s.wakeLock, props.android?.notificationsOff ?? false, s.platform === 'ios' ? 'ios' : s.platform === 'android' ? 'android' : 'web')
    body = (
      <>
        <p className={`rec-banner${note.warn ? ' rec-banner--warn' : ''}`}>{note.text}</p>
        {locationOffNote(s.locationError) ? <p className="rec-banner rec-banner--warn" role="alert">{locationOffNote(s.locationError)}</p> : null}
        {s.recovered && !s.backgroundRecording ? <p className="rec-banner">Recovered after the page closed. The time it was closed isn’t counted.</p> : null}
        <div className="rec-status">
          <span className={`rec-chip rec-chip--${chip.tone}`}>{chip.text}</span>
          {s.phase === 'paused' ? <span className="rec-chip rec-chip--paused">Paused</span> : null}
          {s.phase === 'recording' && live.autoPaused ? <span className="rec-chip rec-chip--paused">Auto-paused</span> : null}
        </div>
        <section className="rd-card" aria-label="Live stats">
          <dl className="rec-stats">
            <Stat big label="Distance" value={formatDistanceKm(live.distanceM)} />
            <Stat big label="Moving time" value={formatClock(live.movingMs / 1000)} />
            <Stat label="Current pace" value={formatPacePerKm(live.currentPaceSPerKm)} />
            <Stat label="Average pace" value={formatPacePerKm(live.avgPaceSPerKm)} />
            <Stat label="Elapsed" value={formatClock(live.elapsedMs / 1000)} />
            {split ? <Stat label={`Km ${split.index} pace`} value={formatPacePerKm(split.paceSPerKm)} /> : null}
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
        </section>
        <div className="rec-controls rec-controls--main">
          {s.phase === 'paused'
            ? <button type="button" className="rd-btn rec-btn--primary rec-btn--big" onClick={props.onResume}>Resume</button>
            : <button type="button" className="rd-btn rd-btn--ghost rec-btn--big" onClick={props.onPause}>Pause</button>}
          <button type="button" className="rd-btn rec-btn--finish rec-btn--big" onClick={props.onFinish}>Finish</button>
        </div>
        <LiveRoute snapshot={s} />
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
        <div className="rec-controls">
          <button type="button" className="rd-btn rd-btn--danger-ghost" onClick={props.onDiscard}>Discard {recordingNoun}</button>
        </div>
      </>
    )
  } else if (saved === 'checking') {
    body = <p className="rd-note" role="status">Checking for an unfinished run…</p>
  } else if (saved) {
    const savedNoun = saved.meta.activityType === 'walk' ? 'walk' : 'run'
    body = (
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
    body = (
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
  } else {
    const ready = s.signal === 'ready'
    const chosenNoun = props.activityType === 'walk' ? 'walk' : 'run'
    body = (
      <>
        <div className="rec-status"><span className={`rec-chip rec-chip--${chip.tone}`} role="status">{chip.text}</span></div>
        <section className="rd-card">
          <h2 className="rd-h2" {...headingTap}>Before you start</h2>
          <div role="group" aria-label="Activity type" className="rec-type">
            {(['run', 'walk'] as const).map(type => (
              <button
                key={type}
                type="button"
                aria-pressed={props.activityType === type}
                className={`rec-type__btn${props.activityType === type ? ' rec-type__btn--active' : ''}`}
                onClick={() => props.onActivityType(type)}
              >
                {type === 'run' ? '🏃 Run' : '🚶 Walk'}
              </button>
            ))}
          </div>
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
        </section>
        {props.android?.battery ? (
          <section className={`rd-card${props.android.battery.severity === 'restricted' ? ' rec-card--warn' : ''}`} aria-labelledby="rec-battery-title">
            <h2 id="rec-battery-title" className="rd-h2">{props.android.battery.title}</h2>
            <p className="rd-note">{props.android.battery.body}</p>
            <ol className="rec-steps">
              {props.android.battery.guidance.steps.map(step => <li key={step}>{step}</li>)}
            </ol>
            <div className="rec-controls">
              <button type="button" className="rd-btn rd-btn--ghost" onClick={props.android.onAppSettings}>App settings</button>
              <button type="button" className="rd-btn rd-btn--ghost" onClick={props.android.onBattery}>Battery optimisation</button>
            </div>
          </section>
        ) : null}
        <div className="rec-controls rec-controls--main">
          <button type="button" className="rd-btn rec-btn--primary rec-btn--big" onClick={props.onStart}>Start</button>
        </div>
        {!ready ? <p className="rd-note rec-center">You can start now; distance counts from the first good GPS fix.</p> : null}
      </>
    )
  }

  return (
    <div className="rd-page rec-page">
      <header className="rd-header">
        <button type="button" className="rd-back" onClick={props.onBack} aria-label={recording ? 'Back (keeps recording)' : 'Back'}>
          <span aria-hidden="true">←</span>
        </button>
        <div className="rd-header__text">
          <h1 className="rd-title">{recording
            ? (s.phase === 'paused' ? 'Paused' : 'Recording')
            : s.phase === 'finished'
              ? `${s.result?.activityType === 'walk' ? 'Walk' : 'Run'} finished`
              : `Record a ${props.activityType === 'walk' ? 'walk' : 'run'}`}</h1>
        </div>
      </header>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{s.announcement?.text ?? ''}</p>
      <main id="main-content" tabIndex={-1} className="rd-main">{body}</main>
    </div>
  )
}
