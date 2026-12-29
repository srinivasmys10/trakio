import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useRunPlan } from '../data'
import { RunLogDialog, RunningPanel } from '../ui'
import { modePath } from '../registry'
import type { ModeRunSession } from '../marathon'
import { addDays, cx, fmt } from '../format'
import { useMode } from '../ModeContext'
import { runStress, type RunStressReading } from './model'

import { GaugeDial } from './GaugeShared'

// ─── Running: Run Stress ─────────────────────────────────────────────────────

function stressToneClass(stress: RunStressReading): 'green' | 'amber' | 'coral' | 'red' {
  return stress.tone === 'green' ? 'green' : stress.tone === 'amber' ? 'amber' : stress.tone === 'coral' ? 'coral' : 'red'
}

function stressAdviceForSession(stress: RunStressReading, isLong: boolean): string {
  if (stress.level === 'low') return 'As planned'
  if (stress.level === 'steady') return isLong ? 'Keep it relaxed' : 'Keep it easy'
  if (stress.level === 'elevated') return isLong ? 'Shorten by a fifth' : 'Trim or swap to easy'
  return isLong ? 'Walk or rest instead' : 'Rest or easy jog'
}

export function GaugeRunningPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const windowStart = addDays(today, -6)
  const recent = runs.history.filter(entry => entry.date >= windowStart && entry.date <= today)
  const stress = runStress(recent)
  const upcoming = runs.sessions
    .filter(session => !session.isRest && session.date >= today && !runs.isDone(session.date))
    .slice(0, 4)

  return (
    <article className="gg-screen" aria-labelledby="gg-running-title">
      <header className="gg-hero">
        <div className="gg-hero__copy">
          <p className="gg-kicker">Run Stress · 7 days to {fmt(today, { day: 'numeric', month: 'short' })}</p>
          <h1 id="gg-running-title" className="gg-display">Run <em>stress</em></h1>
          <p className="gg-lede">
            The running side of the gauge. Distance and pace from your last seven days become a load
            reading, with a plain steer on the next session before you lace up.
          </p>
          <div className="gg-hero__chips">
            <span className="gg-chiplet"><b>{stress.runs}</b> {stress.runs === 1 ? 'run' : 'runs'} in 7 days</span>
            <span className="gg-chiplet"><b>{stress.km}</b> km covered</span>
            <span className="gg-chiplet"><b>{runs.active ? runs.planName : 'No plan'}</b></span>
          </div>
        </div>
        <div className="gg-hero__dial">
          <GaugeDial
            score={recent.length > 0 ? stress.score : null}
            caption="RUN STRESS"
            emptyCaption={runs.loading ? 'LOADING' : 'NO RUNS'}
            tone={stress.tone}
          />
          <p className="gg-hero__verdict">
            {recent.length > 0 ? <><span className={`gg-dot gg-dot--${stress.tone}`} aria-hidden="true" />{stress.label}</> : 'Nothing to read yet'}
          </p>
        </div>
      </header>

      {runs.error ? (
        <div className="gg-state gg-state--error" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="gg-btn gg-btn--quiet" onClick={() => void runs.refetch()}>Try again</button>
        </div>
      ) : null}

      <div className="gg-grid">
        <div className="gg-stack">
          <section className={cx('gg-panel gg-stress', `gg-verdict--${stressToneClass(stress)}`)} aria-labelledby="gg-stress-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">Last seven days</p>
                <h2 id="gg-stress-title" className="gg-h2">{recent.length > 0 ? stress.label : 'No runs yet'}</h2>
              </div>
              {recent.length > 0 ? <span className={`gg-badge gg-badge--${stressToneClass(stress)}`}>{stress.score}/100</span> : null}
            </header>
            <div className="gg-stress__meter" role="img" aria-label={`Run stress score ${recent.length > 0 ? stress.score : 0} out of 100`}>
              <span className="gg-stress__zone gg-stress__zone--green" />
              <span className="gg-stress__zone gg-stress__zone--amber" />
              <span className="gg-stress__zone gg-stress__zone--coral" />
              <span className="gg-stress__zone gg-stress__zone--red" />
              <i className="gg-stress__needle" style={{ left: `${recent.length > 0 ? stress.score : 0}%` }} />
            </div>
            <div className="gg-stress__scale" aria-hidden="true">
              <span>Fresh</span><span>Steady</span><span>Elevated</span><span>Overloaded</span>
            </div>
            <p className="gg-verdict__summary">
              {recent.length > 0 ? stress.summary : 'Log a run below and this dial will read your seven-day load.'}
            </p>
            <p className="gg-verdict__advice">
              {recent.length > 0
                ? stress.advice
                : 'Free runs and logged plan sessions both count toward run stress.'}
            </p>
            <dl className="gg-stress__facts">
              <div><dt>Runs</dt><dd>{stress.runs}</dd></div>
              <div><dt>Total km</dt><dd>{stress.km}</dd></div>
              <div><dt>Longest run</dt><dd>{stress.longestKm}<small> km</small></dd></div>
              <div><dt>Window</dt><dd>7<small> days</small></dd></div>
            </dl>
          </section>

          <section className="gg-panel" aria-labelledby="gg-next-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">{runs.active ? `${runs.planName} · week ${runs.currentWeek} of ${runs.totalWeeks}` : 'Open running'}</p>
                <h2 id="gg-next-title" className="gg-h2">Next sessions</h2>
              </div>
              {runs.active ? (
                <button type="button" className="gg-btn gg-btn--ghost" onClick={() => void runs.stop()}>Stop plan</button>
              ) : null}
            </header>
            {runs.active ? (
              <>
                <div className="gg-planmeta">
                  <span>{runs.done}/{runs.total} sessions done</span>
                  <span>{runs.pct}% complete</span>
                  {runs.daysToRace !== null ? <span><b>{Math.max(0, runs.daysToRace)}</b> days to race</span> : null}
                  <span className="gg-progress">{runs.planName}</span>
                </div>
                <div className="gg-progressbar" role="img" aria-label={`${runs.pct}% of running plan complete`}>
                  <i style={{ width: `${runs.pct}%` }} />
                </div>
                {upcoming.length === 0 ? (
                  <p className="gg-note">Every remaining session is logged or the plan is complete. Stop the plan to choose another.</p>
                ) : (
                  <ul className="gg-sessionlist">
                    {upcoming.map(session => (
                      <li key={session.date} className={cx('gg-sessionrow', session.date === today && 'is-today')}>
                        <span className="gg-sessionrow__date">
                          <b>{fmt(session.date, { weekday: 'short' })}</b>
                          <small>{fmt(session.date, { day: 'numeric', month: 'short' })}</small>
                        </span>
                        <span className="gg-sessionrow__body">
                          <b>{session.title}</b>
                          <small>
                            {session.date === today ? 'Today · ' : ''}
                            {session.km ? `${session.km} km · ` : ''}
                            {stressAdviceForSession(stress, session.isLong)}
                          </small>
                        </span>
                        <button
                          type="button"
                          className="gg-btn gg-btn--small"
                          onClick={() => setLogSession(session)}
                          aria-label={`${runs.isDone(session.date) ? 'Edit log' : 'Log run'} for ${session.title}`}
                        >
                          {runs.isDone(session.date) ? 'Edit log' : 'Log run'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <p className="gg-verdict__summary">
                  {runs.loading ? 'Checking your running plan…' : 'No running plan is active.'}
                </p>
                <p className="gg-note">
                  Start one from the catalogue below, or log any free run — every run still feeds the stress dial.
                  Once a plan is active, its next sessions appear here with a plain reading.
                </p>
              </>
            )}
          </section>

          <RunningPanel runs={runs} showCatalogue={!runs.active} showStats={false} historyLimit={8} />
        </div>

        <aside className="gg-stack">
          <section className="gg-panel" aria-labelledby="gg-runcount-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">How it adds up</p>
                <h2 id="gg-runcount-title" className="gg-h2">Stress inputs</h2>
              </div>
            </header>
            <dl className="gg-facts">
              <div>
                <dt>Runs in 7 days</dt>
                <dd>{stress.runs}<small> runs</small></dd>
                <span className="gg-factbar"><span className="gg-echo gg-echo--green" aria-hidden="true"><i style={{ width: `${Math.min(100, stress.runs * 20)}%` }} /></span></span>
              </div>
              <div>
                <dt>Distance load</dt>
                <dd>{stress.km}<small> km</small></dd>
                <span className="gg-factbar"><span className="gg-echo gg-echo--green" aria-hidden="true"><i style={{ width: `${Math.min(100, stress.km * 3.5)}%` }} /></span></span>
              </div>
              <div>
                <dt>Pace intensity</dt>
                <dd>{recent.filter(entry => (entry.durationS ?? 0) > 0 && (entry.distanceM ?? 0) > 0).length > 0 ? 'Counted' : '—'}</dd>
                <span className="gg-factbar"><span className="gg-echo gg-echo--amber" aria-hidden="true"><i style={{ width: `${recent.length ? 55 : 0}%` }} /></span></span>
              </div>
              <div>
                <dt>Plan load</dt>
                <dd>{runs.active ? `${runs.currentWeek}/${runs.totalWeeks}` : 'Free'}<small> {runs.active ? 'wk' : ''}</small></dd>
                <span className="gg-factbar"><span className="gg-echo gg-echo--green" aria-hidden="true"><i style={{ width: runs.active && runs.totalWeeks ? `${Math.round((runs.currentWeek / runs.totalWeeks) * 100)}%` : '0%' }} /></span></span>
              </div>
            </dl>
            <p className="gg-note">
              Each run adds roughly 3.6 points per kilometre, lifted by faster pace (up to 1.4×) or eased
              for very slow jogs. Every measured run adds two points of tissue load.
            </p>
            <p className="gg-note">
              This is a training-load prompt, not a diagnosis. Persistent pain or unusual fatigue deserves a clinician, not a dial.
            </p>
          </section>

          <section className="gg-panel" aria-labelledby="gg-nextstep-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">Between sessions</p>
                <h2 id="gg-nextstep-title" className="gg-h2">Next step</h2>
              </div>
            </header>
            <p className="gg-verdict__summary">
              {stress.level === 'low'
                ? 'Green board on the run side too — keep the next quality session as written.'
                : stress.level === 'steady'
                  ? 'Hold the plan, keep easy days easy, and re-read after your next run.'
                  : stress.level === 'elevated'
                    ? 'Make the next hard run shorter or swap it for an easy effort. Re-read the stress dial tomorrow.'
                    : 'Back off now: rest or a short easy jog, and protect sleep before the next quality session.'}
            </p>
            <div className="gg-actions">
              <Link to={modePath('gauge', 'today')} className="gg-btn gg-btn--quiet">Check readiness</Link>
              <Link to={modePath('gauge', 'library')} className="gg-btn gg-btn--ghost">Recovery shelf</Link>
            </div>
          </section>
        </aside>
      </div>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Run Stress" onClose={() => setLogSession(null)} />
    </article>
  )
}
