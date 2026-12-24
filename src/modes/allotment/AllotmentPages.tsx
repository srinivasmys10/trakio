import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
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
import { muscleName } from '../muscles'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { modePath } from '../registry'
import { DOW_SHORT, addDays, cx, fmt, pad2, plural, weekStartOf } from '../format'
import { FallowBed, PlantArt, Pollinator, Watercourse, freeRunMeta, plantInfo } from './AllotmentVisuals'

// ─── Shared small pieces ─────────────────────────────────────────────────────

function WeekAlert({ plan }: { plan: WeekPlan }) {
  return (
    <div className="al-alert" role="alert">
      <p>{plan.week.error ?? 'We could not open this week’s beds.'}</p>
      <button type="button" className="al-btn al-btn--ghost" onClick={() => void plan.week.refetch()}>Try again</button>
    </div>
  )
}

function LoadingBed({ label = 'Walking out to the beds…' }: { label?: string }) {
  return (
    <div className="al-loading" role="status">
      <span className="al-loading__sprout" aria-hidden="true" />
      <p>{label}</p>
    </div>
  )
}

function SpecimenCard({ slot, index, plan, onOpen }: {
  slot: ModeSlot; index: number; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void
}) {
  const busy = plan.isBusy(slot.id)
  const info = plantInfo(slot.exercise)
  return (
    <li className={cx('al-specimen', slot.done && 'is-done')}>
      <span className="al-specimen__no" aria-hidden="true">{pad2(index + 1)}</span>
      <button
        type="button"
        role="checkbox"
        aria-checked={slot.done}
        aria-label={`Water ${slot.exercise.name} (${slot.done ? 'in bloom; mark not done' : 'a closed bud; mark done'})`}
        className="al-specimen__art"
        onClick={() => plan.toggle(slot)}
        disabled={busy}
      >
        <PlantArt exercise={slot.exercise} sets={slot.sets} done={slot.done} />
      </button>
      <div className="al-specimen__body">
        <p className="al-specimen__species">
          {info.name} <span aria-hidden="true">·</span> {slot.done ? 'In bloom' : 'Closed bud'}
        </p>
        <button type="button" className="al-specimen__name" onClick={() => onOpen(slot.exercise)}>
          {slot.exercise.name}
        </button>
        <p className="al-specimen__data">
          {slot.sets} sets × {slot.reps} · {slot.exercise.typeLabel}
          {slot.exercise.muscleAreas[0] ? ` · ${muscleName(slot.exercise.muscleAreas[0])}` : ''}
        </p>
        <div className="al-specimen__row">
          <button
            type="button"
            className={cx('al-chip', slot.done && 'is-on')}
            onClick={() => plan.toggle(slot)}
            disabled={busy}
            aria-label={slot.done ? `Mark ${slot.exercise.name} as not watered` : `Water ${slot.exercise.name} to mark it done`}
          >
            {slot.done ? 'Bloomed ✓' : 'Water'}
          </button>
          <button type="button" className="al-iconbtn" onClick={() => onOpen(slot.exercise)} aria-label={`How to do ${slot.exercise.name}`}>
            How to
          </button>
          <button
            type="button"
            className="al-iconbtn al-iconbtn--lift"
            onClick={() => void plan.remove(slot)}
            disabled={busy}
            aria-label={`Remove ${slot.exercise.name} from this bed (you can undo)`}
            title="Lift out (you can undo)"
          >
            ×
          </button>
        </div>
      </div>
    </li>
  )
}

function SpecimenRow({ slot, plan, onOpen }: {
  slot: ModeSlot; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void
}) {
  const busy = plan.isBusy(slot.id)
  const info = plantInfo(slot.exercise)
  return (
    <li className={cx('al-row', slot.done && 'is-done')}>
      <button
        type="button"
        role="checkbox"
        aria-checked={slot.done}
        aria-label={`Water ${slot.exercise.name} (${slot.done ? 'in bloom; mark not done' : 'a closed bud; mark done'})`}
        className="al-row__art"
        onClick={() => plan.toggle(slot)}
        disabled={busy}
      >
        <PlantArt exercise={slot.exercise} sets={slot.sets} done={slot.done} />
      </button>
      <div className="al-row__body">
        <button type="button" className="al-row__name" onClick={() => onOpen(slot.exercise)}>{slot.exercise.name}</button>
        <small>{info.name} · {slot.sets} × {slot.reps} · {slot.done ? 'In bloom' : 'Closed bud'}{slot.exercise.muscleAreas[0] ? ` · ${muscleName(slot.exercise.muscleAreas[0])}` : ''}</small>
      </div>
      <div className="al-row__actions">
        <button
          type="button"
          className={cx('al-chip', slot.done && 'is-on')}
          onClick={() => plan.toggle(slot)}
          disabled={busy}
          aria-label={slot.done ? `Mark ${slot.exercise.name} as not watered` : `Water ${slot.exercise.name} to mark it done`}
        >
          {slot.done ? 'Bloomed ✓' : 'Water'}
        </button>
        <button
          type="button"
          className="al-iconbtn al-iconbtn--lift"
          onClick={() => void plan.remove(slot)}
          disabled={busy}
          aria-label={`Remove ${slot.exercise.name} from this bed (you can undo)`}
          title="Lift out (you can undo)"
        >
          ×
        </button>
      </div>
    </li>
  )
}

function SeedTray({ activity }: { activity: ReturnType<typeof useModeActivity> }) {
  return (
    <section className="al-panel" aria-labelledby="al-tray-title">
      <h2 id="al-tray-title" className="al-h2">Seed tray <span>last six months</span></h2>
      <div
        className="al-tray"
        role="img"
        aria-label={`Seed tray: ${plural(activity.total, 'active day')} in the last six months, ${activity.streak} day streak`}
      >
        {activity.days.map(day => (
          <i key={day.date} className={cx(day.count > 0 && 'is-on', day.count > 1 && 'is-strong')} />
        ))}
      </div>
      <dl className="al-stats">
        <div><dt>This week</dt><dd>{activity.thisWeek}</dd></div>
        <div><dt>Day streak</dt><dd>{activity.streak}</dd></div>
        <div><dt>Six months</dt><dd>{activity.total}</dd></div>
      </dl>
      <p className="al-fineprint">Each seedling is a day with a logged exercise or run. Two seedlings mean a fuller day.</p>
    </section>
  )
}

// ─── Today’s Bed ─────────────────────────────────────────────────────────────

export function AllotmentTodayPage() {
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
  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false

  const lede = plan.week.isPending
    ? 'Checking the soil under today’s bed…'
    : plan.week.isError
      ? 'Today’s bed could not be opened just now.'
      : total === 0
        ? `Nothing is planted for today, ${firstName}. The bed is resting — or sow a session and watch it grow.`
        : pending === 0
          ? `Every plant is in bloom, ${firstName}. Today’s bed is complete — ${done} of ${total} watered.`
          : pending === 1
            ? `One plant is still waiting for water today, ${firstName}. Tap the bud to water it, or water the whole bed.`
            : `${pending} plants are still waiting for water today, ${firstName}. Tap a bud to water it, or water the whole bed.`

  return (
    <article className="al-page" aria-labelledby="al-today-title">
      <header className="al-hero">
        <div className="al-hero__copy">
          <p className="al-kicker">Today’s bed · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="al-today-title" className="al-title">Good day, {firstName}.</h1>
          <p className="al-lede">{lede}</p>
        </div>
        <div className="al-stamp" aria-hidden="true">
          <span>Sown today</span>
          <b>{fmt(today, { day: 'numeric', month: 'short' })}</b>
          <span>{total ? `${done} / ${total} in bloom` : 'Resting bed'}</span>
        </div>
      </header>

      {plan.week.isError ? <WeekAlert plan={plan} /> : (
        <section className="al-bed" aria-labelledby="al-bed-title">
          <div className="al-bed__head">
            <div>
              <h2 id="al-bed-title" className="al-h2">The raised bed <span>{total ? `${done} of ${total} in bloom` : 'Fallow'}</span></h2>
            </div>
            <div className="al-bed__tools">
              <button
                type="button"
                className="al-btn al-btn--water"
                onClick={() => plan.setComplete(today, true)}
                disabled={plan.saving || total === 0 || day.complete}
              >
                Water the whole bed
              </button>
            </div>
          </div>
          <div
            className="al-moisture"
            role="progressbar"
            aria-label="Soil moisture: share of today’s plants in bloom"
            aria-valuemin={0}
            aria-valuemax={total || 1}
            aria-valuenow={done}
          >
            <i style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
          </div>

          {plan.week.isPending ? <LoadingBed label="Checking the soil…" /> : total === 0 ? (
            <div className="al-emptybed">
              <FallowBed />
              <div>
                <p className="al-quiet">The soil is turned and waiting. Sow a session to plant today’s bed.</p>
                <button type="button" className="al-btn" onClick={() => setBuilder(today)}>Plant today’s bed</button>
              </div>
            </div>
          ) : (
            <ul className="al-bed__plants">
              {day.slots.map((slot, index) => (
                <SpecimenCard key={slot.id} slot={slot} index={index} plan={plan} onOpen={setDetail} />
              ))}
            </ul>
          )}

          <div className="al-actions">
            <button type="button" className="al-btn al-btn--soil" onClick={() => setBuilder(today)}>
              {total ? 'Sow more in this bed' : 'Build today’s bed'}
            </button>
            {total > 0 ? (
              <>
                <button
                  type="button"
                  className="al-btn al-btn--ghost"
                  onClick={() => plan.setComplete(today, !day.complete)}
                  disabled={plan.completing}
                >
                  {day.complete ? 'Reopen the bed' : 'Mark the bed complete'}
                </button>
                <button
                  type="button"
                  className="al-btn al-btn--ghost"
                  onClick={() => void plan.wipe(today)}
                  disabled={plan.clearing}
                >
                  Clear the bed
                </button>
              </>
            ) : null}
          </div>
          <p className="al-fineprint">Watering the whole bed marks today complete and brings every plant into bloom. Clearing and lifting out can be undone from the message that follows.</p>
        </section>
      )}

      <div className="al-today-grid">
        <section className="al-panel" aria-labelledby="al-run-title">
          <h2 id="al-run-title" className="al-h2">
            Watercourse
            <Link className="al-inline-link" to={modePath('allotment', 'running')}>Follow the full course →</Link>
          </h2>
          {runs.loading ? (
            <p className="al-quiet">Reading the course…</p>
          ) : run ? (
            <>
              <p className="al-runline">
                <b>{run.title}</b>
                <span>{runDone ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}</span>
              </p>
              <button
                type="button"
                className="al-btn al-btn--soil"
                onClick={() => setLogSession(run)}
                aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}
              >
                {runDone ? 'Edit the run log' : 'Log this run'}
              </button>
            </>
          ) : !runs.active ? (
            <p className="al-quiet">
              No running plan is drawing water yet. Start one in the <Link className="al-inline-link" to={modePath('allotment', 'running')}>Watercourse</Link>, or log any run there.
            </p>
          ) : runs.upcoming ? (
            <p className="al-quiet">
              No run today. Next: <b>{runs.upcoming.title}</b>, {fmt(runs.upcoming.date, { weekday: 'long', day: 'numeric', month: 'short' })}.
            </p>
          ) : (
            <p className="al-quiet">Every session of {runs.planName} is logged. The stream runs clear.</p>
          )}
          {runs.error ? (
            <p className="al-warn" role="alert">
              {runs.error}{' '}
              <button type="button" className="al-inline-link" onClick={() => void runs.refetch()}>Try again</button>
            </p>
          ) : null}
          {runs.daysToRace !== null ? (
            <p className="al-fineprint">
              {(runs.daysToRace ?? 0) > 0 ? `${plural(runs.daysToRace ?? 0, 'day')} until race day.` : runs.daysToRace === 0 ? 'Race day is today.' : 'Race day has passed.'}
            </p>
          ) : null}
        </section>
        <SeedTray activity={activity} />
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Watercourse" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── The Plots ───────────────────────────────────────────────────────────────

function PlotCard({ day, index, selected, today, onSelect }: {
  day: DayNode; index: number; selected: boolean; today: string; onSelect: () => void
}) {
  const total = day.slots.length
  const done = day.slots.filter(slot => slot.done).length
  const status = total === 0 ? 'Fallow soil' : day.complete ? 'Full flower · pollinated' : `${done} of ${total} in bloom`
  return (
    <button
      type="button"
      className={cx('al-plot', selected && 'is-selected', day.complete && 'is-complete', day.date === today && 'is-today', total === 0 && 'is-fallow')}
      aria-pressed={selected}
      aria-label={`${fmt(day.date, { weekday: 'long', day: 'numeric', month: 'short' })}: ${status}${day.date === today ? ', today' : ''}. Select this bed.`}
      onClick={onSelect}
    >
      <span className="al-plot__head">
        <b>{DOW_SHORT[index]}</b>
        <span>{pad2(Number(day.date.slice(8, 10)))}</span>
        {day.date === today ? <em>Today</em> : null}
      </span>
      <span className="al-plot__visual" aria-hidden="true">
        {total === 0 ? <FallowBed /> : (
          <span className="al-plot__plants">
            {day.slots.slice(0, 4).map(slot => (
              <span key={slot.id} className="al-plot__plant">
                <PlantArt exercise={slot.exercise} sets={slot.sets} done={slot.done} />
              </span>
            ))}
            {total > 4 ? <span className="al-plot__more">+{total - 4}</span> : null}
          </span>
        )}
        {day.complete ? <Pollinator /> : null}
      </span>
      <span className="al-plot__status">{status}</span>
    </button>
  )
}

export function AllotmentWeekPage() {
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
    <article className="al-page" aria-labelledby="al-week-title">
      <header className="al-hero">
        <div className="al-hero__copy">
          <p className="al-kicker">The plots · {fmt(plan.weekStart, { day: 'numeric', month: 'long' })} – {fmt(end, { day: 'numeric', month: 'long' })}</p>
          <h1 id="al-week-title" className="al-title">Seven beds, one week.</h1>
          <p className="al-lede">
            {plan.week.isPending ? 'Unlocking the gate…' : `${weekDone} of ${plural(weekSlots, 'plant')} in bloom · ${completeDays} of 7 beds complete. Select a bed to tend it.`}
          </p>
        </div>
        <div className="al-stamp" aria-hidden="true">
          <span>Week no.</span>
          <b>{plan.weekStart.slice(8, 10)}.{plan.weekStart.slice(5, 7)}</b>
          <span>{weekSlots ? `${weekSlots} planted` : 'All fallow'}</span>
        </div>
      </header>

      <div className="al-pager" role="group" aria-label="Choose a week to tend">
        <button type="button" className="al-btn al-btn--ghost al-btn--sm" onClick={() => moveWeek(-7)}>← Previous week</button>
        <button
          type="button"
          className="al-btn al-btn--ghost al-btn--sm"
          onClick={() => { setStart(weekStartOf(today)); setSelected(today) }}
          disabled={plan.weekStart === weekStartOf(today)}
        >
          This week
        </button>
        <button type="button" className="al-btn al-btn--ghost al-btn--sm" onClick={() => moveWeek(7)}>Next week →</button>
        <button type="button" className="al-btn al-btn--soil al-btn--sm" onClick={() => setWeekBuilder(true)}>Build week</button>
      </div>

      {plan.week.isError ? <WeekAlert plan={plan} /> : (
        <>
          <div className="al-plots" role="group" aria-label="Seven garden beds, one for each day">
            {plan.days.map((day, index) => (
              <PlotCard
                key={day.date}
                day={day}
                index={index}
                today={today}
                selected={day.date === selectedDay.date}
                onSelect={() => setSelected(day.date)}
              />
            ))}
          </div>

          <section className="al-bed al-bed--detail" aria-labelledby="al-plot-title">
            <div className="al-bed__head">
              <h2 id="al-plot-title" className="al-h2">
                {fmt(selectedDay.date, { weekday: 'long', day: 'numeric', month: 'long' })}
                <span>{selectedTotal === 0 ? 'Fallow bed' : selectedDay.complete ? 'Full flower · pollinated' : `${selectedDone} of ${selectedTotal} in bloom`}</span>
              </h2>
              <div className="al-bed__tools">
                <button
                  type="button"
                  className="al-btn al-btn--water"
                  onClick={() => plan.setComplete(selectedDay.date, true)}
                  disabled={plan.saving || selectedTotal === 0 || selectedDay.complete}
                >
                  Water this bed
                </button>
              </div>
            </div>

            {plan.week.isPending ? (
              <LoadingBed label="Opening this bed…" />
            ) : selectedTotal === 0 ? (
              <div className="al-emptybed">
                <FallowBed />
                <div>
                  <p className="al-quiet">This bed is fallow. Let it rest, or plant something and watch the week fill out.</p>
                  <button type="button" className="al-btn" onClick={() => setBuilder(selectedDay.date)}>Plant this bed</button>
                </div>
              </div>
            ) : (
              <ul className="al-rows">
                {selectedDay.slots.map(slot => (
                  <SpecimenRow key={slot.id} slot={slot} plan={plan} onOpen={setDetail} />
                ))}
              </ul>
            )}

            <div className="al-actions">
              <button type="button" className="al-btn al-btn--soil" onClick={() => setBuilder(selectedDay.date)}>
                {selectedTotal ? 'Sow more in this bed' : 'Build this day'}
              </button>
              {selectedTotal > 0 ? (
                <>
                  <button
                    type="button"
                    className="al-btn al-btn--ghost"
                    onClick={() => plan.setComplete(selectedDay.date, !selectedDay.complete)}
                    disabled={plan.completing}
                  >
                    {selectedDay.complete ? 'Reopen this bed' : 'Mark bed complete'}
                  </button>
                  <button
                    type="button"
                    className="al-btn al-btn--ghost"
                    onClick={() => void plan.wipe(selectedDay.date)}
                    disabled={plan.clearing}
                    aria-label={`Clear ${fmt(selectedDay.date, { weekday: 'long' })}`}
                  >
                    Clear this bed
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

// ─── Seed Library ────────────────────────────────────────────────────────────

export function AllotmentLibraryPage() {
  const library = useLibraryBrowser(12)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  return (
    <article className="al-page" aria-labelledby="al-library-title">
      <header className="al-hero">
        <div className="al-hero__copy">
          <p className="al-kicker">Seed library · {library.list.isPending ? 'opening the drawer' : plural(library.total, 'packet')}</p>
          <h1 id="al-library-title" className="al-title">Every move is a packet of seed.</h1>
          <p className="al-lede">Each exercise grows into its own plant. Browse the drawer, star the ones you rely on, and open a packet for the full growing notes.</p>
        </div>
      </header>

      <div className="al-toolbar">
        <label className="al-search">
          <span>Search the seed drawer</span>
          <input
            type="search"
            value={library.query}
            onChange={event => library.setQuery(event.target.value)}
            placeholder="squat, press, hamstrings…"
          />
        </label>
        <div className="al-filters" role="group" aria-label="Filter packets by exercise type">
          <button type="button" aria-pressed={library.type === ''} className={cx('al-filter', library.type === '' && 'is-on')} onClick={() => library.setType('')}>All</button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={library.type === value}
              className={cx('al-filter', library.type === value && 'is-on')}
              onClick={() => library.setType(value)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={library.favouritesOnly}
            className={cx('al-filter', library.favouritesOnly && 'is-on')}
            onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}
          >
            ★ Favourites
          </button>
        </div>
      </div>

      <p className="al-resultline" aria-live="polite">
        {library.list.isPending
          ? 'Opening the seed drawer…'
          : library.total === 0
            ? 'No seed packets match those filters.'
            : `Packets ${library.rangeStart}–${library.rangeEnd} of ${library.total}`}
        {library.filtered ? (
          <>
            {' · '}
            <button type="button" className="al-inline-link" onClick={library.clear}>Clear filters</button>
          </>
        ) : null}
      </p>

      {library.list.isError ? (
        <div className="al-alert" role="alert">
          <p>{library.list.error}</p>
          <button type="button" className="al-btn al-btn--ghost" onClick={() => void library.list.refetch()}>Try again</button>
        </div>
      ) : library.list.isPending ? (
        <LoadingBed label="Opening the seed drawer…" />
      ) : library.items.length === 0 ? (
        <div className="al-empty-state">
          <FallowBed />
          <p className="al-quiet">Nothing in the drawer matches. Try another word or clear the filters.</p>
          <button type="button" className="al-btn" onClick={library.clear}>Clear filters</button>
        </div>
      ) : (
        <ul className="al-seeds">
          {library.items.map(exercise => {
            const info = plantInfo(exercise)
            return (
              <li key={exercise.id} className="al-packet">
                <div className="al-packet__band">
                  <span>Packet {String(exercise.id).padStart(3, '0')}</span>
                  <button
                    type="button"
                    className={cx('al-star', exercise.isFavourite && 'is-on')}
                    onClick={() => library.favourite(exercise)}
                    aria-pressed={exercise.isFavourite}
                    aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourite seeds`}
                  >
                    {exercise.isFavourite ? '★' : '☆'}
                  </button>
                </div>
                <button
                  type="button"
                  className="al-packet__main"
                  onClick={() => setDetail(exercise)}
                  aria-label={`Open seed packet for ${exercise.name}`}
                >
                  <span className="al-packet__art" aria-hidden="true">
                    <PlantArt exercise={exercise} sets={exercise.defaultSets} done />
                  </span>
                  <span className="al-packet__name">{exercise.name}</span>
                  <span className="al-packet__species">{info.name} · {info.habit}</span>
                  <span className="al-packet__data">
                    <span><i>Sow</i>{exercise.defaultSets} × {exercise.defaultReps}</span>
                    <span><i>Type</i>{exercise.typeLabel}</span>
                    <span><i>Bed</i>{exercise.muscleAreas[0] ? muscleName(exercise.muscleAreas[0]) : 'Untagged'}</span>
                  </span>
                  <span className="al-packet__open">Read the packet →</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {library.totalPages > 1 ? (
        <div className="al-pager" role="group" aria-label="Seed library pages">
          <button type="button" className="al-btn al-btn--ghost al-btn--sm" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>← Previous packets</button>
          <span className="al-pageno">Page {library.page} of {library.totalPages}</span>
          <button type="button" className="al-btn al-btn--ghost al-btn--sm" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next packets →</button>
        </div>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Watercourse ─────────────────────────────────────────────────────────────

function RainGauges({ runs }: { runs: RunPlan }) {
  const [logOpen, setLogOpen] = useState(false)
  const [editing, setEditing] = useState<FreeRun | null>(null)
  const [showAll, setShowAll] = useState(false)
  const freeRuns = runs.freeRuns
  const maxKm = Math.max(1, ...freeRuns.map(run => (run.distanceM ?? 0) / 1000))
  const shown = showAll ? freeRuns : freeRuns.slice(0, 6)

  return (
    <section className="al-panel" aria-labelledby="al-rain-title">
      <div className="al-panel__head">
        <h2 id="al-rain-title" className="al-h2">Rain gauge <span>{plural(freeRuns.length, 'free run')} recorded</span></h2>
        <button type="button" className="al-btn al-btn--soil al-btn--sm" onClick={() => setLogOpen(true)}>Log a free run</button>
      </div>
      {freeRuns.length === 0 ? (
        <p className="al-quiet">The gauge is dry. Any run, on a plan or not, can be logged here — it counts toward your activity, seed tray and streak.</p>
      ) : (
        <>
          <ul className="al-gauges">
            {shown.map(run => {
              const km = (run.distanceM ?? 0) / 1000
              const fill = Math.min(100, Math.round((km / maxKm) * 100))
              const pace = formatPace(paceSecondsPerKm({ distanceM: run.distanceM, durationS: run.durationS }))
              return (
                <li key={run.ref} className="al-gauge">
                  <span className="al-gauge__tube" aria-hidden="true">
                    <i style={{ height: `${run.distanceM !== null ? Math.max(6, fill) : 0}%` }} />
                  </span>
                  <span className="al-gauge__body">
                    <b>{run.distanceM !== null ? `${Math.round(km * 10) / 10} km` : 'Time only'}</b>
                    <small>{freeRunMeta(run.date, run.distanceM, run.durationS, pace)}</small>
                    {run.notes ? <em>{run.notes}</em> : null}
                  </span>
                  <span className="al-gauge__actions">
                    <button type="button" className="al-chip" onClick={() => setEditing(run)} aria-label={`Edit free run on ${run.date}`}>Edit</button>
                    <button type="button" className="al-chip al-chip--danger" onClick={() => void runs.deleteFreeRun(run)} aria-label={`Delete free run on ${run.date}`}>Delete</button>
                  </span>
                </li>
              )
            })}
          </ul>
          {freeRuns.length > 6 ? (
            <button type="button" className="al-btn al-btn--ghost al-btn--sm" onClick={() => setShowAll(value => !value)} aria-expanded={showAll}>
              {showAll ? 'Show recent runs only' : `Show all ${freeRuns.length} free runs`}
            </button>
          ) : null}
        </>
      )}
      <FreeRunDialog runs={runs} open={logOpen || editing !== null} run={editing} onClose={() => { setLogOpen(false); setEditing(null) }} />
    </section>
  )
}

function PlanCatalogue({ runs }: { runs: RunPlan }) {
  const [starting, setStarting] = useState<string | null>(null)
  return (
    <section className="al-panel" id="al-plans" aria-labelledby="al-plans-title">
      <h2 id="al-plans-title" className="al-h2">Plans for the watercourse <span>{plural(runs.catalogue.length, 'route')}</span></h2>
      <ul className="al-plans">
        {runs.catalogue.map(plan => {
          const isActive = runs.template?.id === plan.id
          return (
            <li key={plan.id} className={cx('al-plan', isActive && 'is-active')}>
              <div className="al-plan__body">
                <b>{plan.name}{isActive ? <em> · Flowing now</em> : null}</b>
                <small>{plan.goal} · {plan.weeks} weeks · {plan.level}</small>
                <p>{plan.description}</p>
              </div>
              <button
                type="button"
                className={cx('al-btn al-btn--sm', isActive ? 'al-btn--ghost' : 'al-btn--soil')}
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

function PlanWatercourse({ runs }: { runs: RunPlan }) {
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
  const avgPaceValue = paceCount > 0 ? Math.round(paceSum / paceCount) : null
  const avgPace = formatPace(avgPaceValue)

  const stop = async () => {
    setStopping(true)
    await runs.stop()
    setStopping(false)
    setConfirmStop(false)
  }

  return (
    <article className="al-page" aria-labelledby="al-watercourse-title">
      <header className="al-hero">
        <div className="al-hero__copy">
          <p className="al-kicker">Watercourse · week {runs.currentWeek} of {totalWeeks} · {runs.template?.goal ?? 'running plan'}</p>
          <h1 id="al-watercourse-title" className="al-title">{runs.planName}</h1>
          <p className="al-lede">
            {runs.done} of {runs.total} sessions logged ({runs.pct}%). {loggedKm > 0 ? `${Math.round(loggedKm * 10) / 10} km of water recorded` : 'No run logs yet — the channel is dry'} {runs.daysToRace !== null && (runs.daysToRace ?? 0) > 0 ? `· ${plural(runs.daysToRace ?? 0, 'day')} until race day.` : ''}
          </p>
          <div className="al-actions">
            <button type="button" className="al-btn al-btn--ghost al-btn--sm" onClick={() => setConfirmStop(true)}>Stop plan</button>
          </div>
        </div>
        <div className="al-stamp" aria-hidden="true">
          <span>Race day</span>
          <b>{runs.raceDate ? fmt(runs.raceDate, { day: 'numeric', month: 'short' }) : `${runs.pct}%`}</b>
          <span>{runs.raceDate ? (runs.daysToRace !== null && runs.daysToRace > 0 ? `${runs.daysToRace} days out` : 'Race week') : `${runs.done} / ${runs.total} logged`}</span>
        </div>
      </header>

      {runs.error ? <WeekAlert plan={{ week: { isError: true, error: runs.error, refetch: runs.refetch } } as unknown as WeekPlan} /> : null}

      <section className="al-panel al-panel--stream" aria-labelledby="al-course-title">
        <div className="al-panel__head">
          <h2 id="al-course-title" className="al-h2">The stream <span>week {runs.currentWeek} is marked</span></h2>
          <div className="al-pager al-pager--inline" role="group" aria-label="Choose a plan week">
            <button
              type="button"
              className="al-btn al-btn--ghost al-btn--sm"
              onClick={() => setWeekNum(Math.max(1, safeWeek - 1))}
              disabled={safeWeek <= 1}
              aria-label="Previous plan week"
            >
              ←
            </button>
            <span className="al-pageno">Week {safeWeek} of {totalWeeks}</span>
            <button
              type="button"
              className="al-btn al-btn--ghost al-btn--sm"
              onClick={() => setWeekNum(Math.min(totalWeeks, safeWeek + 1))}
              disabled={safeWeek >= totalWeeks}
              aria-label="Next plan week"
            >
              →
            </button>
            <button
              type="button"
              className="al-btn al-btn--ghost al-btn--sm"
              onClick={() => setWeekNum(runs.currentWeek)}
              disabled={safeWeek === runs.currentWeek}
            >
              This week
            </button>
          </div>
        </div>
        <Watercourse runs={runs} selectedWeek={safeWeek} onLog={setLogSession} />
      </section>

      <section className="al-panel" aria-labelledby="al-week-sessions-title">
        <h2 id="al-week-sessions-title" className="al-h2">
          Week {safeWeek} {week ? `· ${week.phase}` : ''} <span>{week ? `${week.weeklyKm} km planned · ${week.focus}` : ''}</span>
        </h2>
        <ul className="al-sessions">
          {sessions.map(session => {
            const done = runs.isDone(session.date)
            return (
              <li key={session.date} className={cx('al-session', done && 'is-done', session.isRest && 'is-rest')}>
                <span className="al-session__day">
                  {DOW_SHORT[session.dayOfWeek - 1]} {pad2(Number(session.date.slice(8, 10)))}
                </span>
                <div className="al-session__body">
                  <b>{session.title}</b>
                  <small>{done ? `Logged · ${logLine(runs, session.date)}` : session.isRest ? 'Rest — let the stream settle' : sessionTargets(session)}</small>
                </div>
                {session.isRest ? <span className="al-session__rest">Rest</span> : (
                  <div className="al-session__actions">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={done}
                      aria-label={`Mark ${session.title} on ${session.date} ${done ? 'not done' : 'done'}`}
                      className="al-tick"
                      onClick={() => runs.toggle(session)}
                    >
                      {done ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      className="al-btn al-btn--soil al-btn--sm"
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

      <div className="al-today-grid">
        <RainGauges runs={runs} />
        <section className="al-panel" aria-labelledby="al-phases-title">
          <h2 id="al-phases-title" className="al-h2">Phases along the course</h2>
          <ul className="al-phases">
            {runs.phases.map((phase, index) => (
              <li key={phase.num} className={cx('al-phase', phase.complete && 'is-complete', `al-zone--${index % 4}`)}>
                <span>
                  <b>{phase.num}. {phase.name}</b>
                  <small>Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done} of {phase.total} logged</small>
                </span>
                <span className="al-phase__pct">{phase.total ? Math.round((phase.done / phase.total) * 100) : 0}%</span>
              </li>
            ))}
          </ul>
          <p className="al-fineprint">Distance gauge: {loggedKm > 0 ? `${Math.round(loggedKm * 10) / 10} km logged` : 'no distance logged yet'}{avgPace ? ` · average pace ${avgPace}` : ''}.</p>
        </section>
      </div>

      <PlanCatalogue runs={runs} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Watercourse" onClose={() => setLogSession(null)} />
      <ModeModal
        open={confirmStop}
        onOpenChange={(next) => { if (!next && !stopping) setConfirmStop(false) }}
        eyebrow="Watercourse"
        title="Stop this plan?"
        description="Your logged sessions and running history are kept. You can start the plan again later from week 1."
        size="sm"
        footer={
          <>
            <button type="button" className="md-btn md-btn--ghost" onClick={() => setConfirmStop(false)} disabled={stopping}>Keep the plan</button>
            <button type="button" className="md-btn" onClick={() => void stop()} disabled={stopping}>{stopping ? 'Stopping…' : 'Stop plan'}</button>
          </>
        }
      />
    </article>
  )
}

function DryWatercourse({ runs }: { runs: RunPlan }) {
  return (
    <article className="al-page" aria-labelledby="al-watercourse-title">
      <header className="al-hero">
        <div className="al-hero__copy">
          <p className="al-kicker">Watercourse · no plan flowing yet</p>
          <h1 id="al-watercourse-title" className="al-title">Let the water find its course.</h1>
          <p className="al-lede">Start a running plan and its weeks become a stream, its sessions stepping stones. Or simply log any run in the rain gauge below — free runs count toward your activity and streak.</p>
        </div>
        <div className="al-stamp" aria-hidden="true">
          <span>Gauge</span>
          <b>{runs.freeRuns.length}</b>
          <span>{runs.freeRuns.length === 1 ? 'free run' : 'free runs'}</span>
        </div>
      </header>

      <section className="al-drystream" aria-labelledby="al-dry-title">
        <svg viewBox="0 0 640 150" className="al-drystream__art" role="img" aria-label="A dry, meandering stream bed waiting for a plan">
          <path d="M10 92 C120 42 190 128 300 82 C400 42 470 118 630 70" className="al-drystream__bed" fill="none" strokeWidth="34" strokeLinecap="round" />
          <path d="M10 92 C120 42 190 128 300 82 C400 42 470 118 630 70" className="al-drystream__crack" fill="none" strokeWidth="2" strokeDasharray="8 14" strokeLinecap="round" />
          {[[90, 76], [220, 106], [336, 70], [470, 92], [560, 70]].map(([x, y]) => (
            <ellipse key={x} cx={x} cy={y} rx="8" ry="5" className="al-drystream__stone" />
          ))}
        </svg>
        <div className="al-drystream__copy">
          <h2 id="al-dry-title" className="al-h2">The bed is dry</h2>
          <p className="al-quiet">Pick a plan below. Once it starts, every logged session lets the water flow a little further down the course.</p>
          <a className="al-btn al-btn--soil" href="#al-plans">Browse the plans</a>
        </div>
      </section>

      {runs.error ? (
        <div className="al-alert" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="al-btn al-btn--ghost" onClick={() => void runs.refetch()}>Try again</button>
        </div>
      ) : null}

      <RainGauges runs={runs} />
      <PlanCatalogue runs={runs} />
    </article>
  )
}

export function AllotmentRunningPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  if (runs.loading) {
    return (
      <article className="al-page" aria-labelledby="al-watercourse-title">
        <header className="al-hero">
          <div className="al-hero__copy">
            <p className="al-kicker">Watercourse</p>
            <h1 id="al-watercourse-title" className="al-title">Filling the channel…</h1>
            <p className="al-lede">Reading your running plan and free runs.</p>
          </div>
        </header>
        <LoadingBed label="Reading the watercourse…" />
      </article>
    )
  }
  return runs.active && runs.plan ? <PlanWatercourse runs={runs} /> : <DryWatercourse runs={runs} />
}
