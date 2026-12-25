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
  DistanceGauge, FieldEmblem, PressureMap, TypeGlyph, WeatherGlyph, WeatherTrack,
  fieldNote, trackStats, typeSymbol, weatherFor, type ModeView,
} from './MicroclimateVisuals'

// ─── Shared pieces ───────────────────────────────────────────────────────────

function McAlert({ error, onRetry, label = 'We could not read the sky just now.' }: {
  error: string | null; onRetry: () => void; label?: string
}) {
  return (
    <div className="mc-alert" role="alert">
      <p>{error ?? label}</p>
      <button type="button" className="mc-btn mc-btn--ghost mc-btn--sm" onClick={onRetry}>Try again</button>
    </div>
  )
}

function McLoading({ label = 'Reading the station…' }: { label?: string }) {
  return (
    <div className="mc-loading" role="status">
      <span className="mc-loading__ray" aria-hidden="true" />
      <p>{label}</p>
    </div>
  )
}

function SlotRow({ slot, plan, onOpen }: {
  slot: ModeSlot; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void
}) {
  const busy = plan.isBusy(slot.id)
  const symbol = typeSymbol(slot.exercise)
  const primary = slot.exercise.muscleAreas[0] ? muscleName(slot.exercise.muscleAreas[0]) : 'Untagged'
  return (
    <li className={cx('mc-slot', slot.done && 'is-done')}>
      <span className={cx('mc-slot__glyph', `mc-slot__glyph--${symbol.symbol}`)} aria-hidden="true">
        <TypeGlyph exercise={slot.exercise} />
      </span>
      <div className="mc-slot__body">
        <button type="button" className="mc-slot__name" onClick={() => onOpen(slot.exercise)}>
          {slot.exercise.name}
        </button>
        <small>
          {slot.exercise.typeLabel} · {slot.sets} × {slot.reps} · {primary}
        </small>
        <em className={slot.done ? 'is-done' : 'is-pending'}>
          {symbol.label} {slot.done ? '· settled, sky clearing' : '· pending, cloud building'}
        </em>
      </div>
      <div className="mc-slot__actions">
        <button
          type="button"
          className={cx('mc-chip', slot.done && 'is-on')}
          onClick={() => plan.toggle(slot)}
          disabled={busy}
          aria-label={slot.done ? `Mark ${slot.exercise.name} not done` : `Mark ${slot.exercise.name} done`}
        >
          {slot.done ? 'Done ✓' : 'Mark done'}
        </button>
        <button
          type="button"
          className="mc-linkbtn mc-linkbtn--sm"
          onClick={() => onOpen(slot.exercise)}
          aria-label={`How to do ${slot.exercise.name}`}
        >
          How to
        </button>
        <button
          type="button"
          className="mc-iconbtn"
          onClick={() => void plan.remove(slot)}
          disabled={busy}
          aria-label={`Remove ${slot.exercise.name} from this day (you can undo)`}
          title="Remove (you can undo)"
        >
          ×
        </button>
      </div>
    </li>
  )
}

function StationTotals({ activity }: { activity: ReturnType<typeof useModeActivity> }) {
  return (
    <section className="mc-panel" aria-labelledby="mc-station-title">
      <h2 id="mc-station-title" className="mc-h2">Station record <span>last six months</span></h2>
      <div
        className="mc-record"
        role="img"
        aria-label={`Station record: ${plural(activity.total, 'active day')} in the last six months, ${activity.streak} day streak`}
      >
        {activity.days.map(day => (
          <i key={day.date} className={cx(day.count > 0 && 'is-on', day.count > 1 && 'is-strong')} />
        ))}
      </div>
      <dl className="mc-stats">
        <div><dt>This week</dt><dd>{activity.thisWeek}</dd></div>
        <div><dt>Day streak</dt><dd>{activity.streak}</dd></div>
        <div><dt>Six months</dt><dd>{activity.total}</dd></div>
      </dl>
      <p className="mc-fineprint">Each mark is a day with a logged exercise or run. Darker marks are fuller days in the station record.</p>
    </section>
  )
}

// ─── Now ─────────────────────────────────────────────────────────────────────

export function MicroclimateTodayPage() {
  const { today, firstName } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)

  const day = plan.dayFor(today)
  const weather = weatherFor(day, 'observed')
  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false

  const lede = plan.week.isPending
    ? 'Raising the weather balloon for today…'
    : plan.week.isError
      ? 'Today’s reading could not be fetched.'
      : !weather.hasPlan
        ? `The station is calm and empty, ${firstName}. Plan a few movements and a low-pressure cell will form over today.`
        : weather.complete
          ? `The low has cleared, ${firstName}. Every set is done — ${weather.doneSlots} of ${weather.totalSlots} exercises settled under open sky.`
          : `A low-pressure cell sits over today: ${weather.pendingSets} of ${weather.plannedSets} sets still pending. Each completed set lifts the pressure and thins the cloud.`

  return (
    <article className="mc-page" aria-labelledby="mc-now-title">
      <header className="mc-hero">
        <div className="mc-hero__copy">
          <p className="mc-kicker">Now · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="mc-now-title" className="mc-title">Good day, {firstName}.</h1>
          <p className="mc-lede">{lede}</p>
        </div>
        <div className="mc-stamp" aria-hidden="true">
          <span className="mc-stamp__label">Observed</span>
          <b>{weather.pressure}<small> hPa</small></b>
          <span>{weather.conditionLabel}</span>
          <em>{weather.totalSlots ? `${weather.doneSlots} / ${weather.totalSlots} sets settled` : 'No plan today'}</em>
        </div>
      </header>

      {plan.week.isError ? (
        <McAlert error={plan.week.error} onRetry={() => void plan.week.refetch()} label="Today’s reading could not be fetched." />
      ) : (
        <section className="mc-now" aria-labelledby="mc-now-map-title">
          <div className="mc-now__map">
            <PressureMap
              weather={weather}
              title="Today’s pressure map"
              variant="observed"
              caption={
                weather.hasPlan
                  ? `Observed reading: ${weather.pressure} hPa and ${weather.conditionLabel.toLowerCase()}. ${weather.pendingSets} pending sets hold the cloud over today; ${weather.doneSets} completed sets have begun clearing it (${Math.round(weather.clearing * 100)}%).`
                  : 'No exercises are planned today, so the pressure field is calm and the sky is open.'
              }
            />
          </div>

          <section className="mc-panel mc-panel--slots" aria-labelledby="mc-today-slots-title">
            <div className="mc-panel__head">
              <h2 id="mc-today-slots-title" className="mc-h2">
                Today’s conditions
                <span>
                  {weather.totalSlots
                    ? `${weather.doneSlots} of ${weather.totalSlots} settled`
                    : 'Nothing planned'}
                </span>
              </h2>
              {weather.totalSlots > 0 ? (
                <div
                  className="mc-meter"
                  role="progressbar"
                  aria-label="Today’s clearing: share of planned sets completed"
                  aria-valuemin={0}
                  aria-valuemax={weather.plannedSets || 1}
                  aria-valuenow={weather.doneSets}
                  aria-valuetext={`${weather.doneSets} of ${weather.plannedSets} sets completed`}
                >
                  <i style={{ width: `${Math.round(weather.clearing * 100)}%` }} />
                </div>
              ) : null}
            </div>

            {plan.week.isPending ? (
              <McLoading label="Reading today’s sky…" />
            ) : weather.totalSlots === 0 ? (
              <div className="mc-empty">
                <WeatherGlyph condition="clear" className="mc-empty__glyph" />
                <p className="mc-quiet">Clear skies and an empty station. Set out some movements and the forecast will fill in.</p>
                <button type="button" className="mc-btn" onClick={() => setBuilder(today)}>Plan today</button>
              </div>
            ) : (
              <ul className="mc-slots">
                {day.slots.map(slot => (
                  <SlotRow key={slot.id} slot={slot} plan={plan} onOpen={setDetail} />
                ))}
              </ul>
            )}

            <div className="mc-actions">
              <button type="button" className="mc-btn" onClick={() => setBuilder(today)}>
                {weather.totalSlots ? 'Add a movement' : 'Plan today'}
              </button>
              {weather.totalSlots > 0 ? (
                <>
                  <button
                    type="button"
                    className="mc-btn mc-btn--ghost"
                    onClick={() => plan.setComplete(today, !day.complete)}
                    disabled={plan.completing}
                  >
                    {day.complete ? 'Reopen the day' : 'Mark day settled'}
                  </button>
                  <button
                    type="button"
                    className="mc-btn mc-btn--ghost"
                    onClick={() => void plan.wipe(today)}
                    disabled={plan.clearing}
                  >
                    Clear the day
                  </button>
                </>
              ) : null}
            </div>
            <p className="mc-fineprint">
              Every exercise carries a small weather symbol for its type; completed exercises settle the sky. Marking the day complete, clearing it, or removing an exercise can all be undone from the message that follows.
            </p>
          </section>
        </section>
      )}

      <div className="mc-grid">
        <section className="mc-panel" aria-labelledby="mc-track-mini-title">
          <h2 id="mc-track-mini-title" className="mc-h2">
            Weather Track
            <Link className="mc-inline-link" to={modePath('microclimate', 'running')}>Open the full track →</Link>
          </h2>
          {runs.loading ? (
            <p className="mc-quiet">Reading the track…</p>
          ) : run ? (
            <>
              <p className="mc-runline">
                <b>{run.title}</b>
                <span>{runDone ? `Settled · ${logLine(runs, run.date)}` : sessionTargets(run)}</span>
              </p>
              <button
                type="button"
                className="mc-btn"
                onClick={() => setLogSession(run)}
                aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}
              >
                {runDone ? 'Edit the run log' : 'Log this run'}
              </button>
            </>
          ) : !runs.active ? (
            <p className="mc-quiet">
              No running plan is active. Start one in <Link className="mc-inline-link" to={modePath('microclimate', 'running')}>Weather Track</Link>, or add a field observation there.
            </p>
          ) : runs.upcoming ? (
            <p className="mc-quiet">
              No run today. Next session: <b>{runs.upcoming.title}</b>, {fmt(runs.upcoming.date, { weekday: 'long', day: 'numeric', month: 'short' })}.
            </p>
          ) : (
            <p className="mc-quiet">Every session of {runs.planName} is logged. The front has passed.</p>
          )}
          {runs.error ? (
            <p className="mc-warn" role="alert">
              {runs.error}{' '}
              <button type="button" className="mc-inline-link" onClick={() => void runs.refetch()}>Try again</button>
            </p>
          ) : null}
          {runs.daysToRace !== null ? (
            <p className="mc-fineprint">
              {(runs.daysToRace ?? 0) > 0
                ? `${plural(runs.daysToRace ?? 0, 'day')} until race day.`
                : runs.daysToRace === 0
                  ? 'Race day is today.'
                  : 'Race day has passed.'}
            </p>
          ) : null}
        </section>
        <StationTotals activity={activity} />
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Weather Track" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── Forecast ────────────────────────────────────────────────────────────────

function OutlookCard({ day, index, view, selected, today, onSelect }: {
  day: DayNode; index: number; view: ModeView; selected: boolean; today: string; onSelect: () => void
}) {
  const weather = weatherFor(day, view)
  const reading = weather.hasPlan
    ? `${weather.pressure} hPa · ${weather.conditionLabel}`
    : '1025 hPa · Open sky, nothing planned'
  return (
    <button
      type="button"
      className={cx(
        'mc-outlook',
        selected && 'is-selected',
        weather.complete && 'is-clear',
        day.date === today && 'is-today',
        !weather.hasPlan && 'is-empty',
      )}
      aria-pressed={selected}
      aria-label={`${fmt(day.date, { weekday: 'long', day: 'numeric', month: 'short' })}: ${reading}, ${weather.doneSlots} of ${weather.totalSlots} exercises settled${day.date === today ? ', today' : ''}. Select this day.`}
      onClick={onSelect}
    >
      <span className="mc-outlook__head">
        <b>{DOW_SHORT[index]}</b>
        <span>{pad2(Number(day.date.slice(8, 10)))}</span>
        {day.date === today ? <em>Today</em> : null}
      </span>
      <span className="mc-outlook__glyph" aria-hidden="true">
        <WeatherGlyph condition={weather.condition} />
      </span>
      <span className="mc-outlook__pressure">{weather.pressure} <small>hPa</small></span>
      <span className="mc-outlook__cond">{weather.conditionLabel}</span>
      <span className="mc-outlook__meta">
        {weather.hasPlan
          ? `${weather.doneSlots}/${weather.totalSlots} settled · ${weather.plannedSets} sets`
          : 'Bare · open sky'}
      </span>
    </button>
  )
}

export function MicroclimateWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const [view, setView] = useState<ModeView>('forecast')
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const selectedDay = plan.days.find(day => day.date === selected) ?? plan.days.find(day => day.date === today) ?? plan.days[0]
  const selectedWeather = weatherFor(selectedDay, view)
  const end = addDays(plan.weekStart, 6)
  const selectedIndex = Math.max(0, plan.days.findIndex(day => day.date === selectedDay.date))
  const weekDone = plan.days.reduce((sum, day) => sum + day.slots.filter(slot => slot.done).length, 0)
  const weekSlots = plan.days.reduce((sum, day) => sum + day.slots.length, 0)
  const weekClearing = (() => {
    const planned = plan.days.reduce((sum, day) => sum + day.slots.reduce((inner, slot) => inner + slot.sets, 0), 0)
    const done = plan.days.reduce((sum, day) => {
      const dayPlanned = day.slots.reduce((inner, slot) => inner + slot.sets, 0)
      const dayDone = day.slots.reduce((inner, slot) => inner + (slot.done ? slot.sets : 0), 0)
      return sum + (day.complete && dayPlanned > 0 ? dayPlanned : dayDone)
    }, 0)
    const pending = Math.max(0, planned - done)
    return { planned, done, pending }
  })()

  const moveWeek = (delta: number) => {
    const nextStart = addDays(plan.weekStart, delta)
    setStart(nextStart)
    setSelected(nextStart)
  }

  const selectDayIndex = (index: number) => {
    const day = plan.days[Math.min(6, Math.max(0, index))]
    if (day) setSelected(day.date)
  }

  return (
    <article className="mc-page" aria-labelledby="mc-forecast-title">
      <header className="mc-hero">
        <div className="mc-hero__copy">
          <p className="mc-kicker">Forecast · {fmt(plan.weekStart, { day: 'numeric', month: 'long' })} – {fmt(end, { day: 'numeric', month: 'long' })}</p>
          <h1 id="mc-forecast-title" className="mc-title">Seven days of weather.</h1>
          <p className="mc-lede">
            {plan.week.isPending
              ? 'Reading the week’s outlook…'
              : `${weekClearing.done} of ${weekClearing.planned} planned sets settled (${weekClearing.pending} pending), across ${weekSlots ? plural(weekSlots, 'exercise') : 'no exercises'}. Planned dose sets each day’s pressure and cloud; completing work clears it.`}
          </p>
        </div>
        <div className="mc-stamp" aria-hidden="true">
          <span className="mc-stamp__label">{view === 'forecast' ? 'Forecast' : 'Observed'}</span>
          <b>{weekClearing.pending}<small> sets pending</small></b>
          <span>{weekDone} of {weekSlots} exercises settled</span>
          <em>{weekClearing.planned ? `${Math.round((weekClearing.done / weekClearing.planned) * 100)}% cleared` : 'Nothing planned'}</em>
        </div>
      </header>

      <div className="mc-controls">
        <div className="mc-pager" role="group" aria-label="Choose a week to forecast">
          <button type="button" className="mc-btn mc-btn--ghost mc-btn--sm" onClick={() => moveWeek(-7)}>← Previous week</button>
          <button
            type="button"
            className="mc-btn mc-btn--ghost mc-btn--sm"
            onClick={() => { setStart(weekStartOf(today)); setSelected(today) }}
            disabled={plan.weekStart === weekStartOf(today)}
          >
            This week
          </button>
          <button type="button" className="mc-btn mc-btn--ghost mc-btn--sm" onClick={() => moveWeek(7)}>Next week →</button>
          <button type="button" className="mc-btn mc-btn--sm" onClick={() => setWeekBuilder(true)}>Build week</button>
        </div>

        <div className="mc-viewtoggle" role="group" aria-label="Forecast or observed reading">
          <button
            type="button"
            className={cx('mc-viewtoggle__btn', view === 'forecast' && 'is-on')}
            aria-pressed={view === 'forecast'}
            onClick={() => setView('forecast')}
          >
            Forecast
          </button>
          <button
            type="button"
            className={cx('mc-viewtoggle__btn', view === 'observed' && 'is-on')}
            aria-pressed={view === 'observed'}
            onClick={() => setView('observed')}
          >
            Observed
          </button>
        </div>
      </div>
      <p className="mc-viewnote" aria-live="polite">
        {view === 'forecast'
          ? 'Showing the forecast: planned exercise dose sets each day’s pressure and cloud cover.'
          : 'Showing observed conditions: only pending work still clouds the sky; completed sets have cleared it.'}
      </p>

      {plan.week.isError ? (
        <McAlert error={plan.week.error} onRetry={() => void plan.week.refetch()} />
      ) : (
        <>
          <div className="mc-outlooks" role="group" aria-label="Seven daily outlooks for this week">
            {plan.days.map((day, index) => (
              <OutlookCard
                key={day.date}
                day={day}
                index={index}
                view={view}
                today={today}
                selected={day.date === selectedDay.date}
                onSelect={() => setSelected(day.date)}
              />
            ))}
          </div>

          <section className="mc-scrub" aria-label="Scrub through the seven days">
            <label className="mc-scrub__label" htmlFor="mc-day-range">
              <span>Day scrubber</span>
              <b>{fmt(selectedDay.date, { weekday: 'long', day: 'numeric', month: 'long' })}</b>
            </label>
            <input
              id="mc-day-range"
              className="mc-scrub__range"
              type="range"
              min={0}
              max={Math.max(0, plan.days.length - 1)}
              step={1}
              value={selectedIndex}
              onChange={event => selectDayIndex(Number(event.target.value))}
              aria-valuetext={`Day ${selectedIndex + 1} of 7, ${fmt(selectedDay.date, { weekday: 'long', day: 'numeric', month: 'long' })}${selectedDay.date === today ? ', today' : ''}`}
            />
            <div className="mc-scrub__ticks" aria-hidden="true">
              {plan.days.map((day, index) => (
                <span key={day.date} className={cx(index === selectedIndex && 'is-on')}>
                  {DOW_SHORT[index]}
                </span>
              ))}
            </div>
          </section>

          <section className="mc-panel mc-panel--day" aria-labelledby="mc-day-title">
            <div className="mc-panel__head">
              <h2 id="mc-day-title" className="mc-h2">
                {fmt(selectedDay.date, { weekday: 'long', day: 'numeric', month: 'long' })}
                <span>
                  {view === 'forecast' ? 'Forecast' : 'Observed'} · {selectedWeather.hasPlan
                    ? `${selectedWeather.pressure} hPa · ${selectedWeather.conditionLabel}`
                    : 'Nothing planned · open sky'}
                </span>
              </h2>
            </div>

            <div key={view} className="mc-crossfade">
              <PressureMap
                weather={selectedWeather}
                title={view === 'forecast' ? 'Forecast pressure map' : 'Observed pressure map'}
                variant={view}
                caption={
                  selectedWeather.hasPlan
                    ? view === 'forecast'
                      ? `Forecast: ${selectedWeather.plannedSets} planned sets create a ${selectedWeather.pressure} hPa low with ${Math.round(selectedWeather.cloud * 100)}% cloud cover (${selectedWeather.conditionLabel.toLowerCase()}).`
                      : `Observed: ${selectedWeather.pendingSets} pending sets still hold ${Math.round(selectedWeather.cloud * 100)}% cloud cover; ${selectedWeather.doneSets} completed sets have cleared ${Math.round(selectedWeather.clearing * 100)}% of the system.`
                    : 'No exercises are planned for this day, so the pressure field is calm and the sky is open.'
                }
              />
            </div>

            {plan.week.isPending ? (
              <McLoading label="Reading this day’s outlook…" />
            ) : selectedDay.slots.length === 0 ? (
              <div className="mc-empty">
                <WeatherGlyph condition="clear" className="mc-empty__glyph" />
                <p className="mc-quiet">Open sky and no exercises on this day. Let it rest, or add a few movements to shape the weather.</p>
                <button type="button" className="mc-btn" onClick={() => setBuilder(selectedDay.date)}>Plan this day</button>
              </div>
            ) : (
              <ul className="mc-slots">
                {selectedDay.slots.map(slot => (
                  <SlotRow key={slot.id} slot={slot} plan={plan} onOpen={setDetail} />
                ))}
              </ul>
            )}

            <div className="mc-actions">
              <button type="button" className="mc-btn" onClick={() => setBuilder(selectedDay.date)}>
                {selectedDay.slots.length ? 'Add a movement' : 'Plan this day'}
              </button>
              {selectedDay.slots.length > 0 ? (
                <>
                  <button
                    type="button"
                    className="mc-btn mc-btn--ghost"
                    onClick={() => plan.setComplete(selectedDay.date, !selectedDay.complete)}
                    disabled={plan.completing}
                  >
                    {selectedDay.complete ? 'Reopen this day' : 'Mark day settled'}
                  </button>
                  <button
                    type="button"
                    className="mc-btn mc-btn--ghost"
                    onClick={() => void plan.wipe(selectedDay.date)}
                    disabled={plan.clearing}
                    aria-label={`Clear ${fmt(selectedDay.date, { weekday: 'long' })}`}
                  >
                    Clear this day
                  </button>
                </>
              ) : null}
            </div>
            <p className="mc-fineprint">
              The scrubber above works with arrow keys as well as the mouse, and each reading is written out in text as well as drawn on the map.
            </p>
          </section>
        </>
      )}

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Field Guide ─────────────────────────────────────────────────────────────

export function MicroclimateLibraryPage() {
  const library = useLibraryBrowser(12)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  return (
    <article className="mc-page" aria-labelledby="mc-guide-title">
      <header className="mc-hero">
        <div className="mc-hero__copy">
          <p className="mc-kicker">
            Field Guide · {library.list.isPending ? 'opening the plates' : plural(library.total, 'movement plate')}
          </p>
          <h1 id="mc-guide-title" className="mc-title">Every movement has its own weather.</h1>
          <p className="mc-lede">
            Each movement is a field-guide plate with its own small isobar emblem and symbol, generated from its type and muscle pattern. Search the guide, filter by type or primary muscle, and star the plates you return to most.
          </p>
        </div>
      </header>

      <div className="mc-toolbar">
        <label className="mc-search">
          <span>Search the guide</span>
          <input
            type="search"
            value={library.query}
            onChange={event => library.setQuery(event.target.value)}
            placeholder="row, press, hamstrings…"
          />
        </label>
        <label className="mc-select">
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
        <div className="mc-filters" role="group" aria-label="Filter plates by exercise type">
          <button
            type="button"
            aria-pressed={library.type === ''}
            className={cx('mc-filter', library.type === '' && 'is-on')}
            onClick={() => library.setType('')}
          >
            All
          </button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={library.type === value}
              className={cx('mc-filter', library.type === value && 'is-on')}
              onClick={() => library.setType(value as ExerciseType)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={library.favouritesOnly}
            className={cx('mc-filter', library.favouritesOnly && 'is-on')}
            onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}
          >
            ★ Favourites
          </button>
        </div>
      </div>

      <p className="mc-resultline" aria-live="polite">
        {library.list.isPending
          ? 'Opening the field guide…'
          : library.total === 0
            ? 'No plates match those filters.'
            : `Plates ${library.rangeStart}–${library.rangeEnd} of ${library.total}`}
        {library.filtered ? (
          <>
            {' · '}
            <button type="button" className="mc-inline-link" onClick={library.clear}>Clear filters</button>
          </>
        ) : null}
      </p>

      {library.list.isError ? (
        <McAlert error={library.list.error} onRetry={() => void library.list.refetch()} label="We could not open the field guide." />
      ) : library.list.isPending ? (
        <McLoading label="Opening the field guide…" />
      ) : library.items.length === 0 ? (
        <div className="mc-empty mc-empty--panel">
          <WeatherGlyph condition="overcast" className="mc-empty__glyph" />
          <p className="mc-quiet">No plates match those filters. Try another word or clear the filters.</p>
          <button type="button" className="mc-btn" onClick={library.clear}>Clear filters</button>
        </div>
      ) : (
        <ul className="mc-plates">
          {library.items.map(exercise => {
            const note = fieldNote(exercise)
            const symbol = typeSymbol(exercise)
            const primary = exercise.muscleAreas[0] ? muscleName(exercise.muscleAreas[0]) : 'Untagged'
            return (
              <li key={exercise.id} className="mc-plate">
                <div className="mc-plate__band">
                  <span>Plate № {note.plate}</span>
                  <button
                    type="button"
                    className={cx('mc-star', exercise.isFavourite && 'is-on')}
                    onClick={() => library.favourite(exercise)}
                    aria-pressed={exercise.isFavourite}
                    aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourite plates`}
                  >
                    {exercise.isFavourite ? '★' : '☆'}
                  </button>
                </div>
                <button
                  type="button"
                  className="mc-plate__main"
                  onClick={() => setDetail(exercise)}
                  aria-label={`Open field-guide plate for ${exercise.name}`}
                >
                  <span className="mc-plate__emblem" aria-hidden="true">
                    <FieldEmblem exercise={exercise} />
                  </span>
                  <span className="mc-plate__name">{exercise.name}</span>
                  <span className="mc-plate__symbol">{symbol.label} · {note.symbolLabel}</span>
                  <span className="mc-plate__data">
                    <span><i>Pattern</i>{note.pattern}</span>
                    <span><i>Wind</i>{note.wind}</span>
                    <span><i>Reading</i>{note.pressure} hPa</span>
                    <span><i>Dose</i>{exercise.defaultSets} × {exercise.defaultReps}</span>
                    <span><i>Type</i>{exercise.typeLabel}</span>
                    <span><i>Muscle</i>{primary}</span>
                  </span>
                  <span className="mc-plate__open">Read the plate →</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {library.totalPages > 1 ? (
        <div className="mc-pager mc-pager--pages" role="group" aria-label="Field guide pages">
          <button
            type="button"
            className="mc-btn mc-btn--ghost mc-btn--sm"
            onClick={() => library.setPage(library.page - 1)}
            disabled={library.page <= 1}
          >
            ← Previous plates
          </button>
          <span className="mc-pageno">Page {library.page} of {library.totalPages}</span>
          <button
            type="button"
            className="mc-btn mc-btn--ghost mc-btn--sm"
            onClick={() => library.setPage(library.page + 1)}
            disabled={library.page >= library.totalPages}
          >
            Next plates →
          </button>
        </div>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Weather Track ───────────────────────────────────────────────────────────

function FieldObservations({ runs }: { runs: RunPlan }) {
  const [logOpen, setLogOpen] = useState(false)
  const [editing, setEditing] = useState<FreeRun | null>(null)
  const [showAll, setShowAll] = useState(false)
  const freeRuns = runs.freeRuns
  const shown = showAll ? freeRuns : freeRuns.slice(0, 6)

  return (
    <section className="mc-panel" aria-labelledby="mc-obs-title">
      <div className="mc-panel__head">
        <h2 id="mc-obs-title" className="mc-h2">
          Field observations
          <span>{plural(freeRuns.length, 'free run')} logged</span>
        </h2>
        <button type="button" className="mc-btn mc-btn--sm" onClick={() => setLogOpen(true)}>Log an observation</button>
      </div>
      {freeRuns.length === 0 ? (
        <p className="mc-quiet">
          No free runs logged at this station yet. Any run, on a plan or not, can be recorded here — it counts toward your activity, station record and streak.
        </p>
      ) : (
        <>
          <ul className="mc-obs">
            {shown.map((run, index) => {
              const km = (run.distanceM ?? 0) / 1000
              const pace = formatPace(paceSecondsPerKm({ distanceM: run.distanceM, durationS: run.durationS }))
              const pct = Math.min(1, km / 20)
              return (
                <li key={run.ref} className="mc-obs__item">
                  <span className={cx('mc-obs__gauge', `mc-signal--${index % 4}`)} aria-hidden="true">
                    <i style={{ height: `${Math.max(14, Math.round(pct * 100))}%` }} />
                  </span>
                  <span className="mc-obs__body">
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
                  <span className="mc-obs__actions">
                    <button
                      type="button"
                      className="mc-chip"
                      onClick={() => setEditing(run)}
                      aria-label={`Edit free run from ${run.date}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="mc-chip mc-chip--danger"
                      onClick={() => void runs.deleteFreeRun(run)}
                      aria-label={`Delete free run from ${run.date}`}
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
              className="mc-btn mc-btn--ghost mc-btn--sm"
              onClick={() => setShowAll(value => !value)}
              aria-expanded={showAll}
            >
              {showAll ? 'Show recent observations only' : `Show all ${freeRuns.length} observations`}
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
    <section className="mc-panel" id="mc-plans" aria-labelledby="mc-plans-title">
      <h2 id="mc-plans-title" className="mc-h2">
        Plans for the track
        <span>{plural(runs.catalogue.length, 'plan')}</span>
      </h2>
      <ul className="mc-plans">
        {runs.catalogue.map(plan => {
          const isActive = runs.template?.id === plan.id
          return (
            <li key={plan.id} className={cx('mc-plan', isActive && 'is-active')}>
              <div className="mc-plan__body">
                <b>{plan.name}{isActive ? <em> · Active now</em> : null}</b>
                <small>{plan.goal} · {plan.weeks} weeks · {plan.level}</small>
                <p>{plan.description}</p>
              </div>
              <button
                type="button"
                className={cx('mc-btn mc-btn--sm', isActive ? 'mc-btn--ghost' : '')}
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

function ActiveTrack({ runs }: { runs: RunPlan }) {
  const [weekNum, setWeekNum] = useState(runs.currentWeek)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [confirmStop, setConfirmStop] = useState(false)
  const [stopping, setStopping] = useState(false)

  const totalWeeks = Math.max(1, runs.totalWeeks)
  const safeWeek = Math.min(Math.max(1, weekNum), totalWeeks)
  const week = runs.weekInfo(safeWeek)
  const sessions = runs.sessionsForWeek(safeWeek)
  const stats = trackStats(runs)

  const stop = async () => {
    setStopping(true)
    await runs.stop()
    setStopping(false)
    setConfirmStop(false)
  }

  return (
    <article className="mc-page" aria-labelledby="mc-track-title">
      <header className="mc-hero">
        <div className="mc-hero__copy">
          <p className="mc-kicker">Weather Track · week {runs.currentWeek} of {totalWeeks} · {runs.template?.goal ?? 'running plan'}</p>
          <h1 id="mc-track-title" className="mc-title">{runs.planName}</h1>
          <p className="mc-lede">
            {runs.done} of {runs.total} sessions logged ({runs.pct}%).{' '}
            {stats.loggedKm > 0
              ? `${stats.loggedKm.toFixed(1)} km along the moving front${stats.avgPace ? ` at ${formatPace(stats.avgPace)}/km average` : ''}`
              : 'No run logs yet — the front is still forming'}{' '}
            {runs.daysToRace !== null && (runs.daysToRace ?? 0) > 0 ? `· ${plural(runs.daysToRace ?? 0, 'day')} until race day.` : '.'}
          </p>
          <div className="mc-actions mc-actions--tight">
            <button type="button" className="mc-btn mc-btn--ghost mc-btn--sm" onClick={() => setConfirmStop(true)}>Stop plan</button>
          </div>
        </div>
        <div className="mc-stamp" aria-hidden="true">
          <span className="mc-stamp__label">Race day</span>
          <b>
            {runs.raceDate ? fmt(runs.raceDate, { day: 'numeric', month: 'short' }) : `${runs.pct}%`}
          </b>
          <span>
            {runs.raceDate
              ? (runs.daysToRace !== null && runs.daysToRace > 0 ? `${runs.daysToRace} days out` : 'Race week')
              : `${runs.done} / ${runs.total} logged`}
          </span>
          <em>{stats.avgPace ? `Avg pace ${formatPace(stats.avgPace)}/km` : 'Wind barbs await pace logs'}</em>
        </div>
      </header>

      {runs.error ? (
        <McAlert error={runs.error} onRetry={() => void runs.refetch()} label="We could not open the track." />
      ) : null}

      <section className="mc-panel mc-panel--track" aria-labelledby="mc-track-map-title">
        <div className="mc-panel__head">
          <h2 id="mc-track-map-title" className="mc-h2">
            The moving front
            <span>week {runs.currentWeek} is marked</span>
          </h2>
          <div className="mc-pager mc-pager--inline" role="group" aria-label="Choose a plan week">
            <button
              type="button"
              className="mc-btn mc-btn--ghost mc-btn--sm"
              onClick={() => setWeekNum(Math.max(1, safeWeek - 1))}
              disabled={safeWeek <= 1}
              aria-label="Previous plan week"
            >
              ←
            </button>
            <span className="mc-pageno">Week {safeWeek} of {totalWeeks}</span>
            <button
              type="button"
              className="mc-btn mc-btn--ghost mc-btn--sm"
              onClick={() => setWeekNum(Math.min(totalWeeks, safeWeek + 1))}
              disabled={safeWeek >= totalWeeks}
              aria-label="Next plan week"
            >
              →
            </button>
            <button
              type="button"
              className="mc-btn mc-btn--ghost mc-btn--sm"
              onClick={() => setWeekNum(runs.currentWeek)}
              disabled={safeWeek === runs.currentWeek}
            >
              This week
            </button>
          </div>
        </div>
        <WeatherTrack runs={runs} selectedWeek={safeWeek} onLog={setLogSession} />
        <DistanceGauge runs={runs} />
      </section>

      <section className="mc-panel" aria-labelledby="mc-week-sessions-title">
        <h2 id="mc-week-sessions-title" className="mc-h2">
          Week {safeWeek}{week ? ` · ${week.phase}` : ''}
          <span>{week ? `${week.weeklyKm} km planned · ${week.focus}` : ''}</span>
        </h2>
        <ul className="mc-sessions">
          {sessions.map(session => {
            const done = runs.isDone(session.date)
            return (
              <li key={session.date} className={cx('mc-session', done && 'is-done', session.isRest && 'is-rest')}>
                <span className="mc-session__day">{DOW_SHORT[session.dayOfWeek - 1]} {pad2(Number(session.date.slice(8, 10)))}</span>
                <div className="mc-session__body">
                  <b>{session.title}</b>
                  <small>
                    {done
                      ? `Logged · ${logLine(runs, session.date)}`
                      : session.isRest
                        ? 'Rest — a settled day on the track'
                        : sessionTargets(session)}
                  </small>
                </div>
                {session.isRest ? (
                  <span className="mc-session__rest">Rest</span>
                ) : (
                  <div className="mc-session__actions">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={done}
                      aria-label={`Mark ${session.title} on ${session.date} ${done ? 'not done' : 'done'}`}
                      className="mc-tick"
                      onClick={() => runs.toggle(session)}
                    >
                      {done ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      className="mc-btn mc-btn--sm"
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

      <div className="mc-grid">
        <FieldObservations runs={runs} />
        <section className="mc-panel" aria-labelledby="mc-zones-title">
          <h2 id="mc-zones-title" className="mc-h2">Climate zones along the front</h2>
          <ul className="mc-zones">
            {runs.phases.map((phase, index) => (
              <li key={phase.num} className={cx('mc-zone', phase.complete && 'is-complete', `mc-climate--${index % 5}`)}>
                <span>
                  <b>{phase.num}. {phase.name}</b>
                  <small>Weeks {phase.firstWeek}–{phase.lastWeek} · {phase.done} of {phase.total} logged</small>
                </span>
                <span className="mc-zone__pct">{phase.total ? Math.round((phase.done / phase.total) * 100) : 0}%</span>
              </li>
            ))}
          </ul>
          <p className="mc-fineprint">
            Distance gauge: {stats.loggedKm > 0 ? `${stats.loggedKm.toFixed(1)} km logged of ${stats.plannedKm.toFixed(1)} km planned` : 'no distance logged yet'}
            {stats.avgPace ? ` · average pace ${formatPace(stats.avgPace)}` : ''}.
          </p>
        </section>
      </div>

      <PlanCatalogue runs={runs} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Weather Track" onClose={() => setLogSession(null)} />
      <ModeModal
        open={confirmStop}
        onOpenChange={(next) => { if (!next && !stopping) setConfirmStop(false) }}
        eyebrow="Weather Track"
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

function EmptyTrack({ runs }: { runs: RunPlan }) {
  return (
    <article className="mc-page" aria-labelledby="mc-track-title">
      <header className="mc-hero">
        <div className="mc-hero__copy">
          <p className="mc-kicker">Weather Track · no plan active</p>
          <h1 id="mc-track-title" className="mc-title">The station is quiet.</h1>
          <p className="mc-lede">
            Start a running plan and its phases become climate zones, its sessions become cells along a moving front, and your logged distance fills the gauge. Or log a free run as a field observation below — it still counts toward your activity and streak.
          </p>
        </div>
        <div className="mc-stamp" aria-hidden="true">
          <span className="mc-stamp__label">Observations</span>
          <b>{runs.freeRuns.length}</b>
          <span>{runs.freeRuns.length === 1 ? 'free run' : 'free runs'}</span>
          <em>No active track</em>
        </div>
      </header>

      <section className="mc-bare" aria-labelledby="mc-bare-title">
        <svg className="mc-bare__art" viewBox="0 0 620 150" role="img" aria-label="An empty weather chart with faint isobars and a low-pressure marker, waiting for a running plan">
          <rect x="6" y="6" width="608" height="138" rx="16" className="mc-bare__panel" />
          {[0, 1, 2].map(i => (
            <path
              key={i}
              d={`M40 ${54 + i * 26} C 170 ${16 + i * 28} 330 ${112 - i * 14} 580 ${42 + i * 26}`}
              className="mc-bare__iso"
              fill="none"
            />
          ))}
          <circle cx="308" cy="76" r="34" className="mc-bare__low" />
          <circle cx="500" cy="40" r="18" className="mc-bare__high" />
          <text x="308" y="82" textAnchor="middle" className="mc-bare__letter">L</text>
          <text x="500" y="45" textAnchor="middle" className="mc-bare__letter">H</text>
        </svg>
        <div className="mc-bare__copy">
          <h2 id="mc-bare-title" className="mc-h2">No active front</h2>
          <p className="mc-quiet">Choose a plan length below. Once a plan is active, every logged session draws a cell along the moving front and fills the distance gauge.</p>
          <a className="mc-btn" href="#mc-plans">Browse plans</a>
        </div>
      </section>

      {runs.error ? (
        <McAlert error={runs.error} onRetry={() => void runs.refetch()} label="We could not open your running history." />
      ) : null}

      <FieldObservations runs={runs} />
      <PlanCatalogue runs={runs} />
    </article>
  )
}

export function MicroclimateRunningPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  if (runs.loading) {
    return (
      <article className="mc-page" aria-labelledby="mc-track-title">
        <header className="mc-hero">
          <div className="mc-hero__copy">
            <p className="mc-kicker">Weather Track</p>
            <h1 id="mc-track-title" className="mc-title">Reading the track…</h1>
            <p className="mc-lede">Fetching your running plan and field observations.</p>
          </div>
        </header>
        <McLoading label="Reading the track…" />
      </article>
    )
  }
  return runs.active && runs.plan ? <ActiveTrack runs={runs} /> : <EmptyTrack runs={runs} />
}
