import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMode } from '../ModeContext'
import {
  entryLine,
  logLine,
  useModeActivity,
  useRunPlan,
  useWeekPlan,
  type ModeExercise,
  type RunEntry,
} from '../data'
import { BuildDayDialog, ExerciseDetailDialog, FreeRunDialog, RunLogDialog } from '../ui'
import type { FreeRun } from '../../lib/running'
import { DOW_SHORT, addDays, cx, fmt, pad2, plural, weekStartOf } from '../format'
import { sessionTargets, type ModeRunSession } from '../marathon'

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function HistoryRunItem({
  entry,
  onEditFree,
  onDeleteFree,
}: {
  entry: RunEntry
  onEditFree: (run: FreeRun) => void
  onDeleteFree: (run: FreeRun) => void
}) {
  const free = entry.freeRun
  return (
    <li className="lg-agenda__item lg-agenda__item--free">
      <span className="lg-agenda__kicker">Free run</span>
      <div className="lg-agenda__main">
        <b>{entry.title}</b>
        <small>{entryLine(entry)}</small>
      </div>
      {free ? (
        <div className="lg-agenda__actions">
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => onEditFree(free)} aria-label={`Edit free run on ${entry.date}`}>
            Edit
          </button>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => onDeleteFree(free)} aria-label={`Delete free run on ${entry.date}`}>
            Delete
          </button>
        </div>
      ) : (
        <span className="lg-pill">Logged</span>
      )}
    </li>
  )
}

export function LongGameTimelinePage() {
  const { today } = useMode()
  const currentWeekStart = weekStartOf(today)
  const [viewStart, setViewStart] = useState(currentWeekStart)
  const [selectedDate, setSelectedDate] = useState(today)
  const plan = useWeekPlan(viewStart)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [editingFree, setEditingFree] = useState<FreeRun | null>(null)
  const [buildDate, setBuildDate] = useState<string | null>(null)

  const dates = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(viewStart, index)),
    [viewStart],
  )
  const weekEnd = dates[dates.length - 1]
  const isCurrentWeek = viewStart === currentWeekStart
  const selectedIsToday = selectedDate === today

  const activityByDate = useMemo(
    () => new Map(activity.days.map(day => [day.date, day.count])),
    [activity.days],
  )

  const sessionsByDate = useMemo(() => {
    const map = new Map<string, ModeRunSession>()
    for (const session of runs.sessions) {
      if (session.date >= viewStart && session.date <= weekEnd) map.set(session.date, session)
    }
    return map
  }, [runs.sessions, viewStart, weekEnd])

  const logsByDate = useMemo(() => {
    const map = new Map<string, RunEntry[]>()
    for (const entry of runs.history) {
      if (entry.date < viewStart || entry.date > weekEnd) continue
      const list = map.get(entry.date) ?? []
      list.push(entry)
      map.set(entry.date, list)
    }
    return map
  }, [runs.history, viewStart, weekEnd])

  const plannedKm = round1(
    [...sessionsByDate.values()]
      .filter(session => !session.isRest)
      .reduce((sum, session) => sum + (session.km ?? 0), 0),
  )
  const loggedKm = round1(
    runs.history.reduce((sum, entry) => {
      if (entry.date < viewStart || entry.date > weekEnd) return sum
      return sum + (entry.distanceM ?? 0) / 1000
    }, 0),
  )
  const slotsDone = plan.days.reduce((sum, day) => sum + day.slots.filter(slot => slot.done).length, 0)
  const slotsTotal = plan.days.reduce((sum, day) => sum + day.slots.length, 0)
  const activeDays = dates.filter(date => (activityByDate.get(date) ?? 0) > 0 || plan.dayFor(date).complete).length
  const weekEmpty = slotsTotal === 0 && sessionsByDate.size === 0 && (logsByDate.size === 0) && !plan.week.isPending

  const goWeek = (nextStart: string) => {
    setViewStart(nextStart)
    const nextEnd = addDays(nextStart, 6)
    setSelectedDate(today >= nextStart && today <= nextEnd ? today : nextStart)
  }

  const toggleDay = (date: string) => {
    setSelectedDate(current => (current === date ? '' : date))
  }

  return (
    <article className="lg-page" aria-labelledby="lg-timeline-title">
      <header className="lg-hero">
        <div className="lg-hero__copy">
          <p className="lg-kicker">Timeline · the rolling week</p>
          <h1 id="lg-timeline-title" className="lg-display">
            Every thread
            <br />
            <em>on one line.</em>
          </h1>
          <p className="lg-lede">
            Strength, planned runs, logged runs and free runs folded into one seven-day view. Pick a day to open its column and
            tick exercises; step back and forward through the weeks to see the shape of the campaign.
          </p>
        </div>
        <dl className="lg-ledger">
          <div><dt>Run km planned</dt><dd>{plannedKm.toFixed(1)}</dd></div>
          <div><dt>Run km logged</dt><dd>{loggedKm.toFixed(1)}</dd></div>
          <div><dt>Exercises done</dt><dd>{slotsDone}<small> / {slotsTotal}</small></dd></div>
          <div><dt>Active days</dt><dd>{activeDays}<small> / 7</small></dd></div>
        </dl>
      </header>

      <section className="lg-weekbar" aria-label="Timeline week controls">
        <div className="lg-weekbar__nav" role="group" aria-label="Move between weeks">
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => goWeek(addDays(viewStart, -7))}>
            ← Previous week
          </button>
          <button
            type="button"
            className="lg-btn lg-btn--ghost lg-btn--small"
            onClick={() => goWeek(currentWeekStart)}
            disabled={isCurrentWeek}
          >
            This week
          </button>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => goWeek(addDays(viewStart, 7))}>
            Next week →
          </button>
        </div>
        <h2 className="lg-weekbar__label">
          Week of {fmt(viewStart, { day: 'numeric', month: 'long' })}
          <span> — {fmt(weekEnd, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
        </h2>
        {!isCurrentWeek ? (
          <button type="button" className="lg-link" onClick={() => goWeek(currentWeekStart)}>
            Back to this week
          </button>
        ) : (
          <span className="lg-weekbar__now">Rolling now</span>
        )}
      </section>

      {plan.week.isError ? (
        <div className="lg-error lg-error--page" role="alert">
          <p>{plan.week.error}</p>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => void plan.week.refetch()}>Try again</button>
        </div>
      ) : null}
      {runs.error ? (
        <div className="lg-error" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => void runs.refetch()}>Try again</button>
        </div>
      ) : null}

      <div className="lg-tl-layout">
        <section className="lg-tl-days" aria-labelledby="lg-tl-days-title">
          <div className="lg-sectionhead">
            <div>
              <p className="lg-kicker lg-kicker--ink">Day by day</p>
              <h2 id="lg-tl-days-title" className="lg-h2">The week in seven stops</h2>
            </div>
            <span className="lg-note lg-note--tiny">Select a day to open its strength checklist.</span>
          </div>

          {plan.week.isPending ? (
            <div className="lg-tl-skeleton" role="status" aria-label="Loading the timeline">
              {Array.from({ length: 4 }, (_, index) => <i key={index} />)}
            </div>
          ) : plan.week.isError ? (
            <div className="lg-empty">
              <p className="lg-empty__title">This week’s plan is not on the page.</p>
              <p className="lg-note">Retry above to load the strength slots on the timeline.</p>
            </div>
          ) : (
            <>
              {weekEmpty ? (
                <div className="lg-empty lg-empty--week">
                  <p className="lg-empty__title">A blank week on the long line.</p>
                  <p className="lg-note">
                    Nothing planned and nothing logged in these seven days. Rest weeks belong on a timeline too — or open a day
                    below and add an exercise to start drawing again.
                  </p>
                </div>
              ) : null}
              <ol className="lg-timeline">
                {dates.map((date, index) => {
                  const day = plan.dayFor(date)
                  const session = sessionsByDate.get(date)
                  const logs = logsByDate.get(date) ?? []
                  const freeLogs = logs.filter(entry => entry.freeRun !== null)
                  const extraLogs = logs.filter(entry => entry.freeRun === null && !session)
                  const done = day.slots.filter(slot => slot.done).length
                  const total = day.slots.length
                  const selected = selectedDate === date
                  const panelId = `lg-day-panel-${date}`
                  return (
                    <li
                      key={date}
                      className={cx(
                        'lg-tlday',
                        date === today && 'is-today',
                        selected && 'is-selected',
                        date > today && 'is-future',
                      )}
                    >
                      <span className="lg-tlday__rail" aria-hidden="true"><i /></span>
                      <div className="lg-tlday__card">
                        <button
                          type="button"
                          className="lg-tlday__head"
                          aria-expanded={selected}
                          aria-controls={panelId}
                          onClick={() => toggleDay(date)}
                        >
                          <span className="lg-tlday__date">
                            <small>{DOW_SHORT[index]}</small>
                            <b>{fmt(date, { day: 'numeric' })}</b>
                            <em>{fmt(date, { month: 'short' })}</em>
                          </span>
                          <span className="lg-tlday__summary">
                            <b>{day.slots.length > 0 ? `${done}/${total} exercises` : session ? session.title : logs.length > 0 ? 'Run logged' : 'Open day'}</b>
                            <small>
                              {day.date === today ? 'Today · ' : ''}
                              {total > 0
                                ? `${plural(total, 'exercise')} planned`
                                : session && !session.isRest
                                  ? sessionTargets(session)
                                  : session?.isRest
                                    ? 'Rest day on the campaign'
                                    : 'Nothing scheduled'}
                              {freeLogs.length > 0 ? ` · ${plural(freeLogs.length, 'free run')}` : ''}
                              {day.complete ? ' · day complete' : ''}
                            </small>
                          </span>
                          <span className="lg-tlday__chev" aria-hidden="true">{selected ? '−' : '+'}</span>
                        </button>

                        {(session || logs.length > 0) && (
                          <ul className="lg-agenda" aria-label={`Running on ${fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}`}>
                            {session ? (
                              session.isRest ? (
                                <li className="lg-agenda__item lg-agenda__item--rest">
                                  <span className="lg-agenda__kicker">Rest</span>
                                  <div className="lg-agenda__main">
                                    <b>{session.title}</b>
                                    <small>Planned recovery · week {session.weekNum}</small>
                                  </div>
                                </li>
                              ) : (
                                <li className={cx('lg-agenda__item', runs.isDone(session.date) && 'is-done')}>
                                  <span className="lg-agenda__kicker">{session.typeLabel}</span>
                                  <div className="lg-agenda__main">
                                    <b>{session.title}</b>
                                    <small>
                                      {runs.isDone(session.date)
                                        ? logLine(runs, session.date) || 'Done'
                                        : sessionTargets(session)}
                                      {' · '}Plan
                                    </small>
                                  </div>
                                  <div className="lg-agenda__actions">
                                    <button
                                      type="button"
                                      className={cx('lg-btn lg-btn--small', runs.isDone(session.date) && 'lg-btn--ghost')}
                                      onClick={() => setLogSession(session)}
                                      aria-label={`${runs.isDone(session.date) ? 'Edit run log' : 'Log run'} for ${session.title} on ${session.date}`}
                                    >
                                      {runs.isDone(session.date) ? 'Edit log' : 'Log run'}
                                    </button>
                                  </div>
                                </li>
                              )
                            ) : null}
                            {freeLogs.map(entry => (
                              <HistoryRunItem
                                key={entry.key}
                                entry={entry}
                                onEditFree={setEditingFree}
                                onDeleteFree={(run) => void runs.deleteFreeRun(run)}
                              />
                            ))}
                            {extraLogs.map(entry => (
                              <HistoryRunItem
                                key={entry.key}
                                entry={entry}
                                onEditFree={setEditingFree}
                                onDeleteFree={(run) => void runs.deleteFreeRun(run)}
                              />
                            ))}
                          </ul>
                        )}

                        {selected ? (
                          <div id={panelId} className="lg-tlday__panel">
                            <div className="lg-tlday__panelhead">
                              <p className="lg-kicker lg-kicker--ink">
                                {selectedIsToday ? 'Today’s column' : date < today ? 'Look back' : 'Plan ahead'} · {fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })}
                              </p>
                              <div className="lg-actions lg-actions--tight">
                                <button type="button" className="lg-btn lg-btn--small" onClick={() => setBuildDate(date)}>
                                  {total > 0 ? '+ Add exercise' : 'Build this day'}
                                </button>
                                {total > 0 ? (
                                  <button
                                    type="button"
                                    className="lg-btn lg-btn--ghost lg-btn--small"
                                    onClick={() => plan.setComplete(date, !day.complete)}
                                    disabled={plan.completing}
                                  >
                                    {day.complete ? 'Reopen day' : 'Day complete'}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                            {total === 0 ? (
                              <p className="lg-note">
                                No strength exercises on this day. Add one above, or leave the day to running and recovery.
                              </p>
                            ) : (
                              <ul className="lg-checkline" aria-label={`Strength exercises on ${fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}`}>
                                {day.slots.map((slot, slotIndex) => (
                                  <li key={slot.id} className={cx('lg-checkitem', slot.done && 'is-done')}>
                                    <span className="lg-checkitem__no" aria-hidden="true">{pad2(slotIndex + 1)}</span>
                                    <button
                                      type="button"
                                      role="checkbox"
                                      aria-checked={slot.done}
                                      className="lg-checktick"
                                      onClick={() => plan.toggle(slot)}
                                      disabled={plan.isBusy(slot.id)}
                                      aria-label={`${slot.exercise.name}: ${slot.done ? 'done, tap to reopen' : 'not done, tap to complete'}`}
                                    />
                                    <div className="lg-checkitem__body">
                                      <button type="button" className="lg-checkitem__name" onClick={() => setDetail(slot.exercise)}>
                                        {slot.exercise.name}
                                      </button>
                                      <small>{slot.exercise.typeLabel} · {slot.sets} × {slot.reps}</small>
                                    </div>
                                    <button
                                      type="button"
                                      className="lg-checkitem__x"
                                      onClick={() => void plan.remove(slot)}
                                      disabled={plan.isBusy(slot.id)}
                                      aria-label={`Remove ${slot.exercise.name} from ${date} (you can undo)`}
                                      title="Remove (you can undo)"
                                    >
                                      ×
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ol>
            </>
          )}
        </section>

        <aside className="lg-tl-side">
          <section className="lg-panel lg-kmpanel" aria-labelledby="lg-km-title">
            <p className="lg-kicker lg-kicker--ink">Planned vs logged</p>
            <h2 id="lg-km-title" className="lg-h2 lg-h2--sm">Running kilometres this week</h2>
            <div className="lg-kmnumbers">
              <div>
                <span className="lg-label">Planned</span>
                <b>{plannedKm.toFixed(1)}<small> km</small></b>
              </div>
              <div>
                <span className="lg-label">Logged</span>
                <b className={cx(loggedKm >= plannedKm && plannedKm > 0 && 'is-over')}>{loggedKm.toFixed(1)}<small> km</small></b>
              </div>
            </div>
            <div
              className="lg-kmbar"
              role="progressbar"
              aria-label="Logged run kilometres against planned kilometres"
              aria-valuemin={0}
              aria-valuemax={Math.max(plannedKm, loggedKm, 1)}
              aria-valuenow={loggedKm}
              aria-valuetext={`${loggedKm.toFixed(1)} km logged of ${plannedKm.toFixed(1)} km planned`}
            >
              <i style={{ width: `${Math.min(100, plannedKm > 0 ? (loggedKm / plannedKm) * 100 : loggedKm > 0 ? 100 : 0)}%` }} />
            </div>
            <p className="lg-note">
              {plannedKm === 0 && loggedKm === 0
                ? 'No running scheduled or logged in this week — strength and rest carry the week.'
                : plannedKm === 0
                  ? `${loggedKm.toFixed(1)} km logged as free running outside a campaign week.`
                  : loggedKm >= plannedKm
                    ? `You have logged ${round1(loggedKm - plannedKm).toFixed(1)} km beyond the plan for this week.`
                    : `${round1(plannedKm - loggedKm).toFixed(1)} km of planned running still open this week.`}
            </p>
            <p className="lg-note lg-note--tiny">
              Logged km sums every run entry dated in this Monday–Sunday window: campaign sessions and free runs alike.
            </p>
          </section>

          <section className="lg-panel lg-tl-notes" aria-labelledby="lg-legend-title">
            <p className="lg-kicker lg-kicker--ink">Reading the lines</p>
            <h2 id="lg-legend-title" className="lg-h2 lg-h2--sm">How the threads merge</h2>
            <ul className="lg-legend">
              <li><i className="lg-legend__mark lg-legend__mark--plan" aria-hidden="true" /> <b>Strength slots</b> come from your real week plan for the dates shown.</li>
              <li><i className="lg-legend__mark lg-legend__mark--run" aria-hidden="true" /> <b>Campaign sessions</b> come from your active running plan; log or edit them right here.</li>
              <li><i className="lg-legend__mark lg-legend__mark--free" aria-hidden="true" /> <b>Free runs</b> come from your real run history and can be edited or deleted (with Undo).</li>
              <li><i className="lg-legend__mark lg-legend__mark--today" aria-hidden="true" /> <b>Today</b> is marked on the rail, even when you step into another week.</li>
            </ul>
            <div className="lg-linkrow">
              <Link to="/longgame/campaign" className="lg-btn lg-btn--ghost lg-btn--small">Campaign arc →</Link>
              <Link to="/longgame" className="lg-btn lg-btn--ghost lg-btn--small">Back to Now →</Link>
            </div>
            {runs.loading ? <p className="lg-note lg-note--tiny" role="status">Loading running sessions…</p> : null}
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={buildDate} onClose={() => setBuildDate(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Long Game · timeline run" onClose={() => setLogSession(null)} />
      <FreeRunDialog
        runs={runs}
        open={editingFree !== null}
        run={editingFree}
        onClose={() => setEditingFree(null)}
      />
    </article>
  )
}
