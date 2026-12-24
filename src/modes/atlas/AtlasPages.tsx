import { useState } from 'react'
import BodyDiagram from '../../features/library/BodyDiagram'
import { useMode } from '../ModeContext'
import {
  slotLoad, useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan, type DayNode, type ModeExercise, type ModeSlot, type WeekPlan, logLine, type RunPlan,
} from '../data'
import { BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, RunLogDialog, RunningPanel } from '../ui'
import { CANONICAL_MUSCLES, muscleName } from '../muscles'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { DOW_SHORT, addDays, cx, fmt, plural, weekStartOf, weekdayLong } from '../format'

function LoadChart({ slots, title }: { slots: ModeSlot[]; title: string }) {
  const load = slotLoad(slots)
  const max = load[0]?.score ?? 1
  return (
    <div className="ba-load">
      <h2>{title}</h2>
      {load.length === 0 ? (
        <p className="ba-muted">No load recorded.</p>
      ) : (
        <ul>
          {load.slice(0, 8).map((item, index) => (
            <li key={item.area} className={cx(index === 0 && 'is-primary')}>
              <span>{muscleName(item.area)}</span>
              <i aria-hidden="true"><b style={{ width: `${Math.round((item.score / max) * 100)}%` }} /></i>
              <small>{item.score}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Figure({ slots, caption }: { slots: ModeSlot[]; caption: string }) {
  return (
    <figure className="ba-figure">
      <BodyDiagram areas={slotLoad(slots).map(item => item.area)} />
      <figcaption>{caption}</figcaption>
    </figure>
  )
}

function Specimen({ slot, plan, onOpen }: { slot: ModeSlot; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void }) {
  const busy = plan.isBusy(slot.id)
  return (
    <li className={cx('ba-spec', slot.done && 'is-done')}>
      <button
        type="button"
        role="checkbox"
        aria-checked={slot.done}
        aria-label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
        className="ba-tick"
        onClick={() => plan.toggle(slot)}
        disabled={busy}
      />
      <div className="ba-spec__body">
        <button type="button" className="ba-spec__name" onClick={() => onOpen(slot.exercise)}>{slot.exercise.name}</button>
        <span className="ba-tags">
          {slot.exercise.muscleAreas.slice(0, 4).map((area, index) => (
            <em key={`${area}-${index}`} className={cx(index === 0 && 'is-primary')}>{muscleName(area)}</em>
          ))}
        </span>
      </div>
      <span className="ba-spec__dose">{slot.sets}×{slot.reps}</span>
      <button
        type="button"
        className="ba-x"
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

function DayPanel({ day, plan, onBuild, onOpen, heading }: {
  day: DayNode; plan: WeekPlan; onBuild: (date: string) => void; onOpen: (exercise: ModeExercise) => void; heading: string
}) {
  const done = day.slots.filter(slot => slot.done).length
  return (
    <section className="ba-panel" aria-label={heading}>
      <header className="ba-panel__head">
        <h2>{heading}</h2>
        <span>{day.slots.length ? `${done}/${day.slots.length} done` : 'Rest'}</span>
      </header>
      {plan.week.isError ? (
        <p className="ba-muted" role="alert">{plan.week.error}</p>
      ) : day.slots.length === 0 ? (
        <p className="ba-muted">{plan.week.isPending ? 'Reading the figure…' : 'No movements on this day. Recovery is training too.'}</p>
      ) : (
        <ol className="ba-specs">
          {day.slots.map(slot => <Specimen key={slot.id} slot={slot} plan={plan} onOpen={onOpen} />)}
        </ol>
      )}
      <div className="ba-actions">
        <button type="button" className="ba-btn" onClick={() => onBuild(day.date)}>{day.slots.length ? 'Add movements' : 'Build this day'}</button>
        {day.slots.length > 0 ? (
          <>
            <button type="button" className="ba-btn ba-btn--ghost" onClick={() => plan.setComplete(day.date, !day.complete)} disabled={plan.completing}>
              {day.complete ? 'Reopen day' : 'Complete day'}
            </button>
            <button type="button" className="ba-btn ba-btn--ghost" onClick={() => void plan.wipe(day.date)} disabled={plan.clearing}>Clear day</button>
          </>
        ) : null}
      </div>
    </section>
  )
}

// ─── Today ──────────────────────────────────────────────────────────────────

export function AtlasTodayPage() {
  const { today, firstName } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const day = plan.dayFor(today)
  const load = slotLoad(day.slots)
  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false

  return (
    <article className="ba-screen" aria-labelledby="ba-today-title">
      <header className="ba-head">
        <p className="ba-kicker">Plate I · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 id="ba-today-title">Today’s <em>anatomy</em></h1>
        <p>
          {day.slots.length === 0
            ? `${firstName}, nothing loads the figure today.`
            : `${firstName}, today works ${plural(load.length, 'region')}${load[0] ? `, led by the ${muscleName(load[0].area).toLowerCase()}` : ''}.`}
        </p>
      </header>
      <div className="ba-grid">
        <div className="ba-figure-col">
          <Figure slots={day.slots} caption="The strongest colour marks the most worked region." />
          <LoadChart slots={day.slots} title="Load by region" />
        </div>
        <div className="ba-col">
          <DayPanel day={day} plan={plan} onBuild={setBuilder} onOpen={setDetail} heading="Specimens for today" />
          <section className="ba-panel ba-panel--run" aria-labelledby="ba-run-title">
            <header className="ba-panel__head">
              <h2 id="ba-run-title">Cardio</h2>
              <span>{runs.daysToRace !== null && (runs.daysToRace ?? 0) > 0 ? `${runs.daysToRace ?? 0} days to race` : runs.planName}</span>
            </header>
            {run ? (
              <div className="ba-run">
                <div>
                  <b>{run.title}</b>
                  <small>{runDone ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}</small>
                </div>
                <button type="button" className="ba-btn" onClick={() => setLogSession(run)} aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}>
                  {runDone ? 'Edit log' : 'Log run'}
                </button>
              </div>
            ) : (
              <p className="ba-muted">
                {runs.loading ? 'Reading the plan…' : !runs.active ? 'No plan running. Start one or log any run under Cardio.' : runs.upcoming ? `No run today. Next: ${runs.upcoming.title}, ${weekdayLong(runs.upcoming.date)}.` : 'Every session of the plan is logged.'}
              </p>
            )}
          </section>
          <dl className="ba-stats">
            <div><dt>Streak</dt><dd>{activity.streak}d</dd></div>
            <div><dt>This week</dt><dd>{activity.thisWeek}</dd></div>
            <div><dt>6 months</dt><dd>{activity.total}</dd></div>
          </dl>
        </div>
      </div>
      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Cardio" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── Week ───────────────────────────────────────────────────────────────────

export function AtlasWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const day = plan.days.find(item => item.date === selected) ?? plan.days[0]
  const weekSlots = plan.days.flatMap(item => item.slots)

  const moveWeek = (delta: number) => {
    const next = addDays(plan.weekStart, delta)
    setStart(next)
    setSelected(next)
  }

  return (
    <article className="ba-screen" aria-labelledby="ba-week-title">
      <header className="ba-head">
        <p className="ba-kicker">Plate II · {fmt(plan.weekStart, { day: 'numeric', month: 'short' })} – {fmt(addDays(plan.weekStart, 6), { day: 'numeric', month: 'short' })}</p>
        <h1 id="ba-week-title">The week, <em>region by region</em></h1>
        <div className="ba-pager" role="group" aria-label="Choose week">
          <button type="button" className="ba-ghost" onClick={() => moveWeek(-7)}>← Previous</button>
          <button type="button" className="ba-ghost" onClick={() => { setStart(weekStartOf(today)); setSelected(today) }}>This week</button>
          <button type="button" className="ba-ghost" onClick={() => moveWeek(7)}>Next →</button>
          <button type="button" className="ba-ghost" onClick={() => setWeekBuilder(true)}>Build week</button>
        </div>
      </header>
      <div className="ba-plates" role="group" aria-label="Days of the week">
        {plan.days.map((item, index) => {
          const lead = slotLoad(item.slots)[0]
          return (
            <button
              key={item.date}
              type="button"
              aria-pressed={item.date === day.date}
              className={cx('ba-plate', item.date === day.date && 'is-selected', item.complete && 'is-done', item.date === today && 'is-today')}
              onClick={() => setSelected(item.date)}
            >
              <small>{DOW_SHORT[index]}</small>
              <b>{item.date.slice(8, 10)}</b>
              <span>{item.slots.length ? plural(item.slots.length, 'move') : 'Rest'}</span>
              <em>{lead ? muscleName(lead.area) : '—'}</em>
            </button>
          )
        })}
      </div>
      <div className="ba-grid">
        <div className="ba-figure-col">
          <Figure slots={day.slots} caption={`${day.weekday}’s load`} />
          <LoadChart slots={weekSlots} title="Whole-week load" />
        </div>
        <div className="ba-col">
          <DayPanel day={day} plan={plan} onBuild={setBuilder} onOpen={setDetail} heading={fmt(day.date, { weekday: 'long', day: 'numeric', month: 'long' })} />
        </div>
      </div>
      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Movements ──────────────────────────────────────────────────────────────

export function AtlasMovementsPage() {
  const library = useLibraryBrowser(18)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  return (
    <article className="ba-screen" aria-labelledby="ba-moves-title">
      <header className="ba-head">
        <p className="ba-kicker">Plate III · The movement catalogue</p>
        <h1 id="ba-moves-title">Choose a <em>region</em></h1>
        <p>Pick a muscle to see every movement that works it, or search by name.</p>
      </header>
      <div className="ba-grid ba-grid--moves">
        <div className="ba-figure-col">
          <figure className="ba-figure">
            <BodyDiagram areas={library.muscle ? [library.muscle] : []} />
            <figcaption>{library.muscle ? muscleName(library.muscle) : 'No region selected'}</figcaption>
          </figure>
          <div className="ba-regions" role="group" aria-label="Filter by muscle">
            <button type="button" aria-pressed={library.muscle === ''} className={cx('ba-chip', library.muscle === '' && 'is-on')} onClick={() => library.setMuscle('')}>All regions</button>
            {CANONICAL_MUSCLES.map(area => (
              <button key={area} type="button" aria-pressed={library.muscle === area} className={cx('ba-chip', library.muscle === area && 'is-on')} onClick={() => library.setMuscle(area)}>
                {muscleName(area)}
              </button>
            ))}
          </div>
        </div>
        <div className="ba-col">
          <div className="ba-toolbar">
            <label className="ba-search">
              <span className="md-sr-only">Search movements</span>
              <input type="search" value={library.query} onChange={event => library.setQuery(event.target.value)} placeholder="Search movements…" />
            </label>
            <button type="button" aria-pressed={library.favouritesOnly} className={cx('ba-chip', library.favouritesOnly && 'is-on')} onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}>
              ★ Favourites
            </button>
          </div>
          <p className="ba-muted" aria-live="polite">
            {library.list.isPending ? 'Reading the catalogue…' : library.total === 0 ? 'No movements match.' : `${library.rangeStart}–${library.rangeEnd} of ${plural(library.total, 'movement')}`}
          </p>
          {library.list.isError ? (
            <p className="ba-muted" role="alert">{library.list.error}</p>
          ) : (
            <ul className="ba-cards">
              {library.items.map(exercise => (
                <li key={exercise.id} className="ba-card">
                  <button type="button" className="ba-card__main" onClick={() => setDetail(exercise)}>
                    <small>{exercise.typeLabel}</small>
                    <b>{exercise.name}</b>
                    <span className="ba-tags">
                      {exercise.muscleAreas.slice(0, 3).map((area, index) => (
                        <em key={`${area}-${index}`} className={cx(index === 0 && 'is-primary')}>{muscleName(area)}</em>
                      ))}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={cx('ba-star', exercise.isFavourite && 'is-on')}
                    onClick={() => library.favourite(exercise)}
                    aria-pressed={exercise.isFavourite}
                    aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                  >
                    {exercise.isFavourite ? '★' : '☆'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {library.totalPages > 1 ? (
            <div className="ba-pager" role="group" aria-label="Pages">
              <button type="button" className="ba-ghost" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>← Previous</button>
              <span>{library.page} / {library.totalPages}</span>
              <button type="button" className="ba-ghost" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next →</button>
            </div>
          ) : null}
        </div>
      </div>
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Cardio ─────────────────────────────────────────────────────────────────

function AtlasPlanCardio({ runs }: { runs: RunPlan }) {
  const [weekNum, setWeekNum] = useState(runs.currentWeek)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const sessions = runs.sessionsForWeek(weekNum)
  const week = runs.weekInfo(weekNum)
  const total = runs.totalWeeks
  const longest = Math.max(1, ...sessions.map(session => session.km ?? 0))

  return (
    <article className="ba-screen" aria-labelledby="ba-cardio-title">
      <header className="ba-head">
        <p className="ba-kicker">Plate IV · Heart and lungs</p>
        <h1 id="ba-cardio-title">{runs.planName} <em>week {weekNum}</em></h1>
        <p>
          {runs.loading
            ? 'Reading your running plan…'
            : `${runs.done} of ${runs.total} sessions logged · ${runs.pct}% of the plan${runs.daysToRace === null ? '' : (runs.daysToRace ?? 0) > 0 ? ` · ${runs.daysToRace ?? 0} days to race day` : ' · race day reached'}.`}
        </p>
        <div className="ba-pager" role="group" aria-label="Choose plan week">
          <button type="button" className="ba-ghost" onClick={() => setWeekNum(n => Math.max(1, n - 1))} disabled={weekNum <= 1}>← Previous</button>
          <button type="button" className="ba-ghost" onClick={() => setWeekNum(runs.currentWeek)} disabled={weekNum === runs.currentWeek}>This week</button>
          <button type="button" className="ba-ghost" onClick={() => setWeekNum(n => Math.min(total, n + 1))} disabled={weekNum >= total}>Next →</button>
        </div>
      </header>
      {runs.error ? <p className="ba-muted" role="alert">{runs.error}</p> : null}
      <div className="ba-grid">
        <section className="ba-panel" aria-labelledby="ba-effort-title">
          <header className="ba-panel__head">
            <h2 id="ba-effort-title">Effort, week {weekNum}</h2>
            <span>{week ? `${week.phase} · ${week.weeklyKm} km` : ''}</span>
          </header>
          {week ? <p className="ba-muted">{week.focus}</p> : null}
          <ul className="ba-effort">
            {sessions.map(session => {
              const done = runs.isDone(session.date)
              return (
                <li key={session.date} className={cx(done && 'is-done', session.isRest && 'is-rest')}>
                  <span className="ba-effort__day">{DOW_SHORT[session.dayOfWeek - 1]}</span>
                  <div className="ba-effort__body">
                    <b>{session.title}</b>
                    <i aria-hidden="true"><em style={{ width: `${session.isRest ? 4 : Math.max(6, Math.round(((session.km ?? 0) / longest) * 100))}%` }} /></i>
                    <small>{done ? `Logged · ${logLine(runs, session.date)}` : session.isRest ? 'Rest' : sessionTargets(session)}</small>
                  </div>
                  {session.isRest ? null : (
                    <button type="button" className="ba-btn ba-btn--ghost" onClick={() => setLogSession(session)} aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}>
                      {done ? 'Edit' : 'Log'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
        <section className="ba-panel" aria-labelledby="ba-phases-title">
          <header className="ba-panel__head">
            <h2 id="ba-phases-title">Phases</h2>
            <span>{runs.phases.filter(p => p.complete).length}/{runs.phases.length} cleared</span>
          </header>
          <ul className="ba-plans">
            {runs.phases.map(phase => (
              <li key={phase.num} className={cx(phase.complete && 'is-active')}>
                <div>
                  <b>{phase.name}</b>
                  <small>Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done}/{phase.total} sessions</small>
                </div>
                <span className="ba-muted">{phase.total ? Math.round((phase.done / phase.total) * 100) : 0}%</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <RunLogDialog runs={runs} session={logSession} eyebrow="Cardio" onClose={() => setLogSession(null)} />
    </article>
  )
}

export function AtlasCardioPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  return (
    <>
      {runs.active ? <AtlasPlanCardio runs={runs} /> : (
        <article className="ba-screen" aria-labelledby="ba-cardio-title">
          <header className="ba-head">
            <p className="ba-kicker">Plate IV · Heart and lungs</p>
            <h1 id="ba-cardio-title">Cardio <em>{runs.loading ? 'loading' : 'no plan yet'}</em></h1>
            <p>Log any run below, or start a prebuilt plan to see its effort week by week.</p>
          </header>
          {runs.error ? <p className="ba-muted" role="alert">{runs.error}</p> : null}
        </article>
      )}
      <RunningPanel runs={runs} />
    </>
  )
}
