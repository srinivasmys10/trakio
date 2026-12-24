import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMode } from '../ModeContext'
import { entryLine, logLine, useRunPlan, type RunPlan } from '../data'
import { FreeRunDialog, RunLogDialog, StartPlanDialog } from '../ui'
import { formatPace, paceSecondsPerKm } from '../../lib/runLogs'
import type { FreeRun } from '../../lib/running'
import { DOW_SHORT, cx, fmt, plural } from '../format'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { RUNNING_TRIALS, useLabState, type RunningTrialDef } from './storage'

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function trialFinding(trial: RunningTrialDef, runs: RunPlan, stats: {
  totalKm: number
  averagePace: string
  timedRuns: number
  plannedKm: number
  doneKm: number
}): string {
  if (trial.id === 'consistency') {
    if (!runs.active) return 'No plan active yet — start one below or log runs to build the evidence.'
    const week = runs.weekInfo(runs.currentWeek)
    return `${runs.done} of ${runs.total} planned sessions completed (${runs.pct}%).${week ? ` Current week: ${week.focus}.` : ''}`
  }
  if (trial.id === 'distance') {
    const planPart = runs.active
      ? ` Plan km: ${stats.doneKm.toFixed(1)} of ${stats.plannedKm.toFixed(1)} completed.`
      : ''
    return `${stats.totalKm.toFixed(1)} km logged across ${plural(runs.history.length, 'run')}.${planPart}`
  }
  return stats.averagePace
    ? `${stats.averagePace} average pace across ${plural(stats.timedRuns, 'timed run')}.`
    : 'Log a distance and a duration on a run to see average pace here.'
}

function SessionRow({
  session,
  runs,
  onLog,
}: {
  session: ModeRunSession
  runs: RunPlan
  onLog: (session: ModeRunSession) => void
}) {
  const done = runs.isDone(session.date)
  const log = runs.logFor(session.date)
  return (
    <li className={cx('fl-trialrow', done && 'is-done', session.isRest && 'is-rest')}>
      <span className="fl-trialrow__day">
        <b>{DOW_SHORT[session.dayOfWeek - 1]}</b>
        <small>{fmt(session.date, { day: 'numeric', month: 'short' })}</small>
      </span>
      <span className="fl-trialrow__main">
        <b>{session.title}</b>
        <small>
          {session.isRest
            ? 'Rest and recover'
            : done
              ? log ? logLine(runs, session.date) : 'Done'
              : sessionTargets(session)}
        </small>
      </span>
      {session.isRest ? (
        <span className="fl-trialrow__rest">Rest</span>
      ) : (
        <button
          type="button"
          className="fl-btn fl-btn--small"
          onClick={() => onLog(session)}
          aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}
        >
          {done ? 'Edit log' : 'Log run'}
        </button>
      )}
    </li>
  )
}

export function FieldLabTrialsPage() {
  const { today, userId } = useMode()
  const [lab, updateLab] = useLabState(userId)
  const runs = useRunPlan(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [freeOpen, setFreeOpen] = useState(false)
  const [editingFree, setEditingFree] = useState<FreeRun | null>(null)
  const [startingPlan, setStartingPlan] = useState<string | null>(null)
  const [weekNum, setWeekNum] = useState<number | null>(null)

  const totalWeeks = Math.max(1, runs.totalWeeks)
  const currentWeek = Math.min(Math.max(1, weekNum ?? runs.currentWeek), totalWeeks)
  const week = runs.active ? runs.weekInfo(currentWeek) : null
  const sessions = runs.active ? runs.sessionsForWeek(currentWeek) : []

  const timedEntries = runs.history.filter(entry => entry.distanceM !== null && entry.durationS !== null && entry.distanceM > 0)
  const totalKm = round1(runs.history.reduce((sum, entry) => sum + (entry.distanceM ?? 0), 0) / 1000)
  const totalDistM = timedEntries.reduce((sum, entry) => sum + (entry.distanceM ?? 0), 0)
  const totalTimeS = timedEntries.reduce((sum, entry) => sum + (entry.durationS ?? 0), 0)
  const averagePace = totalDistM > 0 && totalTimeS > 0
    ? formatPace(paceSecondsPerKm({ distanceM: totalDistM, durationS: totalTimeS }))
    : ''
  const plannedKm = round1(runs.sessions.filter(session => !session.isRest).reduce((sum, session) => sum + (session.km ?? 0), 0))
  const doneKm = round1(runs.sessions.filter(session => !session.isRest && runs.isDone(session.date)).reduce((sum, session) => sum + (session.km ?? 0), 0))
  const stats = { totalKm, averagePace, timedRuns: timedEntries.length, plannedKm, doneKm }
  const enabledTrials = lab.runningTrials
  const checkInCount = lab.checkIns.length

  const toggleTrial = (id: string) => {
    updateLab(prev => ({
      ...prev,
      runningTrials: prev.runningTrials.includes(id)
        ? prev.runningTrials.filter(item => item !== id)
        : [...prev.runningTrials, id],
    }))
  }

  return (
    <article className="fl-page" aria-labelledby="fl-trials-title">
      <header className="fl-pagehead">
        <div>
          <p className="fl-kicker">Trials · running as evidence</p>
          <h1 id="fl-trials-title" className="fl-display">
            Trials.
          </h1>
          <p className="fl-lede">
            Your running plan and run history are the data. Switch on a running trial template to frame the numbers — or just log a run and see what accumulates.
          </p>
        </div>
        <dl className="fl-pagehead__stats">
          <div><dt>Runs</dt><dd>{runs.history.length}</dd></div>
          <div><dt>Km</dt><dd>{totalKm.toFixed(1)}</dd></div>
          <div><dt>Plan</dt><dd>{runs.active ? `${runs.pct}%` : '—'}</dd></div>
        </dl>
      </header>

      {runs.error ? (
        <div className="fl-errorcard" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => void runs.refetch()}>Try again</button>
        </div>
      ) : null}

      <section aria-labelledby="fl-running-trials-title">
        <div className="fl-sectionhead">
          <h2 id="fl-running-trials-title" className="fl-h2">Running trial templates</h2>
          <p className="fl-note">Toggles are saved to your account for your profile.</p>
        </div>
        <div className="fl-trials">
          {RUNNING_TRIALS.map(trial => {
            const on = enabledTrials.includes(trial.id)
            return (
              <article key={trial.id} className={cx('fl-trialcard', on && 'is-on')}>
                <div className="fl-trialcard__head">
                  <div>
                    <p className="fl-label">Optional trial</p>
                    <h3>{trial.title}</h3>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${on ? 'Switch off' : 'Switch on'} ${trial.title}`}
                    className={cx('fl-switch', on && 'is-on')}
                    onClick={() => toggleTrial(trial.id)}
                  >
                    <i aria-hidden="true" />
                  </button>
                </div>
                <p className="fl-trialcard__hyp">“{trial.hypothesis}”</p>
                <p className="fl-note fl-note--tiny">{trial.measure}</p>
                {on ? (
                  <div className="fl-trialcard__finding" aria-live="polite">
                    <span className="fl-label">Reading</span>
                    <p>{trialFinding(trial, runs, stats)}</p>
                  </div>
                ) : (
                  <p className="fl-trialcard__off">Switch on to read this trial from your real training.</p>
                )}
              </article>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="fl-running-plan-title">
        <div className="fl-sectionhead">
          <h2 id="fl-running-plan-title" className="fl-h2">Running plan</h2>
          {runs.active ? (
            <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => void runs.stop()}>
              Stop current plan
            </button>
          ) : null}
        </div>
        {runs.loading && !runs.active && runs.history.length === 0 ? (
          <div className="fl-card fl-emptyfl" role="status">
            <p className="fl-note">Loading your running plan…</p>
          </div>
        ) : !runs.active ? (
          <div className="fl-card fl-emptyfl">
            <p className="fl-note">
              No running plan active. Start one from the catalogue below, or log any run to begin building evidence. Local check-ins so far: {plural(checkInCount, 'entry', 'entries')}.
            </p>
          </div>
        ) : (
          <div className="fl-card fl-plan">
            <div className="fl-plan__head">
              <div>
                <p className="fl-eyebrow">
                  {runs.template?.goal ?? 'Running'} · {plural(totalWeeks, 'week')} · {runs.template?.level ?? 'Plan'}
                </p>
                <h3 className="fl-h3">{runs.planName}</h3>
                <p className="fl-note">
                  {runs.done} of {runs.total} sessions logged ({runs.pct}%).
                  {runs.raceDate && runs.daysToRace !== null
                    ? (runs.daysToRace > 0
                      ? ` ${plural(runs.daysToRace, 'day')} to race day, ${fmt(runs.raceDate, { day: 'numeric', month: 'long' })}.`
                      : runs.daysToRace === 0 ? ' Race day is today.' : ' Race day has passed.')
                    : ''}
                </p>
              </div>
              <div className="fl-plan__pct">
                <b>{runs.pct}%</b>
                <small>complete</small>
              </div>
            </div>
            <div className="fl-plan__bar" role="progressbar" aria-label="Running plan progress" aria-valuemin={0} aria-valuemax={runs.total || 1} aria-valuenow={runs.done}>
              <i style={{ width: `${Math.max(runs.pct, 1)}%` }} />
            </div>
            <div className="fl-pager" role="group" aria-label="Choose plan week">
              <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => setWeekNum(Math.max(1, currentWeek - 1))} disabled={currentWeek <= 1}>← Prev week</button>
              <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => setWeekNum(null)} disabled={currentWeek === runs.currentWeek}>This week</button>
              <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => setWeekNum(Math.min(totalWeeks, currentWeek + 1))} disabled={currentWeek >= totalWeeks}>Next week →</button>
            </div>
            <div className="fl-plan__week">
              <b>Week {currentWeek}</b>
              {week ? (
                <span>{week.phase} · {week.weeklyKm} km planned · {week.focus}</span>
              ) : null}
            </div>
            {sessions.length === 0 ? (
              <p className="fl-note">No sessions in this week of the plan.</p>
            ) : (
              <ul className="fl-trialrows">
                {sessions.map(session => (
                  <SessionRow key={session.date} session={session} runs={runs} onLog={setLogSession} />
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="fl-history-title">
        <div className="fl-sectionhead">
          <h2 id="fl-history-title" className="fl-h2">Run history · the evidence log</h2>
          <button type="button" className="fl-btn fl-btn--small" onClick={() => setFreeOpen(true)}>Log a run</button>
        </div>
        {runs.history.length === 0 ? (
          <p className="fl-note">No runs logged yet. Log a free run, or start a plan and log its sessions.</p>
        ) : (
          <ul className="fl-history">
            {runs.history.slice(0, 16).map(entry => (
              <li key={entry.key} className="fl-historyrow">
                <span className="fl-historyrow__date">{fmt(entry.date, { day: 'numeric', month: 'short' })}</span>
                <span className="fl-historyrow__main">
                  <b>{entry.title}</b>
                  <small>{entryLine(entry)}</small>
                </span>
                {entry.freeRun ? (
                  <span className="fl-historyrow__actions">
                    <button
                      type="button"
                      className="fl-btn fl-btn--ghost fl-btn--small"
                      onClick={() => setEditingFree(entry.freeRun)}
                      aria-label={`Edit free run on ${entry.date}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="fl-btn fl-btn--ghost fl-btn--small"
                      onClick={() => { if (entry.freeRun) void runs.deleteFreeRun(entry.freeRun) }}
                      aria-label={`Delete free run on ${entry.date}`}
                    >
                      Delete
                    </button>
                  </span>
                ) : (
                  <span className="fl-pill">Plan</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {runs.history.length > 16 ? (
          <p className="fl-note">Showing the 16 most recent of {plural(runs.history.length, 'run')}.</p>
        ) : null}
      </section>

      <section aria-labelledby="fl-catalogue-title">
        <div className="fl-sectionhead">
          <h2 id="fl-catalogue-title" className="fl-h2">Plan catalogue</h2>
          <p className="fl-note">Starting a plan replaces the active one; progress from the old plan is kept.</p>
        </div>
        <ul className="fl-catalogue">
          {runs.catalogue.map(plan => {
            const isActive = runs.template?.id === plan.id
            return (
              <li key={plan.id} className={cx('fl-catrow', isActive && 'is-active')}>
                <div className="fl-catrow__main">
                  <b>{plan.name}</b>
                  <small>{plan.goal} · {plural(plan.weeks, 'week')} · {plan.level}</small>
                  <p className="fl-note fl-note--tiny">{plan.description}</p>
                </div>
                <button
                  type="button"
                  className={cx('fl-btn fl-btn--small', isActive && 'fl-btn--ghost')}
                  onClick={() => setStartingPlan(plan.id)}
                  aria-label={isActive ? `Restart ${plan.name}` : `Start ${plan.name}`}
                >
                  {isActive ? 'Restart' : 'Start'}
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <p className="fl-note fl-note--tiny">
        Running plans and run logs come from your real Trakio data. Experiment toggles and check-ins are stored privately in your account and cached in this browser — nothing here is shared with other users or modes. <Link to="/fieldlab" className="fl-link">Back to today’s experiment →</Link>
      </p>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Field Lab trial" onClose={() => setLogSession(null)} />
      <FreeRunDialog runs={runs} open={freeOpen || editingFree !== null} run={editingFree} onClose={() => { setFreeOpen(false); setEditingFree(null) }} />
      <StartPlanDialog runs={runs} planId={startingPlan} onClose={() => setStartingPlan(null)} />
    </article>
  )
}
