import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../../components/toastContext'
import { toErrorMessage } from '../../lib/errors'
import { useMode } from '../ModeContext'
import { logLine, useModeActivity, useRunPlan, useWeekPlan, type ModeExercise, type ModeSlot, type RunPlan } from '../data'
import { BuildDayDialog, ExerciseDetailDialog, FreeRunDialog, RunLogDialog } from '../ui'
import { DOW_SHORT, cx, fmt, pad2, plural, stamp } from '../format'
import { sessionTargets, type ModeRunSession } from '../marathon'

interface CarryItem {
  exercise: ModeExercise
  dates: string[]
}

function CarryCard({
  item,
  todayNames,
  adding,
  onAdd,
}: {
  item: CarryItem
  todayNames: ReadonlySet<number>
  adding: boolean
  onAdd: (item: CarryItem) => void
}) {
  const onToday = todayNames.has(item.exercise.id)
  const firstDate = item.dates[0]
  const index = DOW_SHORT[Math.max(0, Math.min(6, dayIndex(firstDate)))]
  return (
    <li className={cx('lg-carrycard', onToday && 'is-on-today')}>
      <div className="lg-carrycard__top">
        <span className="lg-carrycard__from">
          {index} {fmt(firstDate, { day: 'numeric', month: 'short' })}
          {item.dates.length > 1 ? ` +${item.dates.length - 1} more` : ''}
        </span>
        <span className="lg-carrycard__no">{pad2(item.exercise.id % 100)}</span>
      </div>
      <b className="lg-carrycard__name">{item.exercise.name}</b>
      <small className="lg-carrycard__meta">
        Missed earlier this week · {item.exercise.typeLabel}
      </small>
      {onToday ? (
        <span className="lg-carrycard__done">On today’s plan ✓</span>
      ) : (
        <button
          type="button"
          className="lg-btn lg-btn--small"
          onClick={() => onAdd(item)}
          disabled={adding}
          aria-label={`Add ${item.exercise.name} from ${index} to today’s plan`}
        >
          {adding ? 'Adding…' : '+ Add to today'}
        </button>
      )}
    </li>
  )
}

function dayIndex(date: string): number {
  const parsed = new Date(`${date}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return 0
  const day = parsed.getDay()
  return day === 0 ? 6 : day - 1
}

function TodayTimeline({
  slots,
  plan,
  allDone,
  onOpen,
}: {
  slots: readonly ModeSlot[]
  plan: ReturnType<typeof useWeekPlan>
  allDone: boolean
  onOpen: (exercise: ModeExercise) => void
}) {
  if (slots.length === 0) {
    return (
      <div className="lg-nowempty">
        <p className="lg-nowempty__title">The page for today is blank.</p>
        <p className="lg-note">
          Nothing on today’s plan. Build a session, let the body rest, or move something down from the carry-over rail.
        </p>
      </div>
    )
  }
  const nextIndex = slots.findIndex(slot => !slot.done)
  const nowIndex = nextIndex === -1 ? slots.length : nextIndex

  return (
    <ol className="lg-nowline" aria-label="Today’s exercises in order">
      {slots.map((slot, index) => {
        const isNext = !slot.done && index === nowIndex
        const state = slot.done ? 'Done' : isNext ? 'Next' : 'Remaining'
        const busy = plan.isBusy(slot.id)
        return (
          <Fragment key={slot.id}>
            {index === nowIndex ? (
              <li className="lg-nowmarker" aria-hidden="true">
                <span>Now</span>
                <i />
                <small>you are here</small>
              </li>
            ) : null}
            <li className={cx('lg-nowitem', slot.done && 'is-done', isNext && 'is-next')}>
              <span className="lg-nowitem__dot" aria-hidden="true" />
              <span className="lg-nowitem__no" aria-hidden="true">{pad2(index + 1)}</span>
              <button
                type="button"
                role="checkbox"
                aria-checked={slot.done}
                aria-label={`${slot.exercise.name}: ${slot.done ? 'done, tap to reopen' : 'not done, tap to complete'}`}
                className="lg-nowtick"
                onClick={() => plan.toggle(slot)}
                disabled={busy}
              />
              <div className="lg-nowitem__body">
                <button type="button" className="lg-nowitem__name" onClick={() => onOpen(slot.exercise)}>
                  {slot.exercise.name}
                </button>
                <p className="lg-nowitem__meta">
                  {slot.exercise.typeLabel} · {slot.sets} × {slot.reps}
                  {slot.exercise.muscleAreas.length > 0 ? ` · ${slot.exercise.muscleAreas[0]}` : ''}
                </p>
              </div>
              <span className={cx('lg-nowitem__state', `is-${state.toLowerCase()}`)}>{state}</span>
              <button
                type="button"
                className="lg-nowitem__x"
                onClick={() => void plan.remove(slot)}
                disabled={busy}
                aria-label={`Remove ${slot.exercise.name} from today (you can undo)`}
                title="Remove (you can undo)"
              >
                ×
              </button>
            </li>
          </Fragment>
        )
      })}
      {nowIndex === slots.length ? (
        <li className="lg-nowmarker lg-nowmarker--end" aria-hidden="true">
          <span>Now</span>
          <i />
          <small>{allDone ? 'day complete' : 'all exercises done'}</small>
        </li>
      ) : null}
    </ol>
  )
}

function TodayRunCard({
  runs,
  onLog,
  onFree,
}: {
  runs: RunPlan
  onLog: (session: ModeRunSession) => void
  onFree: () => void
}) {
  if (runs.loading && !runs.active) {
    return <p className="lg-note" role="status">Reading your running campaign…</p>
  }
  if (runs.error) {
    return (
      <p className="lg-note" role="alert">
        {runs.error}{' '}
        <button type="button" className="lg-link" onClick={() => void runs.refetch()}>Try again</button>
      </p>
    )
  }
  const run = runs.todays
  if (!run) {
    return (
      <>
        <p className="lg-note">
          {runs.active
            ? 'No run on today’s campaign page. Use the day for strength, recovery or an easy stroll.'
            : 'No running plan active yet. Start a campaign to put race day on the timeline.'}
        </p>
        <div className="lg-actions">
          <button type="button" className="lg-btn lg-btn--small" onClick={onFree}>+ Log a free run</button>
          {!runs.active ? <Link to="/longgame/campaign" className="lg-btn lg-btn--ghost lg-btn--small">Open Campaign →</Link> : null}
        </div>
      </>
    )
  }
  const done = runs.isDone(run.date)
  const log = runs.logFor(run.date)
  return (
    <div className="lg-todayrun">
      <div className="lg-todayrun__tag">
        <span>{run.typeLabel}</span>
        <small>{stamp(run.date)}</small>
      </div>
      <h3 className="lg-todayrun__title">{run.title}</h3>
      <p className="lg-todayrun__targets">{sessionTargets(run)}</p>
      <p className="lg-note">{run.description}</p>
      {done && log ? <p className="lg-todayrun__log">Logged · {logLine(runs, run.date)}</p> : null}
      <div className="lg-actions">
        <button
          type="button"
          className={cx('lg-btn lg-btn--small', done && 'lg-btn--ghost')}
          onClick={() => onLog(run)}
          aria-label={`${done ? 'Edit run log' : 'Log run'} for ${run.title}`}
        >
          {done ? 'Edit run log' : 'Log this run'}
        </button>
        <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={onFree}>+ Free run</button>
      </div>
    </div>
  )
}

export function LongGameTodayPage() {
  const { today, displayName } = useMode()
  const toast = useToast()
  const plan = useWeekPlan(today)
  const activity = useModeActivity(today)
  const runs = useRunPlan(today)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [builderOpen, setBuilderOpen] = useState(false)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [freeOpen, setFreeOpen] = useState(false)
  const [adding, setAdding] = useState<ReadonlySet<number>>(new Set())

  const day = plan.dayFor(today)
  const doneCount = day.slots.filter(slot => slot.done).length
  const allDone = day.slots.length > 0 && doneCount === day.slots.length

  const carryOver = useMemo<CarryItem[]>(() => {
    const map = new Map<number, CarryItem>()
    for (const weekDay of plan.days) {
      if (weekDay.date >= today || weekDay.date < plan.weekStart) continue
      if (weekDay.complete) continue
      for (const slot of weekDay.slots) {
        if (slot.done) continue
        const existing = map.get(slot.exercise.id)
        if (existing) existing.dates.push(weekDay.date)
        else map.set(slot.exercise.id, { exercise: slot.exercise, dates: [weekDay.date] })
      }
    }
    return [...map.values()].sort((a, b) => a.dates[0].localeCompare(b.dates[0]))
  }, [plan.days, plan.weekStart, today])

  const todayNames = useMemo(() => new Set(day.slots.map(slot => slot.exercise.id)), [day.slots])

  const addToToday = async (item: CarryItem) => {
    const id = item.exercise.id
    if (adding.has(id)) return
    setAdding(prev => new Set(prev).add(id))
    try {
      const created = await plan.addMany(today, [id])
      if (created > 0) {
        toast({
          title: `${item.exercise.name} added to today`,
          description: 'The original slot stays where it was — nothing was moved or deleted.',
          tone: 'success',
        })
      } else {
        toast({
          title: 'Already on today’s plan',
          description: `${item.exercise.name} is already queued for today.`,
          tone: 'info',
        })
      }
    } catch (e) {
      toast({
        title: 'Could not add that exercise',
        description: toErrorMessage(e, 'Check your connection and try again.'),
        tone: 'error',
      })
    } finally {
      setAdding(prev => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }

  const raceCaption = runs.raceDate && runs.daysToRace !== null
    ? runs.daysToRace > 0
      ? `${runs.daysToRace} days to race day · ${fmt(runs.raceDate, { day: 'numeric', month: 'long' })}`
      : runs.daysToRace === 0 ? 'Race day is today.' : `Race day passed ${plural(Math.abs(runs.daysToRace), 'day')} ago.`
    : null

  return (
    <article className="lg-page" aria-labelledby="lg-now-title">
      <header className="lg-hero">
        <div className="lg-hero__copy">
          <p className="lg-kicker">Now · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })} · week of {fmt(plan.weekStart, { day: 'numeric', month: 'short' })}</p>
          <h1 id="lg-now-title" className="lg-display">
            The long view
            <br />
            <em>begins now.</em>
          </h1>
          <p className="lg-lede">
            {displayName.split(/\s+/)[0]}, today is one point on a much longer line. Here is the page for today: the next unfinished
            exercise marked, everything still waiting from earlier this week on the carry-over rail.
          </p>
        </div>
        <dl className="lg-ledger">
          <div>
            <dt>Today</dt>
            <dd>{doneCount}<small> / {day.slots.length}</small></dd>
          </div>
          <div>
            <dt>Active this week</dt>
            <dd>{activity.loading ? '…' : activity.thisWeek}<small> days</small></dd>
          </div>
          <div>
            <dt>Streak</dt>
            <dd>{activity.loading ? '…' : activity.streak}<small> days</small></dd>
          </div>
          <div>
            <dt>Race in</dt>
            <dd>{runs.raceDate && runs.daysToRace !== null && runs.daysToRace >= 0 ? runs.daysToRace : '—'}<small> days</small></dd>
          </div>
        </dl>
      </header>

      <div className="lg-layout">
        <div className="lg-col-main">
          <section className="lg-panel lg-nowpanel" aria-labelledby="lg-today-plan-title">
            <div className="lg-panel__head">
              <div>
                <p className="lg-kicker lg-kicker--ink">Today’s page · strength</p>
                <h2 id="lg-today-plan-title" className="lg-h2">On the timeline today</h2>
              </div>
              <span className="lg-rulecount">
                {doneCount} of {plural(day.slots.length, 'exercise')} marked
              </span>
            </div>

            {plan.week.isError ? (
              <div className="lg-error" role="alert">
                <p>{plan.week.error}</p>
                <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => void plan.week.refetch()}>Try again</button>
              </div>
            ) : plan.week.isPending ? (
              <div className="lg-nowskeleton" role="status" aria-label="Loading today’s plan">
                <i /><i /><i />
              </div>
            ) : (
              <TodayTimeline slots={day.slots} plan={plan} allDone={allDone} onOpen={setDetail} />
            )}

            <div className="lg-panel__foot">
              <div className="lg-actions">
                <button type="button" className="lg-btn lg-btn--small" onClick={() => setBuilderOpen(true)}>
                  {day.slots.length > 0 ? '+ Add exercise' : 'Build today'}
                </button>
                {day.slots.length > 0 ? (
                  <>
                    <button
                      type="button"
                      className="lg-btn lg-btn--ghost lg-btn--small"
                      onClick={() => plan.setComplete(today, !day.complete)}
                      disabled={plan.completing}
                    >
                      {day.complete ? 'Reopen day' : 'Mark day complete'}
                    </button>
                    <button
                      type="button"
                      className="lg-btn lg-btn--ghost lg-btn--small"
                      onClick={() => void plan.wipe(today)}
                      disabled={plan.clearing}
                    >
                      Clear day
                    </button>
                  </>
                ) : null}
              </div>
              <p className="lg-note lg-note--tiny">
                Ticking an exercise updates real workout data. Removing or clearing can be undone from the toast.
              </p>
            </div>
          </section>

          <section className="lg-carry" aria-labelledby="lg-carry-title">
            <div className="lg-sectionhead">
              <div>
                <p className="lg-kicker lg-kicker--ink">Carry-over rail</p>
                <h2 id="lg-carry-title" className="lg-h2">Still waiting from earlier this week</h2>
              </div>
              <Link to="/longgame/timeline" className="lg-link">Walk the full Timeline →</Link>
            </div>
            {plan.week.isError ? (
              <p className="lg-note" role="alert">Carry-over needs this week’s plan, which could not load.</p>
            ) : plan.week.isPending ? (
              <p className="lg-note" role="status">Reading earlier days…</p>
            ) : carryOver.length === 0 ? (
              <div className="lg-empty lg-empty--rail">
                <p className="lg-empty__title">Nothing left behind.</p>
                <p className="lg-note">
                  Every exercise planned earlier this week is either done or the day was closed. A clean rail is a quiet win.
                </p>
              </div>
            ) : (
              <>
                <ul className="lg-carryrail" aria-label="Missed exercises from earlier this week">
                  {carryOver.map(item => (
                    <CarryCard
                      key={item.exercise.id}
                      item={item}
                      todayNames={todayNames}
                      adding={adding.has(item.exercise.id)}
                      onAdd={(entry) => void addToToday(entry)}
                    />
                  ))}
                </ul>
                <p className="lg-note lg-note--tiny">
                  Adding copies an exercise onto today’s plan — the missed day keeps its original slot. If it is already on today,
                  the card says so instead.
                </p>
              </>
            )}
          </section>
        </div>

        <aside className="lg-col-side">
          <section className="lg-panel lg-runpanel" aria-labelledby="lg-today-run-title">
            <div className="lg-panel__head">
              <div>
                <p className="lg-kicker lg-kicker--ink">The road today</p>
                <h2 id="lg-today-run-title" className="lg-h2 lg-h2--sm">Today’s run</h2>
              </div>
              {runs.active ? <span className="lg-pill">{runs.planName}</span> : null}
            </div>
            <TodayRunCard runs={runs} onLog={setLogSession} onFree={() => setFreeOpen(true)} />
          </section>

          <section className="lg-panel lg-nextpanel" aria-labelledby="lg-next-title">
            <p className="lg-kicker lg-kicker--ink">Further down the line</p>
            <h2 id="lg-next-title" className="lg-h2 lg-h2--sm">What comes next</h2>
            {runs.loading ? (
              <p className="lg-note" role="status">Reading the campaign…</p>
            ) : runs.upcoming ? (
              <div className="lg-nextrun">
                <span className="lg-nextrun__date">
                  <b>{fmt(runs.upcoming.date, { day: 'numeric' })}</b>
                  <small>{fmt(runs.upcoming.date, { month: 'short' }).toUpperCase()}</small>
                </span>
                <div>
                  <b>{runs.upcoming.title}</b>
                  <small>Week {runs.upcoming.weekNum} · {runs.upcoming.km ? `${runs.upcoming.km} km` : runs.upcoming.duration ?? runs.upcoming.typeLabel}</small>
                </div>
              </div>
            ) : (
              <p className="lg-note">
                {runs.active ? 'No upcoming running sessions left on the plan.' : 'No campaign on the calendar. Start one in Campaign.'}
              </p>
            )}
            {raceCaption ? <p className="lg-note">{raceCaption}</p> : null}
            {runs.active ? (
              <div className="lg-mini">
                <span>Campaign progress</span>
                <b>{runs.done} / {runs.total} sessions · {runs.pct}%</b>
                <div
                  className="lg-mini__bar"
                  role="progressbar"
                  aria-label="Running campaign progress"
                  aria-valuemin={0}
                  aria-valuemax={runs.total || 1}
                  aria-valuenow={runs.done}
                >
                  <i style={{ width: `${Math.max(runs.pct, 1)}%` }} />
                </div>
              </div>
            ) : null}
            <div className="lg-linkrow">
              <Link to="/longgame/timeline" className="lg-btn lg-btn--ghost lg-btn--small">Timeline →</Link>
              <Link to="/longgame/campaign" className="lg-btn lg-btn--ghost lg-btn--small">Campaign →</Link>
              <Link to="/longgame/due" className="lg-btn lg-btn--ghost lg-btn--small">Due Again →</Link>
            </div>
          </section>

          <section className="lg-panel lg-marginpanel" aria-label="Long view notes">
            <p className="lg-marginpanel__quote">
              “The days are long, but the years are short. Train for the line, not the point.”
            </p>
            <dl className="lg-marginpanel__stats">
              <div><dt>Longest streak</dt><dd>{activity.loading ? '…' : plural(activity.longest, 'day')}</dd></div>
              <div><dt>Active in 6 months</dt><dd>{activity.loading ? '…' : plural(activity.total, 'day')}</dd></div>
              <div><dt>Runs logged</dt><dd>{runs.history.length}</dd></div>
            </dl>
            <p className="lg-note lg-note--tiny">
              Everything on this page is drawn live from real plans, activity and run logs. No countdowns are invented.
            </p>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builderOpen ? today : null} onClose={() => setBuilderOpen(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Long Game · today’s run" onClose={() => setLogSession(null)} />
      <FreeRunDialog runs={runs} open={freeOpen} onClose={() => setFreeOpen(false)} />
    </article>
  )
}
