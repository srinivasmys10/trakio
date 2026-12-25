import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS, type ExerciseType } from '../../types'
import type { FreeRun } from '../../lib/running'
import { formatPace, paceSecondsPerKm } from '../../lib/runLogs'
import { useMode } from '../ModeContext'
import {
  useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan,
  type DayNode, type ModeExercise, type ModeSlot, type RunPlan, type WeekPlan, logLine,
} from '../data'
import {
  BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, FreeRunDialog, ModeModal, RunLogDialog, StartPlanDialog,
} from '../ui'
import { CANONICAL_MUSCLES, muscleName, type CanonicalMuscle } from '../muscles'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { modePath } from '../registry'
import { DOW_SHORT, addDays, cx, fmt, pad2, plural, weekStartOf } from '../format'
import {
  ClothPanelStatus, LoomArt, MiniCloth, RunnerArt, WeaveSwatch, swatchLabel, weaveLook,
} from './LoomVisuals'

// ─── Shared small pieces ─────────────────────────────────────────────────────

function LoomAlert({ error, onRetry, label = 'We could not open the cloth.' }: {
  error: string | null; onRetry: () => void; label?: string
}) {
  return (
    <div className="lm-alert" role="alert">
      <p>{error ?? label}</p>
      <button type="button" className="lm-btn lm-btn--ghost lm-btn--sm" onClick={onRetry}>Try again</button>
    </div>
  )
}

function LoomLoading({ label = 'Threading the loom…' }: { label?: string }) {
  return (
    <div className="lm-loading" role="status">
      <span className="lm-loading__shuttle" aria-hidden="true" />
      <p>{label}</p>
    </div>
  )
}

function PickRow({ slot, plan, onOpen }: {
  slot: ModeSlot; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void
}) {
  const busy = plan.isBusy(slot.id)
  const look = weaveLook(slot.exercise)
  const primary = slot.exercise.muscleAreas[0] ? muscleName(slot.exercise.muscleAreas[0]) : 'Untagged'
  return (
    <li className={cx('lm-pickrow', slot.done && 'is-woven')}>
      <span className="lm-pickrow__swatch" aria-hidden="true">
        <WeaveSwatch exercise={slot.exercise} sets={slot.sets} done={slot.done} compact />
      </span>
      <div className="lm-pickrow__body">
        <button type="button" className="lm-pickrow__name" onClick={() => onOpen(slot.exercise)}>
          {slot.exercise.name}
        </button>
        <small>
          {look.colorName} · {look.patternLabel} · {slot.sets} × {slot.reps} · {primary}
        </small>
        <em className={cx(slot.done ? 'is-woven' : 'is-float')}>
          {slot.done ? 'Woven in' : 'Exposed float'}
        </em>
      </div>
      <div className="lm-pickrow__actions">
        <button
          type="button"
          className={cx('lm-chip', slot.done && 'is-on')}
          onClick={() => plan.toggle(slot)}
          disabled={busy}
          aria-label={slot.done ? `Unweave ${slot.exercise.name}` : `Weave ${slot.exercise.name} into the cloth`}
        >
          {slot.done ? 'Woven ✓' : 'Weave'}
        </button>
        <button
          type="button"
          className="lm-iconbtn"
          onClick={() => onOpen(slot.exercise)}
          aria-label={`How to do ${slot.exercise.name}`}
        >
          How to
        </button>
        <button
          type="button"
          className="lm-iconbtn lm-iconbtn--snip"
          onClick={() => void plan.remove(slot)}
          disabled={busy}
          aria-label={`Remove ${slot.exercise.name} from this cloth (you can undo)`}
          title="Snip out (you can undo)"
        >
          ×
        </button>
      </div>
    </li>
  )
}

function OffcutPanel({ activity }: { activity: ReturnType<typeof useModeActivity> }) {
  return (
    <section className="lm-panel" aria-labelledby="lm-offcut-title">
      <h2 id="lm-offcut-title" className="lm-h2">Offcuts <span>last six months</span></h2>
      <div
        className="lm-offcuts"
        role="img"
        aria-label={`Offcuts tally: ${plural(activity.total, 'active day')} in the last six months, ${activity.streak} day streak`}
      >
        {activity.days.map(day => (
          <i key={day.date} className={cx(day.count > 0 && 'is-on', day.count > 1 && 'is-strong')} />
        ))}
      </div>
      <dl className="lm-stats">
        <div><dt>This week</dt><dd>{activity.thisWeek}</dd></div>
        <div><dt>Day streak</dt><dd>{activity.streak}</dd></div>
        <div><dt>Six months</dt><dd>{activity.total}</dd></div>
      </dl>
      <p className="lm-fineprint">Each stitch is a day with a logged exercise or run. Two stitches mean a fuller day at the loom.</p>
    </section>
  )
}

// ─── On the Loom ─────────────────────────────────────────────────────────────

export function LoomTodayPage() {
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
  const pending = total - done
  const nextPending = day.slots.find(slot => !slot.done) ?? null
  const nextLook = nextPending ? weaveLook(nextPending.exercise) : null
  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false

  const lede = plan.week.isPending
    ? 'Threading the warp for today…'
    : plan.week.isError
      ? 'Today’s warp could not be opened just now.'
      : total === 0
        ? `The loom is bare, ${firstName}. Dress it with a few picks and weave today’s cloth.`
        : pending === 0
          ? `Every pick is woven in, ${firstName}. Today’s cloth is off the loom — ${done} of ${total} woven.`
          : pending === 1
            ? `One float is still hanging loose, ${firstName}. Throw the shuttle to weave it in, or click the pick itself.`
            : `${pending} floats are still hanging loose today, ${firstName}. Throw the shuttle for the next pick, or click any pick to weave it in.`

  const throwShuttle = () => {
    if (nextPending && !plan.saving) plan.toggle(nextPending)
  }

  return (
    <article className="lm-page" aria-labelledby="lm-today-title">
      <header className="lm-hero">
        <div className="lm-hero__copy">
          <p className="lm-kicker">On the loom · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="lm-today-title" className="lm-title">Good day, {firstName}.</h1>
          <p className="lm-lede">{lede}</p>
        </div>
        <div className="lm-tag" aria-hidden="true">
          <span className="lm-tag__hole" />
          <span>Today’s bolt</span>
          <b>{fmt(today, { day: 'numeric', month: 'short' })}</b>
          <span>{total ? `${done} / ${total} woven` : 'Bare warp'}</span>
        </div>
      </header>

      {plan.week.isError ? (
        <LoomAlert error={plan.week.error} onRetry={() => void plan.week.refetch()} label="Today’s warp could not be opened." />
      ) : (
        <section className="lm-loomframe" aria-labelledby="lm-warp-title">
          <div className="lm-loomframe__head">
            <h2 id="lm-warp-title" className="lm-h2">
              Today’s warp
              <span>{total ? `${done} of ${total} picks woven` : 'No picks yet'}</span>
            </h2>
            <div className="lm-loomframe__tools">
              <button
                type="button"
                className="lm-btn lm-btn--indigo"
                onClick={throwShuttle}
                disabled={plan.saving || !nextPending}
                aria-label={nextPending ? `Throw shuttle to weave ${nextPending.exercise.name}` : 'All picks are woven'}
                title={nextPending ? `Weave the next float: ${nextPending.exercise.name}` : 'No floats left to weave'}
              >
                <span className="lm-btn__shuttle" aria-hidden="true" />
                Throw shuttle
              </button>
            </div>
          </div>
          <div
            className="lm-progress"
            role="progressbar"
            aria-label="Cloth progress: share of today’s picks woven in"
            aria-valuemin={0}
            aria-valuemax={total || 1}
            aria-valuenow={done}
          >
            <i style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
          </div>

          <div className="lm-loomframe__stage">
            {plan.week.isPending ? (
              <LoomLoading label="Setting up today’s warp…" />
            ) : (
              <LoomArt
                slots={day.slots}
                complete={day.complete}
                onToggle={slot => plan.toggle(slot)}
                busy={plan.saving}
              />
            )}
          </div>

          <p className="lm-loomframe__legend">
            {nextPending && nextLook ? (
              <>
                <b>Shuttle at:</b> {nextPending.exercise.name} — {nextLook.colorName}, {nextLook.patternLabel}
                {nextPending.exercise.muscleAreas[0] ? `, ${muscleName(nextPending.exercise.muscleAreas[0])} marker` : ''}.
              </>
            ) : total > 0 ? (
              <><b>Shuttle parked:</b> every pick is woven in.</>
            ) : (
              <><b>Warp strung:</b> add a pick to start the cloth.</>
            )}{' '}
            Each row is an exercise; its repeats are threads through the warp. Completed picks are interlaced into the cloth, pending picks hang as exposed floats. Click any pick (or press Enter) to weave or unweave it.
          </p>

          {plan.week.isPending ? null : total === 0 ? (
            <div className="lm-emptyclot">
              <BareLoomArt />
              <div>
                <p className="lm-quiet">The warp is strung and waiting. Dress the loom with a session to weave today’s cloth.</p>
                <button type="button" className="lm-btn" onClick={() => setBuilder(today)}>Dress the loom</button>
              </div>
            </div>
          ) : (
            <ul className="lm-pickrows">
              {day.slots.map(slot => (
                <PickRow key={slot.id} slot={slot} plan={plan} onOpen={setDetail} />
              ))}
            </ul>
          )}

          <div className="lm-actions">
            <button type="button" className="lm-btn lm-btn--soil" onClick={() => setBuilder(today)}>
              {total ? 'Add another pick' : 'Build today’s cloth'}
            </button>
            {total > 0 ? (
              <>
                <button
                  type="button"
                  className="lm-btn lm-btn--ghost"
                  onClick={() => plan.setComplete(today, !day.complete)}
                  disabled={plan.completing}
                >
                  {day.complete ? 'Reopen the cloth' : 'Pin as complete'}
                </button>
                <button
                  type="button"
                  className="lm-btn lm-btn--ghost"
                  onClick={() => void plan.wipe(today)}
                  disabled={plan.clearing}
                >
                  Clear the warp
                </button>
              </>
            ) : null}
          </div>
          <p className="lm-fineprint">
            Throwing the shuttle weaves the next pending pick. Pinning marks today complete; clearing and snipping out a pick can both be undone from the message that follows.
          </p>
        </section>
      )}

      <div className="lm-today-grid">
        <section className="lm-panel" aria-labelledby="lm-run-title">
          <h2 id="lm-run-title" className="lm-h2">
            The Runner
            <Link className="lm-inline-link" to={modePath('loom', 'running')}>See the full runner →</Link>
          </h2>
          {runs.loading ? (
            <p className="lm-quiet">Unrolling the runner…</p>
          ) : run ? (
            <>
              <p className="lm-runline">
                <b>{run.title}</b>
                <span>{runDone ? `Woven · ${logLine(runs, run.date)}` : sessionTargets(run)}</span>
              </p>
              <button
                type="button"
                className="lm-btn lm-btn--soil"
                onClick={() => setLogSession(run)}
                aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}
              >
                {runDone ? 'Edit the run log' : 'Log this run'}
              </button>
            </>
          ) : !runs.active ? (
            <p className="lm-quiet">
              No plan is on the runner yet. Start one in <Link className="lm-inline-link" to={modePath('loom', 'running')}>The Runner</Link>, or sew on a free-run patch there.
            </p>
          ) : runs.upcoming ? (
            <p className="lm-quiet">
              No run today. Next pick: <b>{runs.upcoming.title}</b>, {fmt(runs.upcoming.date, { weekday: 'long', day: 'numeric', month: 'short' })}.
            </p>
          ) : (
            <p className="lm-quiet">Every session of {runs.planName} is woven in. The runner is finished.</p>
          )}
          {runs.error ? (
            <p className="lm-warn" role="alert">
              {runs.error}{' '}
              <button type="button" className="lm-inline-link" onClick={() => void runs.refetch()}>Try again</button>
            </p>
          ) : null}
          {runs.daysToRace !== null ? (
            <p className="lm-fineprint">
              {(runs.daysToRace ?? 0) > 0
                ? `${plural(runs.daysToRace ?? 0, 'day')} until race day.`
                : runs.daysToRace === 0
                  ? 'Race day is today.'
                  : 'Race day has passed.'}
            </p>
          ) : null}
        </section>
        <OffcutPanel activity={activity} />
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="The Runner" onClose={() => setLogSession(null)} />
    </article>
  )
}

function BareLoomArt() {
  return (
    <svg className="lm-bareloom" viewBox="0 0 200 130" aria-hidden="true" focusable="false">
      <rect x="10" y="10" width="180" height="10" rx="3" className="lm-bareloom__wood" />
      <rect x="14" y="20" width="10" height="96" rx="3" className="lm-bareloom__wood" />
      <rect x="176" y="20" width="10" height="96" rx="3" className="lm-bareloom__wood" />
      <rect x="10" y="112" width="180" height="10" rx="3" className="lm-bareloom__wood" />
      {Array.from({ length: 15 }, (_, i) => (
        <line key={i} x1={36 + i * 9.2} y1="23" x2={36 + i * 9.2} y2="110" className="lm-bareloom__warp" />
      ))}
      <path d="M30 78 q18 -10 38 0 M120 88 q16 -8 36 0" className="lm-bareloom__thread" fill="none" />
      <ellipse cx="100" cy="62" rx="12" ry="8" className="lm-bareloom__shuttle" />
      <line x1="88" y1="62" x2="112" y2="62" className="lm-bareloom__shuttleline" />
    </svg>
  )
}

// ─── The Cloth ───────────────────────────────────────────────────────────────

function ClothPanel({ day, index, selected, today, onSelect }: {
  day: DayNode; index: number; selected: boolean; today: string; onSelect: () => void
}) {
  const total = day.slots.length
  const done = day.slots.filter(slot => slot.done).length
  const status = total === 0
    ? 'bare warp'
    : day.complete
      ? 'full cloth, pinned'
      : `${done} of ${total} picks woven`
  return (
    <button
      type="button"
      className={cx(
        'lm-cloth-panel',
        selected && 'is-selected',
        day.complete && 'is-woven',
        day.date === today && 'is-today',
        total === 0 && 'is-bare',
      )}
      aria-pressed={selected}
      aria-label={`${fmt(day.date, { weekday: 'long', day: 'numeric', month: 'short' })}: ${status}${day.date === today ? ', today' : ''}. Select this panel.`}
      onClick={onSelect}
    >
      <span className="lm-cloth-panel__head">
        <b>{DOW_SHORT[index]}</b>
        <span>{pad2(Number(day.date.slice(8, 10)))}</span>
        {day.date === today ? <em>Today</em> : null}
      </span>
      <span className="lm-cloth-panel__art" aria-hidden="true">
        <MiniCloth day={day} />
      </span>
      <ClothPanelStatus day={day} />
    </button>
  )
}

export function LoomWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const selectedDay = plan.days.find(day => day.date === selected) ?? plan.days.find(day => day.date === today) ?? plan.days[0]
  const selectedTotal = selectedDay.slots.length
  const selectedDone = selectedDay.slots.filter(slot => slot.done).length
  const selectedNext = selectedDay.slots.find(slot => !slot.done) ?? null
  const weekSlots = plan.days.reduce((sum, day) => sum + day.slots.length, 0)
  const weekDone = plan.days.reduce((sum, day) => sum + day.slots.filter(slot => slot.done).length, 0)
  const completeDays = plan.days.filter(day => day.complete).length
  const end = addDays(plan.weekStart, 6)

  const moveWeek = (delta: number) => {
    const nextStart = addDays(plan.weekStart, delta)
    setStart(nextStart)
    setSelected(nextStart)
  }

  return (
    <article className="lm-page" aria-labelledby="lm-week-title">
      <header className="lm-hero">
        <div className="lm-hero__copy">
          <p className="lm-kicker">The cloth · {fmt(plan.weekStart, { day: 'numeric', month: 'long' })} – {fmt(end, { day: 'numeric', month: 'long' })}</p>
          <h1 id="lm-week-title" className="lm-title">Seven panels, one cloth.</h1>
          <p className="lm-lede">
            {plan.week.isPending
              ? 'Threading the week’s warp…'
              : `${weekDone} of ${plural(weekSlots, 'pick')} woven across ${completeDays} of 7 pinned panels. Select a panel to work its picks.`}
          </p>
        </div>
        <div className="lm-tag" aria-hidden="true">
          <span className="lm-tag__hole" />
          <span>Week no.</span>
          <b>{plan.weekStart.slice(8, 10)}.{plan.weekStart.slice(5, 7)}</b>
          <span>{completeDays} of 7 pinned</span>
        </div>
      </header>

      <div className="lm-pager" role="group" aria-label="Choose a week to weave">
        <button type="button" className="lm-btn lm-btn--ghost lm-btn--sm" onClick={() => moveWeek(-7)}>← Previous week</button>
        <button
          type="button"
          className="lm-btn lm-btn--ghost lm-btn--sm"
          onClick={() => { setStart(weekStartOf(today)); setSelected(today) }}
          disabled={plan.weekStart === weekStartOf(today)}
        >
          This week
        </button>
        <button type="button" className="lm-btn lm-btn--ghost lm-btn--sm" onClick={() => moveWeek(7)}>Next week →</button>
        <button type="button" className="lm-btn lm-btn--indigo lm-btn--sm" onClick={() => setWeekBuilder(true)}>Build week</button>
      </div>

      {plan.week.isError ? (
        <LoomAlert error={plan.week.error} onRetry={() => void plan.week.refetch()} />
      ) : (
        <>
          <div className="lm-cloth" role="group" aria-label="Seven day panels that make up this week’s cloth">
            {plan.days.map((day, index) => (
              <ClothPanel
                key={day.date}
                day={day}
                index={index}
                today={today}
                selected={day.date === selectedDay.date}
                onSelect={() => setSelected(day.date)}
              />
            ))}
          </div>

          <section className="lm-loomframe lm-loomframe--detail" aria-labelledby="lm-panel-title">
            <div className="lm-loomframe__head">
              <h2 id="lm-panel-title" className="lm-h2">
                {fmt(selectedDay.date, { weekday: 'long', day: 'numeric', month: 'long' })}
                <span>
                  {selectedTotal === 0
                    ? 'Bare warp'
                    : selectedDay.complete
                      ? 'Cloth woven · pinned'
                      : `${selectedDone} of ${selectedTotal} picks woven`}
                </span>
              </h2>
              <div className="lm-loomframe__tools">
                <button
                  type="button"
                  className="lm-btn lm-btn--indigo"
                  onClick={() => { if (selectedNext && !plan.saving) plan.toggle(selectedNext) }}
                  disabled={plan.saving || !selectedNext}
                  aria-label={selectedNext ? `Throw shuttle to weave ${selectedNext.exercise.name}` : 'All picks in this panel are woven'}
                >
                  <span className="lm-btn__shuttle" aria-hidden="true" />
                  Throw shuttle
                </button>
              </div>
            </div>

            {plan.week.isPending ? (
              <LoomLoading label="Opening this panel…" />
            ) : selectedTotal === 0 ? (
              <div className="lm-emptyclot">
                <BareLoomArt />
                <div>
                  <p className="lm-quiet">This panel is bare warp. Let it rest, or dress it and watch the week’s cloth fill out.</p>
                  <button type="button" className="lm-btn" onClick={() => setBuilder(selectedDay.date)}>Dress this panel</button>
                </div>
              </div>
            ) : (
              <ul className="lm-pickrows">
                {selectedDay.slots.map(slot => (
                  <PickRow key={slot.id} slot={slot} plan={plan} onOpen={setDetail} />
                ))}
              </ul>
            )}

            <div className="lm-actions">
              <button type="button" className="lm-btn lm-btn--soil" onClick={() => setBuilder(selectedDay.date)}>
                {selectedTotal ? 'Add another pick' : 'Build this day'}
              </button>
              {selectedTotal > 0 ? (
                <>
                  <button
                    type="button"
                    className="lm-btn lm-btn--ghost"
                    onClick={() => plan.setComplete(selectedDay.date, !selectedDay.complete)}
                    disabled={plan.completing}
                  >
                    {selectedDay.complete ? 'Reopen this panel' : 'Pin panel complete'}
                  </button>
                  <button
                    type="button"
                    className="lm-btn lm-btn--ghost"
                    onClick={() => void plan.wipe(selectedDay.date)}
                    disabled={plan.clearing}
                    aria-label={`Clear ${fmt(selectedDay.date, { weekday: 'long' })}`}
                  >
                    Clear this panel
                  </button>
                </>
              ) : null}
            </div>
          </section>
        </>
      )}

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Thread Cabinet ──────────────────────────────────────────────────────────

export function LoomLibraryPage() {
  const library = useLibraryBrowser(12)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  return (
    <article className="lm-page" aria-labelledby="lm-library-title">
      <header className="lm-hero">
        <div className="lm-hero__copy">
          <p className="lm-kicker">
            Thread cabinet · {library.list.isPending ? 'pulling open the drawers' : plural(library.total, 'spool')}
          </p>
          <h1 id="lm-library-title" className="lm-title">Every move is a spool of thread.</h1>
          <p className="lm-lede">
            Exercise type chooses the dye and weave; the primary muscle leaves a marker thread through the cloth. Browse the cabinet, star the spools you reach for most, and open a card for the full weave.
          </p>
        </div>
      </header>

      <div className="lm-toolbar">
        <label className="lm-search">
          <span>Search the cabinet</span>
          <input
            type="search"
            value={library.query}
            onChange={event => library.setQuery(event.target.value)}
            placeholder="row, press, hamstrings…"
          />
        </label>
        <label className="lm-select">
          <span>Primary muscle</span>
          <select
            value={library.muscle}
            onChange={event => library.setMuscle(event.target.value as CanonicalMuscle | '')}
          >
            <option value="">All muscles</option>
            {CANONICAL_MUSCLES.map(muscle => (
              <option key={muscle} value={muscle}>{muscleName(muscle)}</option>
            ))}
          </select>
        </label>
        <div className="lm-filters" role="group" aria-label="Filter spools by exercise type">
          <button
            type="button"
            aria-pressed={library.type === ''}
            className={cx('lm-filter', library.type === '' && 'is-on')}
            onClick={() => library.setType('')}
          >
            All
          </button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={library.type === value}
              className={cx('lm-filter', library.type === value && 'is-on')}
              onClick={() => library.setType(value as ExerciseType)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={library.favouritesOnly}
            className={cx('lm-filter', library.favouritesOnly && 'is-on')}
            onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}
          >
            ★ Favourites
          </button>
        </div>
      </div>

      <p className="lm-resultline" aria-live="polite">
        {library.list.isPending
          ? 'Pulling open the thread cabinet…'
          : library.total === 0
            ? 'No spools match those filters.'
            : `Spools ${library.rangeStart}–${library.rangeEnd} of ${library.total}`}
        {library.filtered ? (
          <>
            {' · '}
            <button type="button" className="lm-inline-link" onClick={library.clear}>Clear filters</button>
          </>
        ) : null}
      </p>

      {library.list.isError ? (
        <LoomAlert error={library.list.error} onRetry={() => void library.list.refetch()} label="We could not open the thread cabinet." />
      ) : library.list.isPending ? (
        <LoomLoading label="Pulling open the thread cabinet…" />
      ) : library.items.length === 0 ? (
        <div className="lm-empty-state">
          <BareLoomArt />
          <p className="lm-quiet">Nothing in the cabinet matches. Try another word or clear the filters.</p>
          <button type="button" className="lm-btn" onClick={library.clear}>Clear filters</button>
        </div>
      ) : (
        <ul className="lm-spools">
          {library.items.map(exercise => {
            const look = weaveLook(exercise)
            const primary = exercise.muscleAreas[0] ? muscleName(exercise.muscleAreas[0]) : 'Untagged'
            return (
              <li key={exercise.id} className="lm-spool">
                <div className="lm-spool__band">
                  <span>Thread № {String(exercise.id).padStart(3, '0')}</span>
                  <button
                    type="button"
                    className={cx('lm-star', exercise.isFavourite && 'is-on')}
                    onClick={() => library.favourite(exercise)}
                    aria-pressed={exercise.isFavourite}
                    aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourite threads`}
                  >
                    {exercise.isFavourite ? '★' : '☆'}
                  </button>
                </div>
                <button
                  type="button"
                  className="lm-spool__main"
                  onClick={() => setDetail(exercise)}
                  aria-label={`Open thread card for ${exercise.name}`}
                >
                  <span className="lm-spool__swatch" aria-hidden="true">
                    <WeaveSwatch exercise={exercise} sets={exercise.defaultSets} />
                  </span>
                  <span className="lm-spool__name">{exercise.name}</span>
                  <span className="lm-spool__look">{swatchLabel(exercise)}</span>
                  <span className="lm-spool__data">
                    <span><i>Dose</i>{exercise.defaultSets} × {exercise.defaultReps}</span>
                    <span><i>Type</i>{exercise.typeLabel}</span>
                    <span><i>Marker</i>{primary}</span>
                  </span>
                  <span className="lm-spool__open">Read the thread card →</span>
                </button>
                <span className="lm-spool__dye" style={{ background: look.color }} aria-hidden="true" />
              </li>
            )
          })}
        </ul>
      )}

      {library.totalPages > 1 ? (
        <div className="lm-pager" role="group" aria-label="Thread cabinet pages">
          <button
            type="button"
            className="lm-btn lm-btn--ghost lm-btn--sm"
            onClick={() => library.setPage(library.page - 1)}
            disabled={library.page <= 1}
          >
            ← Previous spools
          </button>
          <span className="lm-pageno">Page {library.page} of {library.totalPages}</span>
          <button
            type="button"
            className="lm-btn lm-btn--ghost lm-btn--sm"
            onClick={() => library.setPage(library.page + 1)}
            disabled={library.page >= library.totalPages}
          >
            Next spools →
          </button>
        </div>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── The Runner ──────────────────────────────────────────────────────────────

function MendingPatches({ runs }: { runs: RunPlan }) {
  const [logOpen, setLogOpen] = useState(false)
  const [editing, setEditing] = useState<FreeRun | null>(null)
  const [showAll, setShowAll] = useState(false)
  const freeRuns = runs.freeRuns
  const shown = showAll ? freeRuns : freeRuns.slice(0, 6)

  return (
    <section className="lm-panel" aria-labelledby="lm-mend-title">
      <div className="lm-panel__head">
        <h2 id="lm-mend-title" className="lm-h2">Mending patches <span>{plural(freeRuns.length, 'free run')} sewn on</span></h2>
        <button type="button" className="lm-btn lm-btn--soil lm-btn--sm" onClick={() => setLogOpen(true)}>Sew a patch</button>
      </div>
      {freeRuns.length === 0 ? (
        <p className="lm-quiet">No patches yet. Any run, on a plan or not, can be sewn on here — it counts toward your activity, offcuts and streak.</p>
      ) : (
        <>
          <ul className="lm-mends">
            {shown.map((run, index) => {
              const km = (run.distanceM ?? 0) / 1000
              const pace = formatPace(paceSecondsPerKm({ distanceM: run.distanceM, durationS: run.durationS }))
              return (
                <li key={run.ref} className="lm-mend">
                  <span className={cx('lm-mend__patch', `lm-patch--${index % 4}`)} aria-hidden="true">
                    <i />
                  </span>
                  <span className="lm-mend__body">
                    <b>{run.distanceM !== null ? `${Math.round(km * 10) / 10} km` : 'Time only'}</b>
                    <small>
                      {[
                        fmt(run.date, { weekday: 'short', day: 'numeric', month: 'short' }),
                        run.durationS !== null ? `${Math.round(run.durationS / 60)} min` : null,
                        pace || null,
                      ].filter(Boolean).join(' · ')}
                    </small>
                    {run.notes ? <em>{run.notes}</em> : null}
                  </span>
                  <span className="lm-mend__actions">
                    <button
                      type="button"
                      className="lm-chip"
                      onClick={() => setEditing(run)}
                      aria-label={`Edit free run patch from ${run.date}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="lm-chip lm-chip--danger"
                      onClick={() => void runs.deleteFreeRun(run)}
                      aria-label={`Delete free run patch from ${run.date}`}
                    >
                      Delete
                    </button>
                  </span>
                </li>
              )
            })}
          </ul>
          {freeRuns.length > 6 ? (
            <button
              type="button"
              className="lm-btn lm-btn--ghost lm-btn--sm"
              onClick={() => setShowAll(value => !value)}
              aria-expanded={showAll}
            >
              {showAll ? 'Show recent patches only' : `Show all ${freeRuns.length} patches`}
            </button>
          ) : null}
        </>
      )}
      <FreeRunDialog
        runs={runs}
        open={logOpen || editing !== null}
        run={editing}
        onClose={() => { setLogOpen(false); setEditing(null) }}
      />
    </section>
  )
}

function PlanCatalogue({ runs }: { runs: RunPlan }) {
  const [starting, setStarting] = useState<string | null>(null)
  return (
    <section className="lm-panel" id="lm-plans" aria-labelledby="lm-plans-title">
      <h2 id="lm-plans-title" className="lm-h2">Plan lengths on the runner <span>{plural(runs.catalogue.length, 'pattern')}</span></h2>
      <ul className="lm-plans">
        {runs.catalogue.map(plan => {
          const isActive = runs.template?.id === plan.id
          return (
            <li key={plan.id} className={cx('lm-plan', isActive && 'is-active')}>
              <div className="lm-plan__body">
                <b>{plan.name}{isActive ? <em> · On the loom now</em> : null}</b>
                <small>{plan.goal} · {plan.weeks} weeks · {plan.level}</small>
                <p>{plan.description}</p>
              </div>
              <button
                type="button"
                className={cx('lm-btn lm-btn--sm', isActive ? 'lm-btn--ghost' : 'lm-btn--soil')}
                onClick={() => setStarting(plan.id)}
                aria-label={isActive ? `Restart ${plan.name}` : `Start ${plan.name}`}
              >
                {isActive ? 'Restart' : 'Start'}
              </button>
            </li>
          )
        })}
      </ul>
      <StartPlanDialog runs={runs} planId={starting} onClose={() => setStarting(null)} />
    </section>
  )
}

function PlanRunner({ runs }: { runs: RunPlan }) {
  const [weekNum, setWeekNum] = useState(runs.currentWeek)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [confirmStop, setConfirmStop] = useState(false)
  const [stopping, setStopping] = useState(false)

  const totalWeeks = Math.max(1, runs.totalWeeks)
  const safeWeek = Math.min(Math.max(1, weekNum), totalWeeks)
  const week = runs.weekInfo(safeWeek)
  const sessions = runs.sessionsForWeek(safeWeek)

  let loggedKm = 0
  let paceSum = 0
  let paceCount = 0
  for (const session of runs.sessions) {
    const log = runs.logFor(session.date)
    if (!log) continue
    loggedKm += (log.distanceM ?? 0) / 1000
    const pace = paceSecondsPerKm(log)
    if (pace !== null) { paceSum += pace; paceCount += 1 }
  }
  const avgPace = formatPace(paceCount > 0 ? Math.round(paceSum / paceCount) : null)

  const stop = async () => {
    setStopping(true)
    await runs.stop()
    setStopping(false)
    setConfirmStop(false)
  }

  return (
    <article className="lm-page" aria-labelledby="lm-runner-title">
      <header className="lm-hero">
        <div className="lm-hero__copy">
          <p className="lm-kicker">The runner · week {runs.currentWeek} of {totalWeeks} · {runs.template?.goal ?? 'running plan'}</p>
          <h1 id="lm-runner-title" className="lm-title">{runs.planName}</h1>
          <p className="lm-lede">
            {runs.done} of {runs.total} sessions woven ({runs.pct}%).{' '}
            {loggedKm > 0 ? `${Math.round(loggedKm * 10) / 10} km of thread recorded` : 'No run logs yet — the runner is still bare'}{' '}
            {runs.daysToRace !== null && (runs.daysToRace ?? 0) > 0 ? `· ${plural(runs.daysToRace ?? 0, 'day')} until race day.` : '.'}
          </p>
          <div className="lm-actions lm-actions--tight">
            <button type="button" className="lm-btn lm-btn--ghost lm-btn--sm" onClick={() => setConfirmStop(true)}>Stop plan</button>
          </div>
        </div>
        <div className="lm-tag" aria-hidden="true">
          <span className="lm-tag__hole" />
          <span>Race day</span>
          <b>{runs.raceDate ? fmt(runs.raceDate, { day: 'numeric', month: 'short' }) : `${runs.pct}%`}</b>
          <span>
            {runs.raceDate
              ? (runs.daysToRace !== null && runs.daysToRace > 0 ? `${runs.daysToRace} days out` : 'Race week')
              : `${runs.done} / ${runs.total} woven`}
          </span>
        </div>
      </header>

      {runs.error ? (
        <LoomAlert error={runs.error} onRetry={() => void runs.refetch()} label="We could not open the runner." />
      ) : null}

      <section className="lm-panel lm-panel--runner" aria-labelledby="lm-runner-map-title">
        <div className="lm-panel__head">
          <h2 id="lm-runner-map-title" className="lm-h2">The runner <span>week {runs.currentWeek} is marked</span></h2>
          <div className="lm-pager lm-pager--inline" role="group" aria-label="Choose a plan week">
            <button
              type="button"
              className="lm-btn lm-btn--ghost lm-btn--sm"
              onClick={() => setWeekNum(Math.max(1, safeWeek - 1))}
              disabled={safeWeek <= 1}
              aria-label="Previous plan week"
            >
              ←
            </button>
            <span className="lm-pageno">Week {safeWeek} of {totalWeeks}</span>
            <button
              type="button"
              className="lm-btn lm-btn--ghost lm-btn--sm"
              onClick={() => setWeekNum(Math.min(totalWeeks, safeWeek + 1))}
              disabled={safeWeek >= totalWeeks}
              aria-label="Next plan week"
            >
              →
            </button>
            <button
              type="button"
              className="lm-btn lm-btn--ghost lm-btn--sm"
              onClick={() => setWeekNum(runs.currentWeek)}
              disabled={safeWeek === runs.currentWeek}
            >
              This week
            </button>
          </div>
        </div>
        <RunnerArt runs={runs} selectedWeek={safeWeek} onLog={setLogSession} />
      </section>

      <section className="lm-panel" aria-labelledby="lm-week-sessions-title">
        <h2 id="lm-week-sessions-title" className="lm-h2">
          Week {safeWeek} {week ? `· ${week.phase}` : ''}
          <span>{week ? `${week.weeklyKm} km planned · ${week.focus}` : ''}</span>
        </h2>
        <ul className="lm-sessions">
          {sessions.map(session => {
            const done = runs.isDone(session.date)
            return (
              <li key={session.date} className={cx('lm-session', done && 'is-done', session.isRest && 'is-rest')}>
                <span className="lm-session__day">
                  {DOW_SHORT[session.dayOfWeek - 1]} {pad2(Number(session.date.slice(8, 10)))}
                </span>
                <div className="lm-session__body">
                  <b>{session.title}</b>
                  <small>
                    {done
                      ? `Woven · ${logLine(runs, session.date)}`
                      : session.isRest
                        ? 'Rest — leave the shuttle parked'
                        : sessionTargets(session)}
                  </small>
                </div>
                {session.isRest ? <span className="lm-session__rest">Rest</span> : (
                  <div className="lm-session__actions">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={done}
                      aria-label={`Mark ${session.title} on ${session.date} ${done ? 'not done' : 'done'}`}
                      className="lm-tick"
                      onClick={() => runs.toggle(session)}
                    >
                      {done ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      className="lm-btn lm-btn--soil lm-btn--sm"
                      onClick={() => setLogSession(session)}
                      aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}
                    >
                      {done ? 'Edit log' : 'Log run'}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <div className="lm-today-grid">
        <MendingPatches runs={runs} />
        <section className="lm-panel" aria-labelledby="lm-phases-title">
          <h2 id="lm-phases-title" className="lm-h2">Dyed bands along the runner</h2>
          <ul className="lm-phases">
            {runs.phases.map((phase, index) => (
              <li key={phase.num} className={cx('lm-phase', phase.complete && 'is-complete', `lm-dye--${index % 5}`)}>
                <span>
                  <b>{phase.num}. {phase.name}</b>
                  <small>Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done} of {phase.total} woven</small>
                </span>
                <span className="lm-phase__pct">{phase.total ? Math.round((phase.done / phase.total) * 100) : 0}%</span>
              </li>
            ))}
          </ul>
          <p className="lm-fineprint">
            Distance gauge: {loggedKm > 0 ? `${Math.round(loggedKm * 10) / 10} km logged` : 'no distance logged yet'}
            {avgPace ? ` · average pace ${avgPace}` : ''}.
          </p>
        </section>
      </div>

      <PlanCatalogue runs={runs} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="The Runner" onClose={() => setLogSession(null)} />
      <ModeModal
        open={confirmStop}
        onOpenChange={(next) => { if (!next && !stopping) setConfirmStop(false) }}
        eyebrow="The Runner"
        title="Stop this plan?"
        description="Your logged sessions and running history are kept. You can start the plan again later from week 1."
        size="sm"
        footer={
          <>
            <button type="button" className="md-btn md-btn--ghost" onClick={() => setConfirmStop(false)} disabled={stopping}>
              Keep the plan
            </button>
            <button type="button" className="md-btn" onClick={() => void stop()} disabled={stopping}>
              {stopping ? 'Stopping…' : 'Stop plan'}
            </button>
          </>
        }
      />
    </article>
  )
}

function BareRunner({ runs }: { runs: RunPlan }) {
  return (
    <article className="lm-page" aria-labelledby="lm-runner-title">
      <header className="lm-hero">
        <div className="lm-hero__copy">
          <p className="lm-kicker">The runner · no plan on the loom yet</p>
          <h1 id="lm-runner-title" className="lm-title">The runner is still on the loom.</h1>
          <p className="lm-lede">
            Start a running plan and its phases become dyed bands, its weeks blocks and its sessions picks woven through the cloth. Or sew a free run on as a mending patch below — every patch counts toward your activity and streak.
          </p>
        </div>
        <div className="lm-tag" aria-hidden="true">
          <span className="lm-tag__hole" />
          <span>Patches</span>
          <b>{runs.freeRuns.length}</b>
          <span>{runs.freeRuns.length === 1 ? 'free run' : 'free runs'}</span>
        </div>
      </header>

      <section className="lm-bare" aria-labelledby="lm-bare-title">
        <svg className="lm-bare__art" viewBox="0 0 640 156" role="img" aria-label="A bare loom frame with an empty runner of warp threads waiting for a plan">
          <rect x="16" y="14" width="608" height="14" rx="4" className="lm-bare__wood" />
          <rect x="20" y="28" width="12" height="112" rx="4" className="lm-bare__wood" />
          <rect x="608" y="28" width="12" height="112" rx="4" className="lm-bare__wood" />
          <rect x="16" y="126" width="608" height="14" rx="4" className="lm-bare__wood" />
          {Array.from({ length: 35 }, (_, i) => (
            <line key={i} x1={48 + i * 16} y1="32" x2={48 + i * 16} y2="126" className="lm-bare__warp" />
          ))}
          <path d="M40 84 q90 -26 180 0 t180 0 t180 0" className="lm-bare__thread" fill="none" />
          <ellipse cx="300" cy="84" rx="24" ry="11" className="lm-bare__shuttle" />
          <line x1="276" y1="84" x2="324" y2="84" className="lm-bare__shuttleline" />
        </svg>
        <div className="lm-bare__copy">
          <h2 id="lm-bare-title" className="lm-h2">Bare warp</h2>
          <p className="lm-quiet">Pick a plan length below. Once a plan starts, every logged session weaves its pick a little further into the runner.</p>
          <a className="lm-btn lm-btn--indigo" href="#lm-plans">Browse the plans</a>
        </div>
      </section>

      {runs.error ? (
        <LoomAlert error={runs.error} onRetry={() => void runs.refetch()} label="We could not open your running history." />
      ) : null}

      <MendingPatches runs={runs} />
      <PlanCatalogue runs={runs} />
    </article>
  )
}

export function LoomRunningPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  if (runs.loading) {
    return (
      <article className="lm-page" aria-labelledby="lm-runner-title">
        <header className="lm-hero">
          <div className="lm-hero__copy">
            <p className="lm-kicker">The runner</p>
            <h1 id="lm-runner-title" className="lm-title">Unrolling the runner…</h1>
            <p className="lm-lede">Reading your running plan and free-run patches.</p>
          </div>
        </header>
        <LoomLoading label="Unrolling the runner…" />
      </article>
    )
  }
  return runs.active && runs.plan ? <PlanRunner runs={runs} /> : <BareRunner runs={runs} />
}
