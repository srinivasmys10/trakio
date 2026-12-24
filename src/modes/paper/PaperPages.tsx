import { useState } from 'react'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
import { useMode } from '../ModeContext'
import {
  useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan, type ActivityDay, type ModeExercise, type ModeSlot, type RunPlan, type WeekPlan, logLine,
} from '../data'
import { BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, RunLogDialog, RunningPanel } from '../ui'
import { muscleName } from '../muscles'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { DOW_SHORT, addDays, cx, fmt, ordinal, plural, weekStartOf, weekdayLong } from '../format'

function SlotRow({ slot, index, plan, onOpen, compact = false }: {
  slot: ModeSlot; index: number; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void; compact?: boolean
}) {
  const busy = plan.isBusy(slot.id)
  return (
    <li className={cx('pl-entry', slot.done && 'is-done', compact && 'pl-entry--compact')}>
      <span className="pl-entry__no" aria-hidden="true">{index + 1}.</span>
      <button
        type="button"
        role="checkbox"
        aria-checked={slot.done}
        aria-label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
        className="pl-tick"
        onClick={() => plan.toggle(slot)}
        disabled={busy}
      />
      <button type="button" className="pl-entry__name" onClick={() => onOpen(slot.exercise)}>
        {slot.exercise.name}
        {!compact && slot.exercise.muscleAreas[0] ? <small>{slot.exercise.muscleAreas.slice(0, 2).map(muscleName).join(' & ')}</small> : null}
      </button>
      <span className="pl-entry__dose">{slot.sets} × {slot.reps}</span>
      <button
        type="button"
        className="pl-entry__strike"
        onClick={() => void plan.remove(slot)}
        disabled={busy}
        aria-label={`Remove ${slot.exercise.name} from this day`}
        title="Strike out (you can undo)"
      >
        ×
      </button>
    </li>
  )
}

function Register({ days }: { days: ActivityDay[] }) {
  if (days.length === 0) return null
  return (
    <div className="pl-register" role="img" aria-label={`Training register: ${days.filter(day => day.count > 0).length} active days in six months`}>
      {days.map(day => <i key={day.date} className={cx(day.count > 0 && 'is-on', day.count > 1 && 'is-strong')} />)}
    </div>
  )
}

function RoadEntry({ runs, session, onLog }: { runs: RunPlan; session: ModeRunSession; onLog: (session: ModeRunSession) => void }) {
  const done = runs.isDone(session.date)
  return (
    <li className={cx('pl-road', done && 'is-done', session.isRest && 'is-rest')}>
      <span className="pl-road__day">{DOW_SHORT[session.dayOfWeek - 1]}</span>
      <span className="pl-road__body">
        <b>{session.title}</b>
        <small>{done ? `Logged · ${logLine(runs, session.date)}` : session.isRest ? 'Rest and recover' : sessionTargets(session)}</small>
      </span>
      {session.isRest ? null : (
        <button type="button" className="pl-link" onClick={() => onLog(session)} aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}>
          {done ? 'Edit' : 'Log'}
        </button>
      )}
    </li>
  )
}

// ─── Today ──────────────────────────────────────────────────────────────────

export function PaperTodayPage() {
  const { today, firstName } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const day = plan.dayFor(today)
  const done = day.slots.filter(slot => slot.done).length
  const remaining = day.slots.length - done
  const lede = plan.week.isPending
    ? 'The register is being read.'
    : day.slots.length === 0
      ? `Nothing is entered for today, ${firstName}. A rest day is an entry too, or build a session below.`
      : remaining === 0
        ? `Every line of today’s work is struck through, ${firstName}. A complete day.`
        : `${plural(remaining, 'entry', 'entries')} of ${day.slots.length} remain for today, ${firstName}. Tick each one as it is done.`
  const run = runs.todays

  return (
    <article className="pl-page" aria-labelledby="pl-today-title">
      <p className="pl-kicker">The day’s entry</p>
      <h1 id="pl-today-title" className="pl-headline">{weekdayLong(today)}, the {ordinal(Number(today.slice(8, 10)))}.</h1>
      <p className="pl-lede">{lede}</p>

      <div className="pl-columns">
        <section className="pl-col-main" aria-labelledby="pl-work-title">
          <h2 id="pl-work-title" className="pl-section">The day’s work <span>{day.slots.length ? `${done} of ${day.slots.length}` : ''}</span></h2>
          {plan.week.isError ? (
            <p className="pl-quiet" role="alert">
              {plan.week.error}{' '}
              <button type="button" className="pl-link" onClick={() => void plan.week.refetch()}>Try again</button>
            </p>
          ) : day.slots.length === 0 ? (
            <p className="pl-quiet">{plan.week.isPending ? 'Reading…' : 'No entries yet.'}</p>
          ) : (
            <ol className="pl-ledger">
              {day.slots.map((slot, index) => <SlotRow key={slot.id} slot={slot} index={index} plan={plan} onOpen={setDetail} />)}
            </ol>
          )}
          <div className="pl-actions">
            <button type="button" className="pl-btn" onClick={() => setBuilder(today)}>{day.slots.length ? 'Add to the day' : 'Build today'}</button>
            {day.slots.length > 0 ? (
              <>
                <button type="button" className="pl-btn pl-btn--quiet" onClick={() => plan.setComplete(today, !day.complete)} disabled={plan.completing}>
                  {day.complete ? 'Reopen the day' : 'Mark the day complete'}
                </button>
                <button type="button" className="pl-btn pl-btn--quiet" onClick={() => void plan.wipe(today)} disabled={plan.clearing}>Clear the day</button>
              </>
            ) : null}
          </div>
        </section>

        <aside className="pl-col-side">
          <section aria-labelledby="pl-road-title">
            <h2 id="pl-road-title" className="pl-section">On the road</h2>
            {runs.loading ? (
              <p className="pl-quiet">Reading the plan…</p>
            ) : !runs.active ? (
              <p className="pl-quiet">No plan of record. Start one, or log any run, under Road Notes.</p>
            ) : run ? (
              <ul className="pl-roadlist"><RoadEntry runs={runs} session={run} onLog={setLogSession} /></ul>
            ) : runs.upcoming ? (
              <p className="pl-quiet">
                No run today. Next: <b>{runs.upcoming.title}</b>, {fmt(runs.upcoming.date, { weekday: 'long', day: 'numeric', month: 'short' })}.
              </p>
            ) : (
              <p className="pl-quiet">Every session of {runs.planName} is logged.</p>
            )}
            {runs.daysToRace !== null ? <p className="pl-quiet pl-small">{(runs.daysToRace ?? 0) > 0 ? `${plural(runs.daysToRace ?? 0, 'day')} to race day.` : runs.daysToRace === 0 ? 'Race day is today.' : 'Race day has passed.'}</p> : null}
          </section>

          <section aria-labelledby="pl-tally-title">
            <h2 id="pl-tally-title" className="pl-section">The tally</h2>
            <dl className="pl-tally">
              <div><dt>This week</dt><dd>{activity.thisWeek}</dd></div>
              <div><dt>Day streak</dt><dd>{activity.streak}</dd></div>
              <div><dt>Six months</dt><dd>{activity.total}</dd></div>
            </dl>
            <Register days={activity.days} />
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Road notes" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── The Week ───────────────────────────────────────────────────────────────

export function PaperWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const end = addDays(plan.weekStart, 6)
  const entries = plan.days.reduce((sum, day) => sum + day.slots.length, 0)
  const complete = plan.days.filter(day => day.complete).length

  return (
    <article className="pl-page" aria-labelledby="pl-week-title">
      <p className="pl-kicker">The week in hand</p>
      <h1 id="pl-week-title" className="pl-headline">
        {fmt(plan.weekStart, { day: 'numeric', month: 'long' })} to {fmt(end, { day: 'numeric', month: 'long' })}
      </h1>
      <p className="pl-lede">{plural(entries, 'entry', 'entries')} across the week · {plural(complete, 'day')} complete.</p>
      <div className="pl-pager" role="group" aria-label="Choose week">
        <button type="button" className="pl-link" onClick={() => setStart(addDays(plan.weekStart, -7))}>← Previous week</button>
        <button type="button" className="pl-link" onClick={() => setStart(weekStartOf(today))} disabled={plan.weekStart === weekStartOf(today)}>This week</button>
        <button type="button" className="pl-link" onClick={() => setStart(addDays(plan.weekStart, 7))}>Next week →</button>
        <button type="button" className="pl-link" onClick={() => setWeekBuilder(true)}>Build week</button>
      </div>

      {plan.week.isError ? (
        <p className="pl-quiet" role="alert">{plan.week.error}</p>
      ) : (
        <div className="pl-week">
          {plan.days.map(day => {
            const done = day.slots.filter(slot => slot.done).length
            return (
              <section key={day.date} className={cx('pl-day', day.date === today && 'is-today')} aria-label={fmt(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}>
                <header className="pl-day__head">
                  <h2>{day.weekday} <span>{fmt(day.date, { day: 'numeric', month: 'short' })}</span></h2>
                  <span className="pl-day__status">{day.slots.length === 0 ? 'Rest' : day.complete ? 'Complete' : `${done} of ${day.slots.length}`}</span>
                </header>
                {day.slots.length > 0 ? (
                  <ol className="pl-ledger">
                    {day.slots.map((slot, index) => <SlotRow key={slot.id} slot={slot} index={index} plan={plan} onOpen={setDetail} compact />)}
                  </ol>
                ) : null}
                <div className="pl-day__actions">
                  <button type="button" className="pl-link" onClick={() => setBuilder(day.date)}>{day.slots.length ? 'Add' : 'Build'}</button>
                  {day.slots.length > 0 ? (
                    <>
                      <button type="button" className="pl-link" onClick={() => plan.setComplete(day.date, !day.complete)} disabled={plan.completing}>{day.complete ? 'Reopen' : 'Complete'}</button>
                      <button type="button" className="pl-link" onClick={() => void plan.wipe(day.date)} disabled={plan.clearing} aria-label={`Clear ${day.weekday}`}>Clear</button>
                    </>
                  ) : null}
                </div>
              </section>
            )
          })}
        </div>
      )}

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />

      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── The Index ──────────────────────────────────────────────────────────────

export function PaperIndexPage() {
  const library = useLibraryBrowser(24)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const groups = new Map<string, ModeExercise[]>()
  for (const exercise of library.items) {
    const letter = exercise.name.trim().charAt(0).toUpperCase() || '#'
    groups.set(letter, [...(groups.get(letter) ?? []), exercise])
  }

  return (
    <article className="pl-page" aria-labelledby="pl-index-title">
      <p className="pl-kicker">Every movement on file</p>
      <h1 id="pl-index-title" className="pl-headline">The Index</h1>
      <div className="pl-index-tools">
        <label className="pl-search">
          <span>Search the index</span>
          <input type="search" value={library.query} onChange={event => library.setQuery(event.target.value)} placeholder="squat, hamstrings, row…" />
        </label>
        <div className="pl-filters" role="group" aria-label="Filter by type">
          <button type="button" aria-pressed={library.type === ''} className={cx('pl-filter', library.type === '' && 'is-active')} onClick={() => library.setType('')}>All</button>
          {EXERCISE_TYPES.map(value => (
            <button key={value} type="button" aria-pressed={library.type === value} className={cx('pl-filter', library.type === value && 'is-active')} onClick={() => library.setType(value)}>
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button type="button" aria-pressed={library.favouritesOnly} className={cx('pl-filter', library.favouritesOnly && 'is-active')} onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}>
            ★ Favourites
          </button>
        </div>
      </div>
      <p className="pl-quiet" aria-live="polite">
        {library.list.isPending ? 'Opening the index…' : library.total === 0 ? 'Nothing in the index matches.' : `Entries ${library.rangeStart}–${library.rangeEnd} of ${library.total}`}
        {library.filtered ? <>{' · '}<button type="button" className="pl-link" onClick={library.clear}>Clear filters</button></> : null}
      </p>
      {library.list.isError ? (
        <p className="pl-quiet" role="alert">{library.list.error}</p>
      ) : (
        <div className="pl-index">
          {[...groups.entries()].map(([letter, exercises]) => (
            <section key={letter} className="pl-index__group" aria-label={`Entries under ${letter}`}>
              <h2 className="pl-index__letter">{letter}</h2>
              <ul>
                {exercises.map(exercise => (
                  <li key={exercise.id} className="pl-index__entry">
                    <button type="button" className="pl-index__name" onClick={() => setDetail(exercise)}>
                      <span>{exercise.name}</span>
                      <i aria-hidden="true" />
                      <small>{exercise.typeLabel}{exercise.muscleAreas[0] ? ` · ${muscleName(exercise.muscleAreas[0])}` : ''}</small>
                    </button>
                    <button
                      type="button"
                      className={cx('pl-star', exercise.isFavourite && 'is-on')}
                      onClick={() => library.favourite(exercise)}
                      aria-pressed={exercise.isFavourite}
                      aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                    >
                      {exercise.isFavourite ? '★' : '☆'}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {library.totalPages > 1 ? (
        <div className="pl-pager" role="group" aria-label="Pages">
          <button type="button" className="pl-link" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>← Previous leaf</button>
          <span>Leaf {library.page} of {library.totalPages}</span>
          <button type="button" className="pl-link" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next leaf →</button>
        </div>
      ) : null}
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Road Notes ─────────────────────────────────────────────────────────────

function PaperPlanNotes({ runs }: { runs: RunPlan }) {
  const [weekNum, setWeekNum] = useState(runs.currentWeek)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const sessions = runs.sessionsForWeek(weekNum)
  const week = runs.weekInfo(weekNum)
  const total = runs.totalWeeks

  return (
    <article className="pl-page" aria-labelledby="pl-road-page-title">
      <p className="pl-kicker">Road notes</p>
      <h1 id="pl-road-page-title" className="pl-headline">{runs.planName}</h1>
      <p className="pl-lede">
        {runs.loading
          ? 'Reading the running plan…'
          : `Week ${runs.currentWeek} of ${total} · ${runs.done} of ${runs.total} sessions logged (${runs.pct}%). ${(runs.daysToRace ?? 0) > 0 ? `${plural(runs.daysToRace ?? 0, 'day')} to race day, ${fmt(runs.raceDate ?? '', { day: 'numeric', month: 'long', year: 'numeric' })}.` : ''}`}
      </p>
      {runs.error ? (
        <p className="pl-quiet" role="alert">{runs.error} <button type="button" className="pl-link" onClick={() => void runs.refetch()}>Try again</button></p>
      ) : null}

      <div className="pl-columns">
        <section className="pl-col-main" aria-labelledby="pl-sessions-title">
          <h2 id="pl-sessions-title" className="pl-section">
            Week {weekNum}{week ? ` · ${week.phase}` : ''} <span>{week ? `${week.weeklyKm} km · ${week.focus}` : ''}</span>
          </h2>
          <ul className="pl-roadlist">
            {sessions.map(session => <RoadEntry key={session.date} runs={runs} session={session} onLog={setLogSession} />)}
          </ul>
          <div className="pl-pager" role="group" aria-label="Choose plan week">
            <button type="button" className="pl-link" onClick={() => setWeekNum(n => Math.max(1, n - 1))} disabled={weekNum <= 1}>← Previous week</button>
            <button type="button" className="pl-link" onClick={() => setWeekNum(runs.currentWeek)} disabled={weekNum === runs.currentWeek}>This week</button>
            <button type="button" className="pl-link" onClick={() => setWeekNum(n => Math.min(total, n + 1))} disabled={weekNum >= total}>Next week →</button>
          </div>
          <div className="pl-progress" role="progressbar" aria-label="Plan progress" aria-valuemin={0} aria-valuemax={runs.total} aria-valuenow={runs.done}>
            <i style={{ width: `${runs.pct}%` }} />
          </div>
        </section>
        <aside className="pl-col-side" aria-labelledby="pl-phases-title">
          <h2 id="pl-phases-title" className="pl-section">The phases</h2>
          <ul className="pl-plans">
            {runs.phases.map(phase => (
              <li key={phase.num} className={cx('pl-plan', phase.complete && 'is-active')}>
                <span>
                  <b>{phase.num}. {phase.name}</b>
                  <small>Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done} of {phase.total} logged</small>
                </span>
                <span className="pl-quiet pl-small">{phase.complete ? 'Complete' : ''}</span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
      <RunLogDialog runs={runs} session={logSession} eyebrow="Road notes" onClose={() => setLogSession(null)} />
    </article>
  )
}

export function PaperRoadPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  return (
    <>
      {runs.active ? <PaperPlanNotes runs={runs} /> : (
        <article className="pl-page" aria-labelledby="pl-road-page-title">
          <p className="pl-kicker">Road notes</p>
          <h1 id="pl-road-page-title" className="pl-headline">{runs.loading ? 'Reading…' : 'No plan of record'}</h1>
          <p className="pl-lede">Log any run below, or start one of the prebuilt plans. Its sessions will be written into these notes week by week.</p>
          {runs.error ? <p className="pl-quiet" role="alert">{runs.error}</p> : null}
        </article>
      )}
      <RunningPanel runs={runs} />
    </>
  )
}
