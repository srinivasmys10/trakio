import { useState } from 'react'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS, type ExerciseType } from '../../types'
import { useMode } from '../ModeContext'
import {
  useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan, type DayNode, type ModeExercise, type ModeSlot, type WeekPlan, logLine, type RunPlan,
} from '../data'
import { BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, RunLogDialog, RunningPanel } from '../ui'
import { muscleName } from '../muscles'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { DOW_SHORT, addDays, cx, fmt, pad2, plural, weekStartOf, weekdayLong } from '../format'

const TYPE_TONE: Record<ExerciseType, string> = {
  upper_body: 'blue', lower_body: 'orange', core: 'lime', cardio: 'pink', full_body: 'lime', flexibility: 'pink', other: 'paper',
}

function Block({ slot, index, plan, onOpen }: { slot: ModeSlot; index: number; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void }) {
  const busy = plan.isBusy(slot.id)
  return (
    <li className={cx('kp-block', slot.done && 'is-done', `kp-tone-${TYPE_TONE[slot.exercise.exerciseType]}`)}>
      <span className="kp-block__no" aria-hidden="true">{pad2(index + 1)}</span>
      <button type="button" className="kp-block__name" onClick={() => onOpen(slot.exercise)}>
        {slot.exercise.name}
        <small>{slot.sets} × {slot.reps}{slot.exercise.muscleAreas[0] ? ` · ${muscleName(slot.exercise.muscleAreas[0])}` : ''}</small>
      </button>
      <button
        type="button"
        role="checkbox"
        aria-checked={slot.done}
        aria-label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
        className="kp-tick"
        onClick={() => plan.toggle(slot)}
        disabled={busy}
      >
        {slot.done ? '✓' : ''}
      </button>
      <button
        type="button"
        className="kp-remove"
        onClick={() => void plan.remove(slot)}
        disabled={busy}
        aria-label={`Remove ${slot.exercise.name} from this day`}
        title="Remove (you can undo)"
      >
        ✕
      </button>
    </li>
  )
}

function DayBlocks({ day, plan, onOpen, onBuild }: { day: DayNode; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void; onBuild: (date: string) => void }) {
  return (
    <>
      {plan.week.isError ? (
        <p className="kp-quiet" role="alert">{plan.week.error}</p>
      ) : day.slots.length === 0 ? (
        <p className="kp-empty">{plan.week.isPending ? 'LOADING…' : 'REST DAY. NOTHING ON THE PAGE.'}</p>
      ) : (
        <ol className="kp-blocks">
          {day.slots.map((slot, index) => <Block key={slot.id} slot={slot} index={index} plan={plan} onOpen={onOpen} />)}
        </ol>
      )}
      <div className="kp-actions">
        <button type="button" className="kp-btn" onClick={() => onBuild(day.date)}>{day.slots.length ? 'Add more' : 'Build the day'}</button>
        {day.slots.length > 0 ? (
          <>
            <button type="button" className="kp-btn kp-btn--paper" onClick={() => plan.setComplete(day.date, !day.complete)} disabled={plan.completing}>{day.complete ? 'Reopen' : 'All done'}</button>
            <button type="button" className="kp-btn kp-btn--paper" onClick={() => void plan.wipe(day.date)} disabled={plan.clearing}>Clear day</button>
          </>
        ) : null}
      </div>
    </>
  )
}

// ─── Today ──────────────────────────────────────────────────────────────────

export function KineticTodayPage() {
  const { today, firstName } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const day = plan.dayFor(today)
  const done = day.slots.filter(slot => slot.done).length
  const pct = day.slots.length ? Math.round((done / day.slots.length) * 100) : 0
  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false

  return (
    <article className="kp-screen" aria-labelledby="kp-today-title">
      <header className="kp-hero">
        <p className="kp-kicker"><em>this is</em> {firstName}’s day</p>
        <h1 id="kp-today-title" className="kp-display">Today.</h1>
        <div className="kp-score" role="img" aria-label={`${done} of ${day.slots.length} done`}>
          <b>{done}</b><span>/{day.slots.length}</span><small>done</small>
        </div>
        <div className="kp-bar" role="progressbar" aria-label="Today's progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <i style={{ width: `${pct}%` }} />
        </div>
      </header>
      <div className="kp-layout">
        <section aria-labelledby="kp-work-title">
          <h2 id="kp-work-title" className="kp-h2">The work</h2>
          <DayBlocks day={day} plan={plan} onOpen={setDetail} onBuild={setBuilder} />
        </section>
        <aside className="kp-side">
          <section className="kp-card kp-card--orange" aria-labelledby="kp-run-title">
            <h2 id="kp-run-title" className="kp-h2">Run</h2>
            {run ? (
              <>
                <p className="kp-card__big">{run.title}</p>
                <p className="kp-card__line">{runDone ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}</p>
                <button type="button" className="kp-btn kp-btn--ink" onClick={() => setLogSession(run)} aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}>
                  {runDone ? 'Edit log' : 'Log it'}
                </button>
              </>
            ) : (
              <p className="kp-card__line">
                {runs.loading ? 'Loading…' : !runs.active ? 'No plan. Log any run or pick a plan in Running.' : runs.upcoming ? `Next up: ${runs.upcoming.title}, ${weekdayLong(runs.upcoming.date)}.` : 'Plan finished. Legend.'}
              </p>
            )}
          </section>
          <section className="kp-card kp-card--lime" aria-labelledby="kp-stats-title">
            <h2 id="kp-stats-title" className="kp-h2">Numbers</h2>
            <dl className="kp-stats">
              <div><dt>Streak</dt><dd>{activity.streak}</dd></div>
              <div><dt>This week</dt><dd>{activity.thisWeek}</dd></div>
              {runs.daysToRace !== null
                ? <div><dt>To race</dt><dd>{Math.max(0, runs.daysToRace)}</dd></div>
                : <div><dt>Runs</dt><dd>{runs.history.length}</dd></div>}
            </dl>
          </section>
        </aside>
      </div>
      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Run!" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── Week ───────────────────────────────────────────────────────────────────

export function KineticWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const day = plan.days.find(item => item.date === selected) ?? plan.days[0]

  const moveWeek = (delta: number) => {
    const next = addDays(plan.weekStart, delta)
    setStart(next)
    setSelected(next)
  }

  return (
    <article className="kp-screen" aria-labelledby="kp-week-title">
      <header className="kp-hero kp-hero--row">
        <h1 id="kp-week-title" className="kp-display">Week.</h1>
        <div className="kp-pager" role="group" aria-label="Choose week">
          <button type="button" className="kp-btn kp-btn--paper" onClick={() => moveWeek(-7)}>← Prev</button>
          <button type="button" className="kp-btn kp-btn--paper" onClick={() => { setStart(weekStartOf(today)); setSelected(today) }}>Now</button>
          <button type="button" className="kp-btn kp-btn--paper" onClick={() => moveWeek(7)}>Next →</button>
          <button type="button" className="kp-btn" onClick={() => setWeekBuilder(true)}>Build week</button>
        </div>
      </header>
      <div className="kp-tiles" role="group" aria-label="Days of the week">
        {plan.days.map((item, index) => {
          const done = item.slots.filter(slot => slot.done).length
          return (
            <button
              key={item.date}
              type="button"
              aria-pressed={item.date === day.date}
              className={cx('kp-tile', item.date === day.date && 'is-selected', item.complete && 'is-done', item.date === today && 'is-today')}
              onClick={() => setSelected(item.date)}
            >
              <small>{DOW_SHORT[index]}</small>
              <b>{item.date.slice(8, 10)}</b>
              <span>{item.slots.length ? `${done}/${item.slots.length}` : 'REST'}</span>
            </button>
          )
        })}
      </div>
      <section aria-labelledby="kp-day-title">
        <h2 id="kp-day-title" className="kp-h2">{fmt(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
        <DayBlocks day={day} plan={plan} onOpen={setDetail} onBuild={setBuilder} />
      </section>
      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Library ────────────────────────────────────────────────────────────────

export function KineticLibraryPage() {
  const library = useLibraryBrowser(18)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  return (
    <article className="kp-screen" aria-labelledby="kp-lib-title">
      <header className="kp-hero kp-hero--row">
        <h1 id="kp-lib-title" className="kp-display">Moves.</h1>
        <p className="kp-kicker"><em>{library.list.isPending ? 'loading' : plural(library.total, 'move')}</em> on the wall</p>
      </header>
      <div className="kp-toolbar">
        <label className="kp-search">
          <span className="md-sr-only">Search moves</span>
          <input type="search" value={library.query} onChange={event => library.setQuery(event.target.value)} placeholder="SEARCH MOVES…" />
        </label>
        <div className="kp-chips" role="group" aria-label="Filter by type">
          <button type="button" aria-pressed={library.type === ''} className={cx('kp-chip', library.type === '' && 'is-on')} onClick={() => library.setType('')}>All</button>
          {EXERCISE_TYPES.map(value => (
            <button key={value} type="button" aria-pressed={library.type === value} className={cx('kp-chip', library.type === value && 'is-on')} onClick={() => library.setType(value)}>
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button type="button" aria-pressed={library.favouritesOnly} className={cx('kp-chip', library.favouritesOnly && 'is-on')} onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}>★ Faves</button>
        </div>
      </div>
      {library.list.isError ? (
        <p className="kp-quiet" role="alert">{library.list.error}</p>
      ) : library.items.length === 0 && !library.list.isPending ? (
        <p className="kp-empty">NOTHING MATCHES. TRY ANOTHER WORD.</p>
      ) : (
        <ul className="kp-posters">
          {library.items.map(exercise => (
            <li key={exercise.id} className={cx('kp-poster', `kp-tone-${TYPE_TONE[exercise.exerciseType]}`)}>
              <button type="button" className="kp-poster__main" onClick={() => setDetail(exercise)}>
                <span className="kp-poster__letter" aria-hidden="true">{exercise.name.charAt(0)}</span>
                <b>{exercise.name}</b>
                <small>{exercise.typeLabel}{exercise.muscleAreas[0] ? ` · ${muscleName(exercise.muscleAreas[0])}` : ''}</small>
              </button>
              <button
                type="button"
                className={cx('kp-star', exercise.isFavourite && 'is-on')}
                onClick={() => library.favourite(exercise)}
                aria-pressed={exercise.isFavourite}
                aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
              >
                ★
              </button>
            </li>
          ))}
        </ul>
      )}
      {library.totalPages > 1 ? (
        <div className="kp-pager" role="group" aria-label="Pages">
          <button type="button" className="kp-btn kp-btn--paper" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>← Prev</button>
          <span className="kp-pagenum">{library.page}/{library.totalPages}</span>
          <button type="button" className="kp-btn kp-btn--paper" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next →</button>
        </div>
      ) : null}
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Running ────────────────────────────────────────────────────────────────

function KineticPlanRunning({ runs }: { runs: RunPlan }) {
  const [weekNum, setWeekNum] = useState(runs.currentWeek)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const sessions = runs.sessionsForWeek(weekNum)
  const week = runs.weekInfo(weekNum)
  const total = runs.totalWeeks

  return (
    <article className="kp-screen" aria-labelledby="kp-run-page-title">
      <header className="kp-hero">
        <p className="kp-kicker"><em>week {runs.currentWeek} of {total}</em>{runs.daysToRace === null ? '' : (runs.daysToRace ?? 0) > 0 ? ` · ${runs.daysToRace ?? 0} days to race day` : ' · race day!'}</p>
        <h1 id="kp-run-page-title" className="kp-display kp-display--md">{runs.planName}</h1>
        <div className="kp-score" role="img" aria-label={`${runs.done} of ${runs.total} sessions logged`}>
          <b>{runs.done}</b><span>/{runs.total}</span><small>logged</small>
        </div>
        <div className="kp-bar" role="progressbar" aria-label="Plan progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={runs.pct}>
          <i style={{ width: `${runs.pct}%` }} />
        </div>
      </header>
      {runs.error ? <p className="kp-quiet" role="alert">{runs.error}</p> : null}
      <div className="kp-layout">
        <section aria-labelledby="kp-sessions-title">
          <h2 id="kp-sessions-title" className="kp-h2">Week {weekNum}{week ? ` · ${week.phase}` : ''}</h2>
          <div className="kp-pager" role="group" aria-label="Choose plan week">
            <button type="button" className="kp-btn kp-btn--paper" onClick={() => setWeekNum(n => Math.max(1, n - 1))} disabled={weekNum <= 1}>← Prev</button>
            <button type="button" className="kp-btn kp-btn--paper" onClick={() => setWeekNum(runs.currentWeek)} disabled={weekNum === runs.currentWeek}>Now</button>
            <button type="button" className="kp-btn kp-btn--paper" onClick={() => setWeekNum(n => Math.min(total, n + 1))} disabled={weekNum >= total}>Next →</button>
          </div>
          <ol className="kp-blocks kp-mt">
            {sessions.map(session => {
              const done = runs.isDone(session.date)
              return (
                <li key={session.date} className={cx('kp-block kp-block--run', done && 'is-done', session.isRest && 'is-rest')}>
                  <span className="kp-block__no" aria-hidden="true">{DOW_SHORT[session.dayOfWeek - 1].toUpperCase()}</span>
                  <span className="kp-block__name">
                    {session.title}
                    <small>{done ? `Logged · ${logLine(runs, session.date)}` : session.isRest ? 'Rest up' : sessionTargets(session)}</small>
                  </span>
                  {session.isRest ? <span /> : (
                    <button type="button" className="kp-btn kp-btn--small kp-btn--ink" onClick={() => setLogSession(session)} aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}>
                      {done ? 'Edit' : 'Log'}
                    </button>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
        <aside className="kp-side">
          <section className="kp-card kp-card--paper" aria-labelledby="kp-phases-title">
            <h2 id="kp-phases-title" className="kp-h2">Phases</h2>
            <ul className="kp-plans">
              {runs.phases.map(phase => (
                <li key={phase.num} className={cx(phase.complete && 'is-active')}>
                  <span>
                    <b>{phase.name}</b>
                    <small>Wk {phase.firstWeek}–{phase.lastWeek} · {phase.done}/{phase.total}</small>
                  </span>
                  <span className="kp-pagenum">{phase.total ? Math.round((phase.done / phase.total) * 100) : 0}%</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
      <RunLogDialog runs={runs} session={logSession} eyebrow="Run!" onClose={() => setLogSession(null)} />
    </article>
  )
}

export function KineticRunningPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  return (
    <>
      {runs.active ? <KineticPlanRunning runs={runs} /> : (
        <article className="kp-screen" aria-labelledby="kp-run-page-title">
          <header className="kp-hero">
            <p className="kp-kicker"><em>{runs.loading ? 'loading' : 'no plan yet'}</em> · {runs.history.length} runs logged</p>
            <h1 id="kp-run-page-title" className="kp-display">Run.</h1>
          </header>
          {runs.error ? <p className="kp-quiet" role="alert">{runs.error}</p> : null}
        </article>
      )}
      <RunningPanel runs={runs} />
    </>
  )
}
