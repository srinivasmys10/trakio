import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
import type { FreeRun } from '../../lib/running'
import { CANONICAL_MUSCLES, muscleName, type CanonicalMuscle } from '../muscles'
import { useMode } from '../ModeContext'
import { modePath } from '../registry'
import {
  entryLine, logLine, useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan,
  type DayNode, type ModeExercise, type ModeSlot, type RunPlan, type WeekPlan,
} from '../data'
import {
  BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, FreeRunDialog, RunLogDialog, StartPlanDialog,
} from '../ui'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { DOW_SHORT, addDays, cx, fmt, pad2, plural, stamp, weekStartOf } from '../format'
import { formatDuration, formatKm, formatPaceShort, runningStats } from '../../features/running/stats'

// ─── Shared controls ─────────────────────────────────────────────────────────

function GoSwitch({ slot, plan }: { slot: ModeSlot; plan: WeekPlan }) {
  const busy = plan.isBusy(slot.id)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={slot.done}
      aria-label={`${slot.exercise.name}: ${slot.sets} sets of ${slot.reps}. ${slot.done ? 'Go — switch back to standby' : 'Standby — switch to go'}`}
      className={cx('tm-switch', slot.done && 'is-go')}
      onClick={() => plan.toggle(slot)}
      disabled={busy}
    >
      <span className="tm-switch__track" aria-hidden="true">
        <i className="tm-switch__lamp" />
        <b className="tm-switch__knob" />
      </span>
      <span className="tm-switch__label" aria-hidden="true">{slot.done ? 'GO' : 'STANDBY'}</span>
    </button>
  )
}

function CheckRow({ slot, index, plan, onOpen, compact = false }: {
  slot: ModeSlot; index: number; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void; compact?: boolean
}) {
  const busy = plan.isBusy(slot.id)
  return (
    <li className={cx('tm-check', slot.done && 'is-go', compact && 'tm-check--compact')}>
      <span className="tm-check__no" aria-hidden="true">{pad2(index + 1)}</span>
      <GoSwitch slot={slot} plan={plan} />
      <button
        type="button"
        className="tm-check__name"
        onClick={() => onOpen(slot.exercise)}
        aria-label={`Open manual for ${slot.exercise.name}`}
      >
        <b>{slot.exercise.name}</b>
        <small>
          {slot.sets} × {slot.reps}
          {' · '}
          {slot.exercise.muscleAreas[0] ? muscleName(slot.exercise.muscleAreas[0]) : slot.exercise.typeLabel}
          {!compact && slot.exercise.muscleAreas[1] ? ` · ${muscleName(slot.exercise.muscleAreas[1])}` : ''}
        </small>
      </button>
      <span className="tm-check__status">{slot.done ? 'GO' : 'STBY'}</span>
      <button
        type="button"
        className="tm-check__remove"
        onClick={() => void plan.remove(slot)}
        disabled={busy}
        aria-label={`Remove ${slot.exercise.name} from the checklist`}
        title="Remove check (you can undo)"
      >
        ×
      </button>
    </li>
  )
}

function DayActions({ day, plan, onBuild }: { day: DayNode; plan: WeekPlan; onBuild: (date: string) => void }) {
  const has = day.slots.length > 0
  return (
    <div className="tm-actions">
      <button type="button" className="tm-btn" onClick={() => onBuild(day.date)}>
        {has ? 'Add procedure' : 'Load procedures'}
      </button>
      {has ? (
        <>
          <button
            type="button"
            className="tm-btn tm-btn--ghost"
            onClick={() => plan.setComplete(day.date, !day.complete)}
            disabled={plan.completing}
          >
            {day.complete ? 'Reopen flight day' : 'Log flight day'}
          </button>
          <button
            type="button"
            className="tm-btn tm-btn--ghost"
            onClick={() => void plan.wipe(day.date)}
            disabled={plan.clearing}
          >
            Clear checklist
          </button>
        </>
      ) : null}
    </div>
  )
}

function LampPanel({ days }: { days: Array<{ date: string; count: number }> }) {
  if (days.length === 0) return null
  return (
    <div className="tm-lamps" role="img" aria-label={`Activity lamps: ${days.filter(day => day.count > 0).length} active days in the last six months`}>
      {days.map(day => (
        <i key={day.date} className={cx(day.count > 0 && 'is-on', day.count > 1 && 'is-bright')} />
      ))}
    </div>
  )
}

// ─── Go / No-Go: today ───────────────────────────────────────────────────────

export function TminusTodayPage() {
  const { today, firstName } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)

  const day = plan.dayFor(today)
  const total = day.slots.length
  const done = day.slots.filter(slot => slot.done).length
  const remaining = total - done
  const allGo = total > 0 && remaining === 0
  const pending = plan.week.isPending && total === 0
  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false

  const status = pending
    ? 'Awaiting telemetry'
    : total === 0
      ? 'No flight scheduled'
      : allGo ? 'All checks GO · launch armed' : done > 0 ? 'Checklist in work' : 'Pre-flight standby'

  const clock = pending ? 'T-??:??:??' : allGo ? 'T-00:00:00' : `T-00:${pad2(Math.min(59, remaining))}:00`

  const lede = pending
    ? 'Pulling today’s flight procedures from mission control.'
    : total === 0
      ? `No procedures loaded for today, ${firstName}. A grounded day is a valid flight plan — rest and inspect the systems.`
      : allGo
        ? `All ${plural(total, 'procedure')} report GO, ${firstName}. The pad is clear and the launch window is open.`
        : `${done} of ${plural(total, 'procedure')} GO; ${remaining} on standby. Flip every switch to arm launch, ${firstName}.`

  return (
    <article className="tm-page" aria-labelledby="tm-today-title">
      <header className="tm-hero">
        <div>
          <p className="tm-kicker">Flight day {stamp(today)} · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="tm-today-title" className="tm-title">Go / <em>No-Go</em></h1>
        </div>
        <div className="tm-countdown" aria-label={`Countdown ${clock}. ${status}`}>
          <span className="tm-countdown__label">T-minus</span>
          <strong className="tm-countdown__clock">{clock}</strong>
          <span className="tm-countdown__status">{status}</span>
        </div>
      </header>
      <p className="tm-lede">{lede}</p>

      {plan.week.isError ? (
        <p className="tm-alert" role="alert">
          {plan.week.error}{' '}
          <button type="button" className="tm-link" onClick={() => void plan.week.refetch()}>Try again</button>
        </p>
      ) : null}

      <div className="tm-layout">
        <section className="tm-manual" aria-labelledby="tm-checklist-title">
          <header className="tm-manual__head">
            <span className="tm-manual__clip" aria-hidden="true" />
            <div>
              <p className="tm-eyebrow">Section 1 · Pre-flight checklist</p>
              <h2 id="tm-checklist-title" className="tm-h2">
                {total === 0 ? 'No procedures loaded' : `${total} ${plural(total, 'procedure')} on the pad`}
              </h2>
            </div>
            <span className="tm-badge">{total === 0 ? 'STANDBY' : `${done}/${total} GO`}</span>
          </header>

          {pending ? (
            <div className="tm-loading" role="status">
              <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
              <p>Pulling flight procedures…</p>
            </div>
          ) : total === 0 ? (
            <div className="tm-empty">
              <p className="tm-eyebrow">No check items</p>
              <p>Nothing scheduled for today. Load procedures and mission control will build a checklist from your exercise library.</p>
            </div>
          ) : (
            <ol className="tm-checks">
              {day.slots.map((slot, index) => (
                <CheckRow key={slot.id} slot={slot} index={index} plan={plan} onOpen={setDetail} />
              ))}
            </ol>
          )}

          {allGo ? (
            <div className="tm-launch" role="status">
              <span className="tm-launch__stripes" aria-hidden="true" />
              <div className="tm-launch__body">
                <p className="tm-eyebrow tm-eyebrow--light">Launch status</p>
                <strong>{day.complete ? 'Flight day logged' : 'Lift-off armed'}</strong>
                <span>
                  {day.complete
                    ? `Signed off ${stamp(today)} · all ${total} checks GO`
                    : `All ${total} checks report GO · ${done} of ${total} complete`}
                </span>
              </div>
              <span className="tm-launch__stamp" aria-hidden="true">GO</span>
            </div>
          ) : null}

          <DayActions day={day} plan={plan} onBuild={setBuilder} />
          {pending ? <p className="tm-quiet" role="status">Reading the checklist…</p> : null}
        </section>

        <aside className="tm-side">
          <section className="tm-panel" aria-labelledby="tm-advisory-title">
            <p className="tm-eyebrow">Flight advisory</p>
            <h2 id="tm-advisory-title" className="tm-h2">Next burn</h2>
            {runs.loading ? (
              <p className="tm-quiet">Checking flight dynamics…</p>
            ) : run ? (
              <>
                <p className="tm-panel__lead">{run.title}</p>
                <p className="tm-quiet">
                  {runDone ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}
                </p>
                <button
                  type="button"
                  className="tm-btn tm-btn--orange"
                  onClick={() => setLogSession(run)}
                  aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}
                >
                  {runDone ? 'Edit flight data' : 'Log the run'}
                </button>
              </>
            ) : (
              <p className="tm-quiet">
                {!runs.active
                  ? 'No flight profile loaded. Start a running block in Telemetry, or log a free run.'
                  : runs.upcoming
                    ? `No burn today. Next: ${runs.upcoming.title} on ${fmt(runs.upcoming.date, { weekday: 'long', day: 'numeric', month: 'short' })}.`
                    : 'All planned burns are logged. Coast and recover.'}
              </p>
            )}
            <Link to={modePath('tminus', 'running')} className="tm-link tm-link--arrow">Open telemetry →</Link>
          </section>

          <section className="tm-panel" aria-labelledby="tm-crew-title">
            <p className="tm-eyebrow">Crew status</p>
            <h2 id="tm-crew-title" className="tm-h2">Life support</h2>
            <dl className="tm-readouts">
              <div><dt>This week</dt><dd>{pad2(activity.thisWeek)}</dd></div>
              <div><dt>Day streak</dt><dd>{pad2(activity.streak)}</dd></div>
              <div><dt>Six months</dt><dd>{pad2(activity.total)}</dd></div>
            </dl>
            <LampPanel days={activity.days} />
            <p className="tm-fine">Every ticked exercise and logged run keeps a lamp lit.</p>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Flight telemetry" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── Flight Plan: the week ───────────────────────────────────────────────────

function stageFor(day: DayNode): { code: 'GO' | 'ACTIVE' | 'STANDBY'; label: string } {
  if (day.complete) return { code: 'GO', label: 'Lift-off' }
  const done = day.slots.filter(slot => slot.done).length
  if (day.slots.length > 0 && done > 0) return { code: 'ACTIVE', label: 'In work' }
  if (day.slots.length === 0) return { code: 'STANDBY', label: 'Rest window' }
  return { code: 'STANDBY', label: 'Standby' }
}

export function TminusFlightPlanPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const plan = useWeekPlan(start)
  const runs = useRunPlan(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const day = plan.days.find(item => item.date === selected) ?? plan.days[0]
  const done = day.slots.filter(slot => slot.done).length
  const total = day.slots.length

  const moveWeek = (delta: number) => {
    const next = addDays(plan.weekStart, delta)
    setStart(next)
    setSelected(next)
  }
  const goToday = () => {
    setStart(weekStartOf(today))
    setSelected(today)
  }

  return (
    <article className="tm-page" aria-labelledby="tm-flightplan-title">
      <header className="tm-hero tm-hero--stack">
        <div>
          <p className="tm-kicker">Section 2 · Week of {fmt(plan.weekStart, { day: 'numeric', month: 'short' })}</p>
          <h1 id="tm-flightplan-title" className="tm-title">Flight <em>Plan</em></h1>
        </div>
        <p className="tm-lede">
          Seven stages from launch window to recovery. Select a stage to load its procedures, and follow the running mission phases below.
        </p>
      </header>

      <div className="tm-pager" role="group" aria-label="Choose week">
        <button type="button" className="tm-btn tm-btn--ghost" onClick={() => moveWeek(-7)}>← Previous week</button>
        <button type="button" className="tm-btn tm-btn--ghost" onClick={goToday} disabled={plan.weekStart === weekStartOf(today)}>This week</button>
        <button type="button" className="tm-btn tm-btn--ghost" onClick={() => moveWeek(7)}>Next week →</button>
        <button type="button" className="tm-btn tm-btn--orange" onClick={() => setWeekBuilder(true)}>Build week</button>
      </div>

      {plan.week.isError ? (
        <p className="tm-alert" role="alert">
          {plan.week.error}{' '}
          <button type="button" className="tm-link" onClick={() => void plan.week.refetch()}>Try again</button>
        </p>
      ) : (
        <>
          <section className="tm-timeline" aria-label="Flight timeline">
            <span className="tm-timeline__rail" aria-hidden="true" />
            {plan.days.map((item, index) => {
              const stage = stageFor(item)
              const itemDone = item.slots.filter(slot => slot.done).length
              return (
                <button
                  key={item.date}
                  type="button"
                  aria-pressed={item.date === day.date}
                  aria-label={`Stage ${index + 1}, ${fmt(item.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${stage.label}, ${itemDone} of ${item.slots.length} procedures GO`}
                  className={cx(
                    'tm-stage',
                    item.date === day.date && 'is-selected',
                    `tm-stage--${stage.code.toLowerCase()}`,
                    item.date === today && 'is-today',
                  )}
                  onClick={() => setSelected(item.date)}
                >
                  <span className="tm-stage__dot" aria-hidden="true" />
                  <span className="tm-stage__no">Stage {pad2(index + 1)}</span>
                  <span className="tm-stage__day">{DOW_SHORT[index]}</span>
                  <span className="tm-stage__date">{fmt(item.date, { day: 'numeric', month: 'short' })}</span>
                  <span className="tm-stage__name">
                    {plan.week.isPending && item.slots.length === 0
                      ? 'Loading…'
                      : item.slots.length === 0 ? 'No checklist' : item.slots[0].exercise.name}
                  </span>
                  <span className={cx('tm-stage__code', `is-${stage.code.toLowerCase()}`)}>
                    {item.slots.length === 0 ? 'REST' : `${itemDone}/${item.slots.length} GO`}
                  </span>
                  {item.date === today ? <span className="tm-stage__today" aria-hidden="true">TODAY</span> : null}
                </button>
              )
            })}
          </section>

          <div className="tm-layout">
            <section className="tm-manual" aria-labelledby="tm-stage-title">
              <header className="tm-manual__head">
                <span className="tm-manual__clip" aria-hidden="true" />
                <div>
                  <p className="tm-eyebrow">Stage briefing · {stamp(day.date)}</p>
                  <h2 id="tm-stage-title" className="tm-h2">{fmt(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
                </div>
                <span className="tm-badge">{total === 0 ? 'REST' : `${done}/${total} GO`}</span>
              </header>

              {plan.week.isPending && total === 0 ? (
                <p className="tm-quiet" role="status">Loading stage procedures…</p>
              ) : total === 0 ? (
                <div className="tm-empty">
                  <p className="tm-eyebrow">Rest window</p>
                  <p>No checks scheduled for this stage. Leave it as recovery, or load procedures from the exercise library.</p>
                </div>
              ) : (
                <ol className="tm-checks">
                  {day.slots.map((slot, index) => (
                    <CheckRow key={slot.id} slot={slot} index={index} plan={plan} onOpen={setDetail} compact />
                  ))}
                </ol>
              )}

              {total > 0 && (day.complete || done === total) ? (
                <div className="tm-goall" role="status">
                  <span className="tm-goall__lamp" aria-hidden="true" />
                  <b>{day.complete ? 'Flight day logged' : 'All checks GO'}</b>
                  <span>{done} of {total} procedures complete</span>
                </div>
              ) : null}

              <DayActions day={day} plan={plan} onBuild={setBuilder} />
            </section>

            <aside className="tm-side">
              <section className="tm-panel" aria-labelledby="tm-missions-title">
                <p className="tm-eyebrow">Running mission profile</p>
                <h2 id="tm-missions-title" className="tm-h2">{runs.active ? runs.planName : 'No profile loaded'}</h2>
                {runs.loading ? (
                  <p className="tm-quiet">Loading mission phases…</p>
                ) : !runs.active ? (
                  <p className="tm-quiet">No running block active. Start one in Telemetry and its phases will appear here as milestones on the flight plan.</p>
                ) : (
                  <>
                    <p className="tm-quiet tm-quiet--tight">
                      Week {runs.currentWeek} of {runs.totalWeeks} · {runs.done} of {runs.total} sessions logged ({runs.pct}%)
                    </p>
                    <ol className="tm-milestones">
                      {runs.phases.map(phase => (
                        <li key={phase.num} className={cx('tm-milestone', phase.complete && 'is-done', runs.currentWeek >= phase.firstWeek && runs.currentWeek <= phase.lastWeek && 'is-current')}>
                          <span className="tm-milestone__lamp" aria-hidden="true" />
                          <span className="tm-milestone__body">
                            <b>{phase.num}. {phase.name}</b>
                            <small>Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done}/{phase.total} sessions</small>
                            <span className="tm-milestone__bar" aria-hidden="true">
                              <i style={{ width: phase.total > 0 ? `${Math.round((phase.done / phase.total) * 100)}%` : '0%' }} />
                            </span>
                          </span>
                          <span className="tm-milestone__tag">{phase.complete ? 'DONE' : runs.currentWeek >= phase.firstWeek && runs.currentWeek <= phase.lastWeek ? 'NOW' : 'NEXT'}</span>
                        </li>
                      ))}
                    </ol>
                    <Link to={modePath('tminus', 'running')} className="tm-link tm-link--arrow">Open mission telemetry →</Link>
                  </>
                )}
              </section>

              <section className="tm-panel" aria-labelledby="tm-week-summary-title">
                <p className="tm-eyebrow">Flight week summary</p>
                <h2 id="tm-week-summary-title" className="tm-h2">Stages on the pad</h2>
                <dl className="tm-readouts">
                  <div><dt>Procedures</dt><dd>{pad2(plan.days.reduce((sum, item) => sum + item.slots.length, 0))}</dd></div>
                  <div><dt>GO</dt><dd>{pad2(plan.days.reduce((sum, item) => sum + item.slots.filter(slot => slot.done).length, 0))}</dd></div>
                  <div><dt>Logged days</dt><dd>{pad2(plan.days.filter(item => item.complete).length)}</dd></div>
                </dl>
              </section>
            </aside>
          </div>
        </>
      )}

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Systems: library ────────────────────────────────────────────────────────

function systemCode(exercise: ModeExercise): string {
  const prefix = exercise.exerciseType.split('_').map(part => part[0]).join('').toUpperCase().slice(0, 3)
  return `SYS-${prefix}-${String(exercise.id).padStart(3, '0')}`
}

export function TminusSystemsPage() {
  const library = useLibraryBrowser(12)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  return (
    <article className="tm-page" aria-labelledby="tm-systems-title">
      <header className="tm-hero tm-hero--stack">
        <div>
          <p className="tm-kicker">Section 3 · Vehicle systems catalogue</p>
          <h1 id="tm-systems-title" className="tm-title">Systems</h1>
        </div>
        <p className="tm-lede">
          {library.list.isPending
            ? 'Running diagnostics on the catalogue…'
            : `${plural(library.total, 'system')} on the flight manifest. Prime the systems you trust for every mission.`}
        </p>
      </header>

      <div className="tm-filterbar">
        <label className="tm-field">
          <span>Search systems</span>
          <input
            type="search"
            value={library.query}
            onChange={event => library.setQuery(event.target.value)}
            placeholder="squat, press, core…"
          />
        </label>
        <label className="tm-field tm-field--select">
          <span>Muscle system</span>
          <select value={library.muscle} onChange={event => library.setMuscle(event.target.value as CanonicalMuscle | '')}>
            <option value="">All systems</option>
            {CANONICAL_MUSCLES.map(muscle => (
              <option key={muscle} value={muscle}>{muscleName(muscle)}</option>
            ))}
          </select>
        </label>
        <div className="tm-filters" role="group" aria-label="Filter systems by type">
          <button type="button" aria-pressed={library.type === ''} className={cx('tm-filter', library.type === '' && 'is-active')} onClick={() => library.setType('')}>
            All
          </button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={library.type === value}
              className={cx('tm-filter', library.type === value && 'is-active')}
              onClick={() => library.setType(value)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={library.favouritesOnly}
            className={cx('tm-filter tm-filter--prime', library.favouritesOnly && 'is-active')}
            onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}
          >
            ● Flight kit
          </button>
        </div>
      </div>

      <p className="tm-resultline" aria-live="polite">
        {library.list.isPending
          ? 'Querying systems…'
          : library.total === 0
            ? 'No systems match the query.'
            : `Systems ${library.rangeStart}–${library.rangeEnd} of ${library.total}`}
        {library.filtered ? (
          <>
            {' · '}
            <button type="button" className="tm-link" onClick={library.clear}>Reset filters</button>
          </>
        ) : null}
      </p>

      {library.list.isError ? (
        <p className="tm-alert" role="alert">
          {library.list.error}{' '}
          <button type="button" className="tm-link" onClick={() => void library.list.refetch()}>Try again</button>
        </p>
      ) : library.list.isPending ? (
        <ul className="tm-systems" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <li key={index} className="tm-system tm-system--skeleton" />)}
        </ul>
      ) : library.items.length === 0 ? (
        <div className="tm-empty tm-empty--block">
          <p className="tm-eyebrow">No matches</p>
          <p>No systems match those filters. Broaden the search or reset the panel.</p>
          {library.filtered ? <button type="button" className="tm-btn" onClick={library.clear}>Reset filters</button> : null}
        </div>
      ) : (
        <ul className="tm-systems">
          {library.items.map(exercise => (
            <li key={exercise.id} className={cx('tm-system', exercise.isFavourite && 'is-primed')}>
              <div className="tm-system__head">
                <span>{systemCode(exercise)}</span>
                <span className="tm-system__lamp" aria-hidden="true"><i /></span>
              </div>
              <button
                type="button"
                className="tm-system__main"
                onClick={() => setDetail(exercise)}
                aria-label={`Open manual for ${exercise.name}`}
              >
                <span className="tm-system__type">{exercise.typeLabel}</span>
                <strong className="tm-system__name">{exercise.name}</strong>
                <span className="tm-system__muscles">
                  {exercise.muscleAreas.length > 0
                    ? exercise.muscleAreas.slice(0, 3).map(muscleName).join(' / ')
                    : 'Unclassified system'}
                </span>
                <span className="tm-system__desc">{exercise.description || 'No manual notes filed yet.'}</span>
                <span className="tm-system__spec">Nominal dose {exercise.defaultSets} × {exercise.defaultReps}</span>
              </button>
              <div className="tm-system__foot">
                <button
                  type="button"
                  className={cx('tm-prime', exercise.isFavourite && 'is-on')}
                  aria-pressed={exercise.isFavourite}
                  aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} flight kit favourites`}
                  onClick={() => library.favourite(exercise)}
                >
                  <i aria-hidden="true" />
                  {exercise.isFavourite ? 'In flight kit' : 'Add to flight kit'}
                </button>
                <button type="button" className="tm-link" onClick={() => setDetail(exercise)}>Manual →</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {library.totalPages > 1 ? (
        <div className="tm-pager tm-pager--center" role="group" aria-label="System catalogue pages">
          <button type="button" className="tm-btn tm-btn--ghost" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>← Previous</button>
          <span className="tm-pagenum">Page {library.page} / {library.totalPages}</span>
          <button type="button" className="tm-btn tm-btn--ghost" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next →</button>
        </div>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Telemetry: running ──────────────────────────────────────────────────────

interface TrajectoryPoint {
  week: number
  label: string
  startDate: string
  plannedKm: number
  actualKm: number | null
}

interface Trajectory {
  points: TrajectoryPoint[]
  plannedTotalKm: number
  actualKm: number
  pct: number
  loggedRuns: number
  raceDate: string | null
}

function buildTrajectory(runs: RunPlan, today: string): Trajectory | null {
  const plan = runs.plan
  if (!plan || plan.weeks.length === 0) return null
  const planStart = plan.weeks[0].days[0]?.date ?? addDays(today, 7)
  const weeks = [...plan.weeks].sort((a, b) => a.weekNum - b.weekNum)
  let planned = 0
  let loggedRuns = 0
  const points: TrajectoryPoint[] = weeks.map(week => {
    planned += week.weeklyKm
    const weekEnd = addDays(week.startDate, 6)
    let actualKm: number | null = null
    if (week.startDate <= today) {
      const cutoff = weekEnd <= today ? weekEnd : today
      let sum = 0
      for (const entry of runs.history) {
        if (entry.date < planStart || entry.date > cutoff) continue
        if ((entry.distanceM ?? 0) <= 0) continue
        sum += entry.distanceM ?? 0
        if (entry.date >= week.startDate) loggedRuns += 1
      }
      actualKm = Math.round(sum / 100) / 10
    }
    return { week: week.weekNum, label: `W${week.weekNum}`, startDate: week.startDate, plannedKm: Math.round(planned * 10) / 10, actualKm }
  })
  const actualPoints = points.filter(point => point.actualKm !== null)
  const actualKm = actualPoints.length > 0 ? actualPoints[actualPoints.length - 1].actualKm ?? 0 : 0
  const plannedTotalKm = points[points.length - 1]?.plannedKm ?? 0
  return {
    points,
    plannedTotalKm,
    actualKm,
    pct: plannedTotalKm > 0 ? Math.round((actualKm / plannedTotalKm) * 100) : 0,
    loggedRuns,
    raceDate: runs.raceDate,
  }
}

const CHART_W = 720
const CHART_H = 300
const PAD = { left: 50, right: 22, top: 24, bottom: 42 }

function TrajectoryChart({ trajectory }: { trajectory: Trajectory }) {
  const { points, plannedTotalKm, actualKm, raceDate } = trajectory
  const n = points.length
  const yMax = Math.max(10, Math.ceil(Math.max(plannedTotalKm, actualKm) * 1.08 / 10) * 10)
  const innerW = CHART_W - PAD.left - PAD.right
  const innerH = CHART_H - PAD.top - PAD.bottom
  const x = (index: number) => (n <= 1 ? PAD.left + innerW / 2 : PAD.left + (index / (n - 1)) * innerW)
  const y = (km: number) => PAD.top + (1 - km / yMax) * innerH
  const plannedPath = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(1)} ${y(point.plannedKm).toFixed(1)}`).join(' ')
  const actualPoints = points.map((point, index) => ({ point, index })).filter(item => item.point.actualKm !== null)
  const actualPath = actualPoints.map(({ point, index }, order) => `${order === 0 ? 'M' : 'L'} ${x(index).toFixed(1)} ${y(point.actualKm ?? 0).toFixed(1)}`).join(' ')
  const areaPath = actualPoints.length > 1
    ? `${actualPath} L ${x(actualPoints[actualPoints.length - 1].index).toFixed(1)} ${y(0).toFixed(1)} L ${x(actualPoints[0].index).toFixed(1)} ${y(0).toFixed(1)} Z`
    : ''
  const ticks = [0, 0.25, 0.5, 0.75, 1]
  const labelEvery = Math.max(1, Math.ceil(n / 7))
  const lastIndex = n - 1
  const lastActual = actualPoints[actualPoints.length - 1]
  const summary = `Trajectory chart. Planned cumulative distance ${formatKm(plannedTotalKm * 1000)} over ${plural(n, 'week')}; logged ${formatKm(actualKm * 1000)} so far, ${trajectory.pct}% of plan${raceDate ? `, race day ${fmt(raceDate, { day: 'numeric', month: 'long' })}` : ''}.`

  return (
    <svg className="tm-chart" viewBox={`0 0 ${CHART_W} ${CHART_H}`} role="img" aria-label={summary}>
      <rect className="tm-chart__frame" x="0" y="0" width={CHART_W} height={CHART_H} rx="2" />
      {ticks.map(fraction => {
        const value = yMax * fraction
        const ty = y(value)
        return (
          <g key={fraction} aria-hidden="true">
            <line className="tm-chart__grid" x1={PAD.left} y1={ty} x2={CHART_W - PAD.right} y2={ty} />
            <text className="tm-chart__tick" x={PAD.left - 8} y={ty + 4} textAnchor="end">{value}</text>
          </g>
        )
      })}
      <text className="tm-chart__axis" x={PAD.left - 38} y={PAD.top - 10} aria-hidden="true">KM</text>
      {points.map((point, index) => (
        index % labelEvery === 0 || index === lastIndex ? (
          <text key={point.week} className="tm-chart__tick" x={x(index)} y={CHART_H - 18} textAnchor="middle" aria-hidden="true">{point.label}</text>
        ) : null
      ))}

      <line className="tm-chart__race" x1={x(lastIndex)} y1={PAD.top} x2={x(lastIndex)} y2={y(0)} aria-hidden="true" />
      <path className="tm-chart__area" d={areaPath} aria-hidden="true" />
      <path className="tm-chart__planned" d={plannedPath} aria-hidden="true" />
      {actualPoints.length > 0 ? <path className="tm-chart__actual" d={actualPath} aria-hidden="true" /> : null}

      <g aria-hidden="true">
        <circle className="tm-chart__race-marker" cx={x(lastIndex)} cy={y(plannedTotalKm)} r="6" />
        <text className="tm-chart__racelabel" x={x(lastIndex) - 10} y={y(plannedTotalKm) + 4} textAnchor="end">
          {raceDate ? 'RACE' : 'PLAN END'} · {plannedTotalKm} km
        </text>
        {lastActual ? (
          <>
            <circle className="tm-chart__you" cx={x(lastActual.index)} cy={y(lastActual.point.actualKm ?? 0)} r="5.5" />
            <text className="tm-chart__youlabel" x={Math.min(x(lastActual.index) + 10, CHART_W - 90)} y={Math.max(y(lastActual.point.actualKm ?? 0) - 10, 16)}>
              YOU · {lastActual.point.actualKm} km
            </text>
          </>
        ) : null}
      </g>
    </svg>
  )
}

function TelemetrySession({ runs, session, onLog }: {
  runs: RunPlan; session: ModeRunSession; onLog: (session: ModeRunSession) => void
}) {
  const done = runs.isDone(session.date)
  return (
    <li className={cx('tm-burn', done && 'is-done', session.isRest && 'is-rest')}>
      <span className="tm-burn__day">{DOW_SHORT[session.dayOfWeek - 1]}</span>
      <span className="tm-burn__body">
        <b>{session.title}</b>
        <small>
          {session.isRest
            ? 'Rest window · no burn scheduled'
            : done ? `Logged · ${logLine(runs, session.date)}` : sessionTargets(session)}
        </small>
      </span>
      {session.isRest ? (
        <span className="tm-burn__tag">REST</span>
      ) : (
        <button
          type="button"
          className="tm-btn tm-btn--ghost tm-btn--sm"
          onClick={() => onLog(session)}
          aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}
        >
          {done ? 'Edit data' : 'Log run'}
        </button>
      )}
    </li>
  )
}

export function TminusTelemetryPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [freeOpen, setFreeOpen] = useState(false)
  const [editing, setEditing] = useState<FreeRun | null>(null)
  const [starting, setStarting] = useState<string | null>(null)
  const [weekChoice, setWeekChoice] = useState<number | null>(null)

  const trajectory = useMemo(() => buildTrajectory(runs, today), [runs, today])
  const stats = useMemo(() => runningStats(runs.history, today, 12), [runs.history, today])

  const totalWeeks = Math.max(1, runs.totalWeeks)
  const activeWeek = Math.min(Math.max(1, weekChoice ?? runs.currentWeek), totalWeeks)
  const sessions = runs.active ? runs.sessionsForWeek(activeWeek) : []
  const week = runs.active ? runs.weekInfo(activeWeek) : null

  const lede = runs.loading
    ? 'Acquiring telemetry signal…'
    : runs.active
      ? `${runs.planName} · week ${runs.currentWeek} of ${runs.totalWeeks} · ${runs.done} of ${runs.total} sessions logged (${runs.pct}%).`
      : 'No flight profile loaded. Start a running block to plot a planned trajectory toward race day, or log free runs and watch your own line grow.'

  return (
    <article className="tm-page" aria-labelledby="tm-telemetry-title">
      <header className="tm-hero tm-hero--stack">
        <div>
          <p className="tm-kicker">Section 4 · Mission telemetry</p>
          <h1 id="tm-telemetry-title" className="tm-title">Telemetry</h1>
        </div>
        <p className="tm-lede">{lede}</p>
      </header>

      {runs.error ? (
        <p className="tm-alert" role="alert">
          {runs.error}{' '}
          <button type="button" className="tm-link" onClick={() => void runs.refetch()}>Try again</button>
        </p>
      ) : null}

      <section className="tm-telemetry" aria-labelledby="tm-trajectory-title">
        <header className="tm-telemetry__head">
          <div>
            <p className="tm-eyebrow">Cumulative distance · planned vs logged</p>
            <h2 id="tm-trajectory-title" className="tm-h2">
              {runs.active ? `Trajectory toward ${trajectory?.raceDate ? fmt(trajectory.raceDate, { day: 'numeric', month: 'long', year: 'numeric' }) : 'mission end'}` : 'Trajectory plot'}
            </h2>
          </div>
          <div className="tm-legend" aria-hidden="true">
            <span><i className="tm-legend__line tm-legend__line--plan" /> planned</span>
            <span><i className="tm-legend__line tm-legend__line--actual" /> logged</span>
            <span><i className="tm-legend__dot" /> race marker</span>
          </div>
        </header>

        {runs.loading ? (
          <div className="tm-loading" role="status">
            <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
            <p>Acquiring telemetry…</p>
          </div>
        ) : runs.active && trajectory ? (
          <>
            <div className="tm-chartwrap">
              <TrajectoryChart trajectory={trajectory} />
            </div>
            {trajectory.actualKm === 0 ? (
              <p className="tm-note" role="status">
                No distance logged in this plan window yet. The dashed line is your planned trajectory; log a run to start drawing the solid line.
              </p>
            ) : null}
            <dl className="tm-telemetry__stats">
              <div><dt>Planned total</dt><dd>{formatKm(trajectory.plannedTotalKm * 1000)}</dd></div>
              <div><dt>Logged so far</dt><dd>{formatKm(trajectory.actualKm * 1000)}</dd></div>
              <div><dt>Toward race</dt><dd>{trajectory.pct}%</dd></div>
              <div><dt>Sessions logged</dt><dd>{runs.done}/{runs.total}</dd></div>
            </dl>
          </>
        ) : (
          <div className="tm-empty tm-empty--block">
            <p className="tm-eyebrow">No trajectory on file</p>
            <p>
              There is no active running block, so there is no planned line to compare against. Load a flight profile below, or log free runs and they will be tracked in your flight history.
              {runs.history.length > 0 ? ` You already have ${plural(runs.history.length, 'run')} on file.` : ''}
            </p>
            <div className="tm-actions">
              <button type="button" className="tm-btn tm-btn--orange" onClick={() => setFreeOpen(true)}>Log a free run</button>
            </div>
          </div>
        )}
      </section>

      <div className="tm-layout tm-layout--telemetry">
        <section className="tm-manual" aria-labelledby="tm-burn-title">
          <header className="tm-manual__head">
            <span className="tm-manual__clip" aria-hidden="true" />
            <div>
              <p className="tm-eyebrow">Flight log · weekly burns</p>
              <h2 id="tm-burn-title" className="tm-h2">{runs.active ? runs.planName : 'No active flight profile'}</h2>
            </div>
            <button type="button" className="tm-btn tm-btn--orange tm-btn--sm" onClick={() => setFreeOpen(true)}>Log free run</button>
          </header>

          {runs.active ? (
            <>
              <div className="tm-progress" role="progressbar" aria-label="Plan progress" aria-valuemin={0} aria-valuemax={runs.total} aria-valuenow={runs.done}>
                <i style={{ width: `${runs.pct}%` }} />
              </div>
              <p className="tm-quiet">
                {runs.done} of {runs.total} sessions logged
                {runs.raceDate && runs.daysToRace !== null
                  ? runs.daysToRace > 0
                    ? ` · ${plural(runs.daysToRace, 'day')} until race day`
                    : runs.daysToRace === 0 ? ' · race day is today' : ' · race day has passed'
                  : ''}
              </p>
              <div className="tm-pager" role="group" aria-label="Choose plan week">
                <button type="button" className="tm-btn tm-btn--ghost tm-btn--sm" onClick={() => setWeekChoice(activeWeek - 1)} disabled={activeWeek <= 1}>← Prev week</button>
                <button type="button" className="tm-btn tm-btn--ghost tm-btn--sm" onClick={() => setWeekChoice(null)} disabled={activeWeek === runs.currentWeek}>This week</button>
                <button type="button" className="tm-btn tm-btn--ghost tm-btn--sm" onClick={() => setWeekChoice(activeWeek + 1)} disabled={activeWeek >= totalWeeks}>Next week →</button>
                <button type="button" className="tm-btn tm-btn--ghost tm-btn--sm" onClick={() => void runs.stop()}>Stop plan</button>
              </div>
              <p className="tm-eyebrow tm-weeklabel">
                Week {activeWeek}{week ? ` · ${week.phase} · ${week.weeklyKm} km planned` : ''}
              </p>
              <ul className="tm-burns">
                {sessions.map(session => (
                  <TelemetrySession key={session.date} runs={runs} session={session} onLog={setLogSession} />
                ))}
              </ul>
            </>
          ) : (
            <div className="tm-empty">
              <p className="tm-eyebrow">Grounded</p>
              <p>No running block active. Choose a flight profile below to start tracking planned versus logged distance.</p>
            </div>
          )}
        </section>

        <aside className="tm-side">
          <section className="tm-panel" aria-labelledby="tm-tele-stats-title">
            <p className="tm-eyebrow">12-week instruments</p>
            <h2 id="tm-tele-stats-title" className="tm-h2">Telemetry readouts</h2>
            <dl className="tm-readouts tm-readouts--two">
              <div><dt>Distance</dt><dd>{formatKm(stats.range.distanceM)}</dd></div>
              <div><dt>Runs</dt><dd>{pad2(stats.range.runs)}</dd></div>
              <div><dt>Time</dt><dd>{stats.range.durationS > 0 ? formatDuration(stats.range.durationS) : '—'}</dd></div>
              <div><dt>Avg pace</dt><dd>{formatPaceShort(stats.range.paceSPerKm)}</dd></div>
            </dl>
            <p className="tm-fine">
              {stats.longest
                ? `Longest run: ${formatKm(stats.longest.distanceM)} on ${fmt(stats.longest.date, { day: 'numeric', month: 'short' })}.`
                : 'No runs with distance logged yet. Log a run and the instruments will wake up.'}
            </p>
          </section>

          <section className="tm-panel" aria-labelledby="tm-history-title">
            <div className="tm-panel__head">
              <div>
                <p className="tm-eyebrow">Return signal</p>
                <h2 id="tm-history-title" className="tm-h2">Recent flight log</h2>
              </div>
              <button type="button" className="tm-btn tm-btn--ghost tm-btn--sm" onClick={() => setFreeOpen(true)}>Add</button>
            </div>
            {runs.history.length === 0 ? (
              <p className="tm-quiet">No flights logged yet.</p>
            ) : (
              <ul className="tm-history">
                {runs.history.slice(0, 6).map(entry => (
                  <li key={entry.key} className="tm-history__item">
                    <span className="tm-history__date">{fmt(entry.date, { day: 'numeric', month: 'short' })}</span>
                    <span className="tm-history__body">
                      <b>{entry.title}</b>
                      <small>{entryLine(entry)}</small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="tm-panel" aria-labelledby="tm-free-title">
            <div className="tm-panel__head">
              <div>
                <p className="tm-eyebrow">Unplanned burns</p>
                <h2 id="tm-free-title" className="tm-h2">Free runs</h2>
              </div>
            </div>
            {runs.freeRuns.length === 0 ? (
              <p className="tm-quiet">No free runs on file.</p>
            ) : (
              <ul className="tm-freelist">
                {runs.freeRuns.map(run => (
                  <li key={run.ref} className="tm-freerun">
                    <span className="tm-freerun__date">{fmt(run.date, { day: 'numeric', month: 'short' })}</span>
                    <span className="tm-freerun__body">
                      <b>{entryLine(run)}</b>
                      <small>{run.notes ?? 'No notes on file.'}</small>
                    </span>
                    <span className="tm-freerun__tools">
                      <button type="button" className="tm-link" onClick={() => setEditing(run)} aria-label={`Edit free run on ${run.date}`}>Edit</button>
                      <button type="button" className="tm-link tm-link--danger" onClick={() => void runs.deleteFreeRun(run)} aria-label={`Delete free run on ${run.date}`}>Delete</button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <section className="tm-profiles" aria-labelledby="tm-profiles-title">
        <div className="tm-profiles__head">
          <div>
            <p className="tm-eyebrow">Flight profiles</p>
            <h2 id="tm-profiles-title" className="tm-h2">Select a running mission</h2>
          </div>
        </div>
        <ul className="tm-profilelist">
          {runs.catalogue.map(plan => {
            const isActive = runs.template?.id === plan.id
            return (
              <li key={plan.id} className={cx('tm-profile', isActive && 'is-on')}>
                <div className="tm-profile__body">
                  <p className="tm-eyebrow">{plan.goal} · {plan.weeks} weeks · {plan.level}</p>
                  <b>{plan.name}</b>
                  <small>{plan.description}</small>
                </div>
                <button
                  type="button"
                  className={cx('tm-btn', isActive ? 'tm-btn--ghost' : 'tm-btn--orange')}
                  onClick={() => setStarting(plan.id)}
                  aria-label={isActive ? `Restart ${plan.name}` : `Start ${plan.name}`}
                >
                  {isActive ? 'Restart' : 'Start'}
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Flight telemetry" onClose={() => setLogSession(null)} />
      <FreeRunDialog
        runs={runs}
        open={freeOpen || editing !== null}
        run={editing}
        onClose={() => { setFreeOpen(false); setEditing(null) }}
      />
      <StartPlanDialog runs={runs} planId={starting} onClose={() => setStarting(null)} />
    </article>
  )
}
