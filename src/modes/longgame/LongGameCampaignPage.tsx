import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMode } from '../ModeContext'
import { logLine, useRunPlan, type RunPlan } from '../data'
import { FreeRunDialog, ModeModal, RunLogDialog, StartPlanDialog } from '../ui'
import type { FreeRun } from '../../lib/running'
import { DOW_SHORT, cx, fmt, pad2, plural, weekStartOf } from '../format'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { daysSince, lastPerformedISO } from './longGameData'

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

interface WeekCellData {
  weekNum: number
  phase: string
  phaseNum: number
  plannedKm: number
  loggedKm: number
  done: number
  total: number
  startDate: string | null
  endDate: string | null
}

function freeRunSummary(run: FreeRun): string {
  const parts: string[] = []
  if (typeof run.distanceM === 'number' && run.distanceM > 0) parts.push(`${round1(run.distanceM / 1000)} km`)
  if (typeof run.durationS === 'number' && run.durationS > 0) parts.push(`${Math.round(run.durationS / 60)} min`)
  const notes = run.notes?.trim()
  if (notes) parts.push(notes.length > 60 ? `${notes.slice(0, 57)}…` : notes)
  return parts.join(' · ') || 'Free run logged'
}

function CampaignSessionRow({
  session,
  runs,
  onLog,
}: {
  session: ModeRunSession
  runs: RunPlan
  onLog: (session: ModeRunSession) => void
}) {
  const done = runs.isDone(session.date)
  return (
    <li className={cx('lg-sessionrow', done && 'is-done', session.isRest && 'is-rest')}>
      <span className="lg-sessionrow__day">
        <b>{DOW_SHORT[session.dayOfWeek - 1]}</b>
        <small>{fmt(session.date, { day: 'numeric', month: 'short' })}</small>
      </span>
      <div className="lg-sessionrow__main">
        <span className="lg-sessionrow__type">{session.typeLabel}</span>
        <b>{session.title}</b>
        <small>
          {session.isRest
            ? 'Rest and recover — no session to log.'
            : done
              ? logLine(runs, session.date) || 'Marked done'
              : `${sessionTargets(session)}${session.description ? ` · ${session.description}` : ''}`}
        </small>
      </div>
      {session.isRest ? (
        <span className="lg-sessionrow__rest">Rest</span>
      ) : (
        <button
          type="button"
          className={cx('lg-btn lg-btn--small', done && 'lg-btn--ghost')}
          onClick={() => onLog(session)}
          aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title} on ${session.date}`}
        >
          {done ? 'Edit log' : 'Log run'}
        </button>
      )}
    </li>
  )
}

export function LongGameCampaignPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  const [weekChoice, setWeekChoice] = useState<number | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [freeOpen, setFreeOpen] = useState(false)
  const [editingFree, setEditingFree] = useState<FreeRun | null>(null)
  const [startingPlan, setStartingPlan] = useState<string | null>(null)
  const [stopOpen, setStopOpen] = useState(false)

  const totalWeeks = runs.totalWeeks
  const currentWeek = runs.currentWeek
  const selectedWeek = Math.min(
    Math.max(weekChoice ?? currentWeek, 1),
    Math.max(1, totalWeeks),
  )

  const weekCells = useMemo<WeekCellData[]>(() => {
    if (!runs.active) return []
    const history = runs.history
    const cells: WeekCellData[] = []
    for (let weekNum = 1; weekNum <= totalWeeks; weekNum++) {
      const sessions = runs.sessionsForWeek(weekNum)
      const first = sessions[0]
      const last = sessions[sessions.length - 1]
      const startDate = first?.date ?? null
      const endDate = last?.date ?? null
      const plannedKm = round1(
        sessions
          .filter(session => !session.isRest)
          .reduce((sum, session) => sum + (session.km ?? 0), 0),
      )
      const loggedKm = startDate && endDate
        ? round1(
            history
              .filter(entry => entry.date >= startDate && entry.date <= endDate)
              .reduce((sum, entry) => sum + (entry.distanceM ?? 0) / 1000, 0),
          )
        : 0
      const countable = sessions.filter(session => !session.isRest)
      cells.push({
        weekNum,
        phase: first?.phase ?? 'Campaign',
        phaseNum: first?.phaseNum ?? 1,
        plannedKm,
        loggedKm,
        done: countable.filter(session => runs.isDone(session.date)).length,
        total: countable.length,
        startDate,
        endDate,
      })
    }
    return cells
  }, [runs, totalWeeks])

  const selectedCell = weekCells.find(cell => cell.weekNum === selectedWeek) ?? null
  const selectedSessions = runs.active ? runs.sessionsForWeek(selectedWeek) : []
  const selectedDone = selectedCell?.done ?? 0
  const selectedTotal = selectedCell?.total ?? 0
  const selectedPct = selectedTotal > 0 ? Math.round((selectedDone / selectedTotal) * 100) : 0

  const totalPlannedKm = round1(weekCells.reduce((sum, cell) => sum + cell.plannedKm, 0))
  const totalLoggedKm = round1(weekCells.reduce((sum, cell) => sum + cell.loggedKm, 0))

  const freeRuns = useMemo(
    () => [...runs.freeRuns].sort((a, b) => b.date.localeCompare(a.date)),
    [runs.freeRuns],
  )

  const lastFree = freeRuns[0]
  const lastFreeDate = lastFree ? lastPerformedISO(lastFree.date) : null

  const raceState = (() => {
    if (runs.loading && !runs.active) {
      return { kicker: 'Finding the route', big: '…', unit: '', caption: 'Reading your running campaign…' }
    }
    if (runs.raceDate && runs.daysToRace !== null) {
      const days = runs.daysToRace
      if (days > 0) {
        return {
          kicker: 'Race day countdown',
          big: String(days),
          unit: days === 1 ? 'day' : 'days',
          caption: `${fmt(runs.raceDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${runs.planName}`,
        }
      }
      if (days === 0) {
        return {
          kicker: 'Race day',
          big: '0',
          unit: 'days',
          caption: `Today is race day for ${runs.planName}. The whole line comes down to this.`,
        }
      }
      return {
        kicker: 'Past the finish line',
        big: String(Math.abs(days)),
        unit: Math.abs(days) === 1 ? 'day' : 'days',
        caption: `Since race day on ${fmt(runs.raceDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`,
      }
    }
    if (runs.active) {
      return {
        kicker: 'On the campaign arc',
        big: `${runs.pct}%`,
        unit: 'done',
        caption: `${runs.planName} · ${runs.done} of ${plural(runs.total, 'session')} complete across ${plural(totalWeeks, 'week')}.`,
      }
    }
    return {
      kicker: 'No campaign yet',
      big: '—',
      unit: '',
      caption: 'Choose a plan from the catalogue to draw a start line and a race day on the long view.',
    }
  })()

  const weekStart = weekStartOf(today)
  const thisWeekDaysActive = lastFreeDate ? daysSince(lastFreeDate, today) : null

  return (
    <article className="lg-page" aria-labelledby="lg-campaign-title">
      <header className="lg-hero">
        <div className="lg-hero__copy">
          <p className="lg-kicker">Campaign · the whole arc</p>
          <h1 id="lg-campaign-title" className="lg-display">
            The long way
            <br />
            <em>to the start line.</em>
          </h1>
          <p className="lg-lede">
            Every week of your running plan laid out as one campaign: phase bands, planned against logged kilometres, and
            every session the plan holds. Pick any week to open its log.
          </p>
        </div>
        <dl className="lg-ledger">
          <div><dt>Plan progress</dt><dd>{runs.active ? runs.pct : '—'}<small>{runs.active ? '%' : ''}</small></dd></div>
          <div><dt>Planned km</dt><dd>{runs.active ? totalPlannedKm.toFixed(1) : '—'}</dd></div>
          <div><dt>Logged km</dt><dd>{runs.active ? totalLoggedKm.toFixed(1) : '—'}</dd></div>
          <div><dt>Free runs</dt><dd>{freeRuns.length}</dd></div>
        </dl>
      </header>

      {runs.error ? (
        <div className="lg-error" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => void runs.refetch()}>
            Try again
          </button>
        </div>
      ) : null}

      <div className="lg-campaign__top">
        <section className="lg-panel lg-racecard" aria-labelledby="lg-racecard-title">
          <p className="lg-kicker lg-kicker--ink">{raceState.kicker}</p>
          <div className="lg-racecard__big">
            <b>{raceState.big}</b>
            {raceState.unit ? <span>{raceState.unit}</span> : null}
          </div>
          <h2 id="lg-racecard-title" className="lg-h2 lg-h2--sm">
            {runs.active ? runs.planName : 'Plot a campaign'}
          </h2>
          <p className="lg-note">{raceState.caption}</p>
          {runs.active ? (
            <>
              <div
                className="lg-racecard__bar"
                role="progressbar"
                aria-label="Campaign session completion"
                aria-valuemin={0}
                aria-valuemax={runs.total || 1}
                aria-valuenow={runs.done}
              >
                <i style={{ width: `${Math.max(runs.pct, 1)}%` }} />
              </div>
              <div className="lg-racecard__meta">
                <span><b>{currentWeek}</b> / {totalWeeks} week</span>
                <span>{runs.template ? `${runs.template.goal} · ${runs.template.level}` : ''}</span>
                <span><b>{runs.done}</b> / {runs.total} sessions</span>
              </div>
              <div className="lg-actions">
                <button type="button" className="lg-btn lg-btn--small" onClick={() => setFreeOpen(true)}>
                  + Log a free run
                </button>
                <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => setStopOpen(true)}>
                  Stop plan
                </button>
                <Link to="/longgame/timeline" className="lg-btn lg-btn--ghost lg-btn--small">
                  Week timeline →
                </Link>
              </div>
            </>
          ) : (
            <>
              {runs.loading ? (
                <p className="lg-note" role="status">Loading your running state…</p>
              ) : (
                <p className="lg-note">
                  {runs.catalogue.length > 0
                    ? 'Start with a plan below, or keep it unplanned and log free runs. The campaign page will fill in as soon as a plan is live.'
                    : 'The running plan catalogue is unavailable right now. You can still log free runs and they will appear here.'}
                </p>
              )}
              <div className="lg-actions">
                <button type="button" className="lg-btn lg-btn--small" onClick={() => setFreeOpen(true)}>
                  + Log a free run
                </button>
                {runs.catalogue[0] ? (
                  <button
                    type="button"
                    className="lg-btn lg-btn--ghost lg-btn--small"
                    onClick={() => setStartingPlan(runs.catalogue[0].id)}
                  >
                    Start {runs.catalogue[0].name}
                  </button>
                ) : null}
              </div>
            </>
          )}
        </section>

        <section className="lg-panel lg-phasepanel" aria-labelledby="lg-phase-title">
          <div className="lg-panel__head">
            <div>
              <p className="lg-kicker lg-kicker--ink">The arc in phases</p>
              <h2 id="lg-phase-title" className="lg-h2 lg-h2--sm">Build, peak, taper</h2>
            </div>
            {runs.active ? <span className="lg-pill">Week {currentWeek} of {totalWeeks}</span> : null}
          </div>
          {runs.loading && !runs.active ? (
            <p className="lg-note" role="status">Reading phases…</p>
          ) : !runs.active ? (
            <p className="lg-note">
              Phases appear once a running plan is active. Each band shows the real sessions planned and completed in that
              stretch of the plan.
            </p>
          ) : runs.phases.length === 0 ? (
            <p className="lg-note">This plan has no phase information to show.</p>
          ) : (
            <ol className="lg-phasebands">
              {runs.phases.map(phase => {
                const pct = phase.total > 0 ? Math.round((phase.done / phase.total) * 100) : 0
                const isCurrent = currentWeek >= phase.firstWeek && currentWeek <= phase.lastWeek
                return (
                  <li
                    key={phase.num}
                    className={cx('lg-phaseband', isCurrent && 'is-current', phase.complete && 'is-complete')}
                  >
                    <div className="lg-phaseband__top">
                      <span className="lg-phaseband__num">{pad2(phase.num)}</span>
                      <b className="lg-phaseband__name">{phase.name}</b>
                      <span className="lg-phaseband__weeks">
                        {phase.firstWeek === phase.lastWeek
                          ? `Week ${phase.firstWeek}`
                          : `Weeks ${phase.firstWeek}–${phase.lastWeek}`}
                      </span>
                      <span className="lg-phaseband__count">{phase.done}/{phase.total}</span>
                    </div>
                    <div
                      className="lg-phaseband__track"
                      role="progressbar"
                      aria-label={`${phase.name} completion`}
                      aria-valuemin={0}
                      aria-valuemax={phase.total || 1}
                      aria-valuenow={phase.done}
                    >
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    {isCurrent ? <span className="lg-phaseband__tag">You are here</span> : null}
                  </li>
                )
              })}
            </ol>
          )}
          <p className="lg-note lg-note--tiny">
            Phase boundaries, session counts and completion all come from your live running plan and logged sessions.
          </p>
        </section>
      </div>

      <section className="lg-camp-weeks" aria-labelledby="lg-weekgrid-title">
        <div className="lg-sectionhead">
          <div>
            <p className="lg-kicker lg-kicker--ink">Week by week</p>
            <h2 id="lg-weekgrid-title" className="lg-h2">The whole campaign, one square a week</h2>
          </div>
          <span className="lg-rulecount">
            {runs.active ? `${plural(totalWeeks, 'week')} · pick one to open` : 'No active plan'}
          </span>
        </div>

        {runs.loading && !runs.active ? (
          <div className="lg-camp-skeleton" role="status" aria-label="Loading campaign weeks">
            <i /><i /><i /><i />
          </div>
        ) : !runs.active ? (
          <div className="lg-empty lg-empty--campaign">
            <p className="lg-empty__title">No campaign on the wall yet.</p>
            <p className="lg-note">
              Start a running plan from the catalogue below and every week will appear here as a square on the campaign wall.
              You can keep logging free runs in the meantime — they still count as real running.
            </p>
            <button type="button" className="lg-btn lg-btn--small" onClick={() => setFreeOpen(true)}>
              + Log a free run
            </button>
          </div>
        ) : (
          <>
            <div className="lg-weekgrid__scroll">
              <ol className="lg-weekgrid" aria-label="Campaign weeks">
                {weekCells.map(cell => {
                  const isCurrent = cell.weekNum === currentWeek
                  const isSelected = cell.weekNum === selectedWeek
                  const isComplete = cell.total > 0 && cell.done === cell.total
                  return (
                    <li key={cell.weekNum}>
                      <button
                        type="button"
                        className={cx(
                          'lg-weekcell',
                          `lg-weekcell--phase${((cell.phaseNum - 1) % 4) + 1}`,
                          isCurrent && 'is-current',
                          isSelected && 'is-selected',
                          isComplete && 'is-complete',
                          cell.weekNum < currentWeek && 'is-past',
                        )}
                        aria-pressed={isSelected}
                        aria-label={`Week ${cell.weekNum}, ${cell.phase}, ${cell.done} of ${cell.total} sessions done, ${cell.plannedKm.toFixed(1)} km planned${isCurrent ? ', current week' : ''}`}
                        onClick={() => setWeekChoice(cell.weekNum)}
                      >
                        <span className="lg-weekcell__no">W{pad2(cell.weekNum)}</span>
                        <span className="lg-weekcell__phase">{cell.phase}</span>
                        <span className="lg-weekcell__km">
                          {cell.plannedKm > 0 ? `${cell.plannedKm.toFixed(1)} km` : '—'}
                        </span>
                        <span className="lg-weekcell__done">
                          {cell.done}/{cell.total} done
                        </span>
                        {isCurrent ? <span className="lg-weekcell__tag">Now</span> : null}
                        {cell.loggedKm > 0 ? <i className="lg-weekcell__logged" aria-hidden="true" /> : null}
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>
            <p className="lg-note lg-note--tiny">
              The thin underline marks a week with logged kilometres. The orange corner marks the current week; the filled
              square is the week you are reading.
            </p>
          </>
        )}
      </section>

      {runs.active && selectedCell ? (
        <section className="lg-panel lg-weekpanel" aria-labelledby="lg-weekpanel-title">
          <div className="lg-panel__head">
            <div>
              <p className="lg-kicker lg-kicker--ink">
                Week {selectedCell.weekNum} · {selectedCell.phase}
                {selectedCell.weekNum === currentWeek ? ' · current week' : ''}
              </p>
              <h2 id="lg-weekpanel-title" className="lg-h2 lg-h2--sm">
                {selectedCell.startDate && selectedCell.endDate
                  ? `${fmt(selectedCell.startDate, { day: 'numeric', month: 'short' })} – ${fmt(selectedCell.endDate, { day: 'numeric', month: 'short' })}`
                  : `Week ${selectedCell.weekNum}`}
              </h2>
            </div>
            <span className="lg-rulecount">{selectedDone} of {plural(selectedTotal, 'session')} done</span>
          </div>

          <div className="lg-weekpanel__grid">
            <div className="lg-weekpanel__side">
              <div className="lg-kmcompare">
                <div className="lg-kmcompare__numbers">
                  <div>
                    <span className="lg-label">Planned</span>
                    <b>{selectedCell.plannedKm.toFixed(1)}<small> km</small></b>
                  </div>
                  <div>
                    <span className="lg-label">Logged</span>
                    <b className={cx(selectedCell.loggedKm >= selectedCell.plannedKm && selectedCell.plannedKm > 0 && 'is-over')}>
                      {selectedCell.loggedKm.toFixed(1)}<small> km</small></b>
                  </div>
                </div>
                <div
                  className="lg-kmcompare__bar"
                  role="progressbar"
                  aria-label={`Week ${selectedCell.weekNum} logged versus planned kilometres`}
                  aria-valuemin={0}
                  aria-valuemax={Math.max(selectedCell.plannedKm, selectedCell.loggedKm, 1)}
                  aria-valuenow={selectedCell.loggedKm}
                >
                  <i
                    style={{
                      width: `${Math.min(100, selectedCell.plannedKm > 0 ? (selectedCell.loggedKm / selectedCell.plannedKm) * 100 : selectedCell.loggedKm > 0 ? 100 : 0)}%`,
                    }}
                  />
                </div>
                <p className="lg-note lg-note--tiny">
                  {selectedCell.plannedKm === 0 && selectedCell.loggedKm === 0
                    ? 'No running distance planned or logged in this week — strength and rest carry it.'
                    : selectedCell.loggedKm >= selectedCell.plannedKm && selectedCell.plannedKm > 0
                      ? `${round1(selectedCell.loggedKm - selectedCell.plannedKm).toFixed(1)} km beyond the planned distance for this week.`
                      : selectedCell.plannedKm > 0
                        ? `${round1(selectedCell.plannedKm - selectedCell.loggedKm).toFixed(1)} km of planned running still open this week.`
                        : `${selectedCell.loggedKm.toFixed(1)} km logged as free running.`}
                </p>
              </div>

              <div className="lg-weekpanel__progress">
                <span className="lg-label">Sessions completed</span>
                <div className="lg-weekpanel__progressrow">
                  <b>{selectedPct}%</b>
                  <span>{selectedDone}/{selectedTotal}</span>
                </div>
                <div
                  className="lg-phaseband__track"
                  role="progressbar"
                  aria-label={`Week ${selectedCell.weekNum} session completion`}
                  aria-valuemin={0}
                  aria-valuemax={selectedTotal || 1}
                  aria-valuenow={selectedDone}
                >
                  <i style={{ width: `${selectedPct}%` }} />
                </div>
              </div>
            </div>

            <div className="lg-weekpanel__sessions">
              {selectedSessions.length === 0 ? (
                <p className="lg-note">No sessions are recorded for this week of the plan.</p>
              ) : (
                <ul className="lg-sessionlist" aria-label={`Sessions in week ${selectedCell.weekNum}`}>
                  {selectedSessions.map(session => (
                    <CampaignSessionRow key={session.date} session={session} runs={runs} onLog={setLogSession} />
                  ))}
                </ul>
              )}
              <p className="lg-note lg-note--tiny">
                Logging or editing any session updates your real running history; the week’s logged km and the campaign
                progress follow straight away.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <div className="lg-layout lg-camp-lower">
        <div className="lg-col-main">
          <section className="lg-panel" aria-labelledby="lg-free-title">
            <div className="lg-panel__head">
              <div>
                <p className="lg-kicker lg-kicker--ink">Off the plan</p>
                <h2 id="lg-free-title" className="lg-h2 lg-h2--sm">Free runs</h2>
              </div>
              <button type="button" className="lg-btn lg-btn--small" onClick={() => setFreeOpen(true)}>
                + Log a free run
              </button>
            </div>
            {freeRuns.length === 0 ? (
              <div className="lg-empty lg-empty--rail">
                <p className="lg-empty__title">No free runs in the ledger.</p>
                <p className="lg-note">
                  Running that was not on the plan still counts. Log it here and it will appear on the timeline and in your
                  run history.
                </p>
              </div>
            ) : (
              <>
                <ul className="lg-freelist" aria-label="Logged free runs">
                  {freeRuns.map(run => (
                    <li key={run.ref} className="lg-freerow">
                      <span className="lg-freerow__date">
                        <b>{fmt(run.date, { day: 'numeric' })}</b>
                        <small>{fmt(run.date, { month: 'short' })}</small>
                      </span>
                      <div className="lg-freerow__main">
                        <b>{freeRunSummary(run)}</b>
                        <small>
                          Free run · {run.date === today ? 'today' : `${plural(daysSince(run.date, today), 'day')} ago`}
                        </small>
                      </div>
                      <div className="lg-freerow__actions">
                        <button
                          type="button"
                          className="lg-btn lg-btn--ghost lg-btn--small"
                          onClick={() => setEditingFree(run)}
                          aria-label={`Edit free run on ${run.date}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="lg-btn lg-btn--ghost lg-btn--small"
                          onClick={() => void runs.deleteFreeRun(run)}
                          aria-label={`Delete free run on ${run.date} (you can undo)`}
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="lg-note lg-note--tiny">
                  {lastFreeDate && thisWeekDaysActive !== null && lastFreeDate >= weekStart
                    ? 'At least one free run is logged in this Monday–Sunday week.'
                    : 'Free runs are ordered newest first. Deleting one can be undone from the toast.'}
                </p>
              </>
            )}
          </section>
        </div>

        <aside className="lg-col-side">
          <section className="lg-panel" aria-labelledby="lg-catalogue-title">
            <div className="lg-panel__head">
              <div>
                <p className="lg-kicker lg-kicker--ink">Start line</p>
                <h2 id="lg-catalogue-title" className="lg-h2 lg-h2--sm">Running plans</h2>
              </div>
            </div>
            {runs.catalogue.length === 0 ? (
              <p className="lg-note">The plan catalogue is unavailable right now.</p>
            ) : (
              <ul className="lg-catalogue">
                {runs.catalogue.map(plan => {
                  const isActive = runs.template?.id === plan.id
                  return (
                    <li key={plan.id} className={cx('lg-catrow', isActive && 'is-active')}>
                      <div className="lg-catrow__main">
                        <b>{plan.name}</b>
                        <small>{plan.goal} · {plural(plan.weeks, 'week')} · {plan.level}</small>
                        <p className="lg-note lg-note--tiny">{plan.description}</p>
                      </div>
                      <button
                        type="button"
                        className={cx('lg-btn lg-btn--small', isActive && 'lg-btn--ghost')}
                        onClick={() => setStartingPlan(plan.id)}
                        aria-label={isActive ? `Restart ${plan.name}` : `Start ${plan.name}`}
                      >
                        {isActive ? 'Restart' : 'Start'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <p className="lg-note lg-note--tiny">
              Starting another plan replaces the active one. Stopping keeps your progress so the same plan can be picked up
              again from the week you left it.
            </p>
          </section>

          <section className="lg-panel lg-marginpanel" aria-label="How the campaign is counted">
            <p className="lg-marginpanel__quote">“Plans are long. The page only shows what actually happened.”</p>
            <p className="lg-note lg-note--tiny">
              Every number on Campaign is read from your active running plan, logged run sessions and free runs. No stats are
              invented, nothing is uploaded and no local notebook is stored for this page.
            </p>
            <div className="lg-linkrow">
              <Link to="/longgame" className="lg-btn lg-btn--ghost lg-btn--small">Now →</Link>
              <Link to="/longgame/due" className="lg-btn lg-btn--ghost lg-btn--small">Due Again →</Link>
            </div>
          </section>
        </aside>
      </div>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Long Game · campaign run" onClose={() => setLogSession(null)} />
      <FreeRunDialog
        runs={runs}
        open={freeOpen || editingFree !== null}
        run={editingFree}
        onClose={() => {
          setFreeOpen(false)
          setEditingFree(null)
        }}
      />
      <StartPlanDialog runs={runs} planId={startingPlan} onClose={() => setStartingPlan(null)} />
      <ModeModal
        open={stopOpen}
        onOpenChange={(next) => { if (!next) setStopOpen(false) }}
        eyebrow="Stop running plan"
        title={runs.active ? `Stop ${runs.planName}?` : 'Stop running plan'}
        description="No more sessions will be scheduled on the campaign arc. Your progress is kept if you start the same plan again, and every logged run stays in your history."
        size="sm"
        footer={(
          <>
            <button type="button" className="md-btn md-btn--ghost" onClick={() => setStopOpen(false)}>
              Keep running
            </button>
            <button
              type="button"
              className="md-btn md-btn--danger"
              onClick={() => { setStopOpen(false); void runs.stop() }}
              data-testid="lg-stop-confirm"
            >
              Stop plan
            </button>
          </>
        )}
      >
        <p className="lg-note">
          This only stops the running plan — your week plans, logged free runs and training timeline stay exactly as they
          are.
        </p>
      </ModeModal>
    </article>
  )
}
