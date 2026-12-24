import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
import type { FreeRun } from '../../lib/running'
import { CANONICAL_MUSCLES, muscleName, type CanonicalMuscle } from '../muscles'
import { useMode } from '../ModeContext'
import { modePath } from '../registry'
import {
  entryLine, logLine, useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan,
  type ActivityDay, type DayNode, type ModeExercise, type ModeSlot, type RunPlan, type WeekPlan,
} from '../data'
import {
  BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, FreeRunDialog, RunLogDialog, StartPlanDialog,
} from '../ui'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { DOW_SHORT, addDays, cx, fmt, pad2, plural, stamp, weekStartOf } from '../format'
import { formatDuration, formatKm, formatPaceShort } from '../../features/running/stats'
import { buildCaseReport, caseNumber } from './report'

// ─── Shared bits ─────────────────────────────────────────────────────────────

function VaultDial({ checked, busy, label, onToggle }: {
  checked: boolean; busy: boolean; label: string; onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={cx('sc-dial', checked && 'is-on')}
      onClick={onToggle}
      disabled={busy}
    >
      <svg className="sc-dial__svg" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <circle className="sc-dial__rim" cx="24" cy="24" r="21" />
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} className="sc-dial__tick" x1="24" y1="3.5" x2="24" y2="7.5" transform={`rotate(${i * 30} 24 24)`} />
        ))}
        <g className="sc-dial__rotor">
          <circle className="sc-dial__hub" cx="24" cy="24" r="10" />
          <line className="sc-dial__notch" x1="24" y1="14.5" x2="24" y2="20.5" />
        </g>
        <circle className="sc-dial__pin" cx="24" cy="24" r="2.4" />
      </svg>
      <span className="sc-dial__word" aria-hidden="true">{checked ? 'CRACKED' : 'DIAL'}</span>
    </button>
  )
}

function BeatRow({ slot, index, plan, onOpen, compact = false }: {
  slot: ModeSlot; index: number; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void; compact?: boolean
}) {
  const busy = plan.isBusy(slot.id)
  return (
    <li className={cx('sc-beat', slot.done && 'is-done', compact && 'sc-beat--compact')}>
      <span className="sc-beat__no" aria-hidden="true">Beat {pad2(index + 1)}</span>
      <VaultDial
        checked={slot.done}
        busy={busy}
        label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
        onToggle={() => plan.toggle(slot)}
      />
      <button
        type="button"
        className="sc-beat__name"
        onClick={() => onOpen(slot.exercise)}
        aria-label={`Open file for ${slot.exercise.name}`}
      >
        <b>{slot.exercise.name}</b>
        <small>
          {slot.exercise.muscleAreas[0] ? muscleName(slot.exercise.muscleAreas[0]) : slot.exercise.typeLabel}
          {!compact && slot.exercise.muscleAreas[1] ? ` · ${muscleName(slot.exercise.muscleAreas[1])}` : ''}
        </small>
      </button>
      <span className="sc-beat__dose">{slot.sets} × {slot.reps}</span>
      <button
        type="button"
        className="sc-beat__remove"
        onClick={() => void plan.remove(slot)}
        disabled={busy}
        aria-label={`Remove ${slot.exercise.name} from this day`}
        title="Remove beat (you can undo)"
      >
        ×
      </button>
    </li>
  )
}

function DayActions({ day, plan, onBuild, copy = 'job' }: {
  day: DayNode; plan: WeekPlan; onBuild: (date: string) => void; copy?: 'job' | 'file'
}) {
  const has = day.slots.length > 0
  return (
    <div className="sc-actions">
      <button type="button" className="sc-btn" onClick={() => onBuild(day.date)}>
        {has ? 'Add a beat' : copy === 'job' ? 'Case a build' : 'Open a file'}
      </button>
      {has ? (
        <>
          <button
            type="button"
            className="sc-btn sc-btn--ghost"
            onClick={() => plan.setComplete(day.date, !day.complete)}
            disabled={plan.completing}
          >
            {day.complete ? 'Reopen job' : 'File complete'}
          </button>
          <button
            type="button"
            className="sc-btn sc-btn--ghost"
            onClick={() => void plan.wipe(day.date)}
            disabled={plan.clearing}
          >
            Burn the file
          </button>
        </>
      ) : null}
    </div>
  )
}

function BlipRegister({ days }: { days: ActivityDay[] }) {
  if (days.length === 0) return null
  const active = days.filter(day => day.count > 0).length
  return (
    <div className="sc-blips" role="img" aria-label={`Surveillance blips: ${active} active days in the last six months`}>
      {days.map(day => (
        <i key={day.date} className={cx(day.count > 0 && 'is-on', day.count > 1 && 'is-strong')} />
      ))}
    </div>
  )
}

// ─── Tonight's Job ───────────────────────────────────────────────────────────

export function ScoreTodayPage() {
  const { today, firstName } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)

  const day = plan.dayFor(today)
  const done = day.slots.filter(slot => slot.done).length
  const total = day.slots.length
  const remaining = total - done
  const stamped = total > 0 && (day.complete || done === total)
  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false
  const report = buildCaseReport(day, plan.days, firstName)
  const pending = plan.week.isPending && total === 0
  const closedFolders = plan.days.filter(item => item.complete).length
  const openedFolders = plan.days.filter(item => item.slots.length > 0).length

  const lede = total === 0
    ? pending
      ? 'Pulling tonight’s file from the night desk.'
      : `Nothing on the docket tonight, ${firstName}. A clean getaway is also a plan.`
    : remaining === 0
      ? `All ${plural(total, 'beat')} cracked, ${firstName}. The dials are quiet and the job is done.`
      : `${done} of ${plural(total, 'beat')} cracked. ${plural(remaining, 'beat')} still in the dark, ${firstName}.`

  return (
    <article className="sc-page" aria-labelledby="sc-today-title">
      <header className="sc-hero">
        <p className="sc-kicker">Case file {caseNumber(today)} · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 id="sc-today-title" className="sc-title">Tonight’s <em>Job</em></h1>
        <p className="sc-lede">{lede}</p>
      </header>

      <div className="sc-layout">
        <section className="sc-jobwrap" aria-labelledby="sc-dossier-title">
          <div className={cx('sc-dossier', stamped && 'is-stamped')}>
            <span className="sc-pin" aria-hidden="true" />
            <header className="sc-dossier__head">
              <div>
                <p className="sc-typelabel">Job dossier · {stamp(today)}</p>
                <h2 id="sc-dossier-title">{fmt(today, { weekday: 'long' })}’s work</h2>
              </div>
              <span className="sc-count">{total === 0 ? 'NO JOB' : `${done}/${total} CRACKED`}</span>
            </header>

            {plan.week.isError ? (
              <p className="sc-alert" role="alert">
                {plan.week.error}{' '}
                <button type="button" className="sc-link" onClick={() => void plan.week.refetch()}>Try again</button>
              </p>
            ) : pending ? (
              <div className="sc-loading" role="status">
                <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
                <p>Pulling tonight’s file…</p>
              </div>
            ) : total === 0 ? (
              <div className="sc-empty">
                <p className="sc-typelabel">No job on the docket</p>
                <p>Nothing scheduled for today. Case a build and the night desk will write the beats.</p>
              </div>
            ) : (
              <ol className="sc-beats">
                {day.slots.map((slot, index) => (
                  <BeatRow key={slot.id} slot={slot} index={index} plan={plan} onOpen={setDetail} />
                ))}
              </ol>
            )}

            {stamped ? (
              <>
                <div className="sc-stamp sc-stamp--job" aria-hidden="true">
                  <span>JOB DONE</span>
                  <small>{day.complete ? `FILED ${stamp(today)}` : 'ALL BEATS CRACKED'}</small>
                </div>
                <p className="sc-sr" role="status">Job done. {done} of {total} beats cracked.</p>
              </>
            ) : null}

            <DayActions day={day} plan={plan} onBuild={setBuilder} copy="job" />
          </div>

          <aside className="sc-report" aria-label="Case report">
            <div className="sc-report__head">
              <span>Case report</span>
              <span>{caseNumber(today)}</span>
            </div>
            <p className="sc-report__headline">{report.headline}</p>
            <ul className="sc-report__list">
              {report.evidence.map(line => <li key={line}>{line}</li>)}
            </ul>
            <p className="sc-report__quip">{report.quip}</p>
          </aside>
        </section>

        <aside className="sc-side">
          <section className="sc-card" aria-labelledby="sc-wire-title">
            <h2 id="sc-wire-title" className="sc-h2">The getaway wire</h2>
            {runs.loading ? (
              <p className="sc-quiet">Listening to the wire…</p>
            ) : run ? (
              <>
                <p className="sc-wire__title">{run.title}</p>
                <p className="sc-quiet">
                  {runDone ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}
                </p>
                <button
                  type="button"
                  className="sc-btn sc-btn--ruby"
                  onClick={() => setLogSession(run)}
                  aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}
                >
                  {runDone ? 'Edit the log' : 'Log the run'}
                </button>
              </>
            ) : (
              <p className="sc-quiet">
                {!runs.active
                  ? 'No plan on the wire. Map a getaway or log any run in the Getaway room.'
                  : runs.upcoming
                    ? `Quiet tonight. Next: ${runs.upcoming.title}, ${fmt(runs.upcoming.date, { weekday: 'long', day: 'numeric', month: 'short' })}.`
                    : 'Every session of the getaway is logged.'}
              </p>
            )}
            <Link to={modePath('score', 'running')} className="sc-link sc-link--arrow">Open the getaway map →</Link>
          </section>

          <section className="sc-card" aria-labelledby="sc-lookout-title">
            <h2 id="sc-lookout-title" className="sc-h2">Lookout</h2>
            <dl className="sc-tally">
              <div><dt>This week</dt><dd>{activity.thisWeek}</dd></div>
              <div><dt>Day streak</dt><dd>{activity.streak}</dd></div>
              <div><dt>Six months</dt><dd>{activity.total}</dd></div>
            </dl>
            <BlipRegister days={activity.days} />
            <p className="sc-fine">
              {openedFolders === 0
                ? 'The wall is bare this week.'
                : `${closedFolders} of ${openedFolders} opened folders closed this week.`}
            </p>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Getaway wire" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── The Wall ────────────────────────────────────────────────────────────────

const WALL_STRING = 'M 50 26 Q 100 52 150 26 Q 200 44 250 26 Q 300 52 350 26 Q 400 44 450 26 Q 500 52 550 26 Q 600 44 650 26'

export function ScoreWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const day = plan.days.find(item => item.date === selected) ?? plan.days[0]
  const entries = plan.days.reduce((sum, item) => sum + item.slots.length, 0)
  const closed = plan.days.filter(item => item.complete).length
  const done = day.slots.filter(slot => slot.done).length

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
    <article className="sc-page" aria-labelledby="sc-week-title">
      <header className="sc-hero">
        <p className="sc-kicker">The Wall · week of {fmt(plan.weekStart, { day: 'numeric', month: 'short' })}</p>
        <h1 id="sc-week-title" className="sc-title">The <em>Wall</em></h1>
        <p className="sc-lede">
          {plan.week.isPending
            ? 'Checking which folders are still pinned up.'
            : `${plural(entries, 'beat')} across ${plural(plan.days.filter(item => item.slots.length > 0).length, 'folder')} · ${closed} closed with a stamp.`}
        </p>
        <div className="sc-pager" role="group" aria-label="Choose week">
          <button type="button" className="sc-btn sc-btn--ghost" onClick={() => moveWeek(-7)}>← Previous week</button>
          <button
            type="button"
            className="sc-btn sc-btn--ghost"
            onClick={goToday}
            disabled={plan.weekStart === weekStartOf(today)}
          >
            This week
          </button>
          <button type="button" className="sc-btn sc-btn--ghost" onClick={() => moveWeek(7)}>Next week →</button>
          <button type="button" className="sc-btn" onClick={() => setWeekBuilder(true)}>Build week</button>
        </div>
      </header>

      {plan.week.isError ? (
        <p className="sc-alert" role="alert">
          {plan.week.error}{' '}
          <button type="button" className="sc-link" onClick={() => void plan.week.refetch()}>Try again</button>
        </p>
      ) : (
        <>
          <div className="sc-wallscroll">
            <div className="sc-wall">
              <svg className="sc-wall__strings" viewBox="0 0 700 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                <path className="sc-wall__string" d={WALL_STRING} />
                {plan.days.slice(0, 6).map((item, index) => (
                  item.complete && plan.days[index + 1]?.complete ? (
                    <path
                      key={item.date}
                      className="sc-wall__string sc-wall__string--live"
                      d={`M ${50 + index * 100} 26 Q ${100 + index * 100} ${index % 2 === 0 ? 52 : 44} ${150 + index * 100} 26`}
                    />
                  ) : null
                ))}
              </svg>
              {plan.days.map((item, index) => {
                const doneCount = item.slots.filter(slot => slot.done).length
                return (
                  <button
                    key={item.date}
                    type="button"
                    aria-pressed={item.date === day.date}
                    aria-label={`${fmt(item.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${item.slots.length === 0 ? 'no file' : `${doneCount} of ${item.slots.length} beats cracked`}${item.complete ? ', closed' : ''}`}
                    className={cx(
                      'sc-folder',
                      item.date === day.date && 'is-selected',
                      item.complete && 'is-closed',
                      item.date === today && 'is-today',
                    )}
                    onClick={() => setSelected(item.date)}
                  >
                    <span className="sc-folder__pin" aria-hidden="true" />
                    <span className="sc-folder__paper">
                      <span className="sc-folder__tab">{DOW_SHORT[index]}</span>
                      <span className="sc-folder__date">{fmt(item.date, { day: 'numeric', month: 'short' })}</span>
                      <span className="sc-folder__name">
                        {plan.week.isPending && item.slots.length === 0
                          ? 'Pulling…'
                          : item.slots.length === 0 ? 'Empty file' : item.slots[0].exercise.name}
                      </span>
                      <span className="sc-folder__bars" aria-hidden="true">
                        {(item.slots.length > 0 ? item.slots.slice(0, 5) : [null]).map((slot, barIndex) => (
                          <i key={slot ? slot.id : `empty-${barIndex}`} className={cx(slot && slot.done && 'is-done')} />
                        ))}
                      </span>
                      <span className="sc-folder__meta">
                        {item.slots.length === 0 ? 'REST' : `${doneCount}/${item.slots.length}`}
                      </span>
                      {item.complete ? <span className="sc-folder__closed" aria-hidden="true">CLOSED</span> : null}
                      {item.date === today ? <span className="sc-folder__today" aria-hidden="true">TONIGHT</span> : null}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <section className="sc-dossier sc-dossier--detail" aria-labelledby="sc-selected-title">
            <span className="sc-pin" aria-hidden="true" />
            <header className="sc-dossier__head">
              <div>
                <p className="sc-typelabel">Opened folder · {stamp(day.date)}</p>
                <h2 id="sc-selected-title">{fmt(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
              </div>
              <span className="sc-count">
                {plan.week.isPending && day.slots.length === 0
                  ? 'PULLING…'
                  : day.slots.length === 0 ? 'REST FILE' : `${done} of ${day.slots.length} cracked`}
              </span>
            </header>
            {plan.week.isPending && day.slots.length === 0 ? (
              <p className="sc-quiet">Pulling the folder…</p>
            ) : day.slots.length === 0 ? (
              <div className="sc-empty">
                <p className="sc-typelabel">Empty folder</p>
                <p>No beats on this day. Add a job or leave it as a clean rest day.</p>
              </div>
            ) : (
              <ol className="sc-beats">
                {day.slots.map((slot, index) => (
                  <BeatRow key={slot.id} slot={slot} index={index} plan={plan} onOpen={setDetail} compact />
                ))}
              </ol>
            )}
            {day.complete ? (
              <div className="sc-stamp sc-stamp--closed" aria-hidden="true">
                <span>CLOSED</span>
                <small>{stamp(day.date)}</small>
              </div>
            ) : null}
            <DayActions day={day} plan={plan} onBuild={setBuilder} copy="file" />
          </section>
        </>
      )}

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── The Fence ───────────────────────────────────────────────────────────────

export function ScoreFencePage() {
  const library = useLibraryBrowser(12)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  return (
    <article className="sc-page" aria-labelledby="sc-fence-title">
      <header className="sc-hero">
        <p className="sc-kicker">The Fence · known associates</p>
        <h1 id="sc-fence-title" className="sc-title">The <em>Fence</em></h1>
        <p className="sc-lede">
          {library.list.isPending
            ? 'Checking the fence for cards…'
            : `${plural(library.total, 'card')} on file. Mark the ones your trusted crew swears by.`}
        </p>
      </header>

      <div className="sc-fencebar">
        <label className="sc-search">
          <span>Run a search</span>
          <input
            type="search"
            value={library.query}
            onChange={event => library.setQuery(event.target.value)}
            placeholder="squat, hamstrings, press…"
          />
        </label>
        <label className="sc-select">
          <span>Muscle</span>
          <select
            value={library.muscle}
            onChange={event => library.setMuscle(event.target.value as CanonicalMuscle | '')}
          >
            <option value="">Any muscle</option>
            {CANONICAL_MUSCLES.map(muscle => (
              <option key={muscle} value={muscle}>{muscleName(muscle)}</option>
            ))}
          </select>
        </label>
        <div className="sc-filters" role="group" aria-label="Filter by type">
          <button
            type="button"
            aria-pressed={library.type === ''}
            className={cx('sc-filter', library.type === '' && 'is-active')}
            onClick={() => library.setType('')}
          >
            All
          </button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={library.type === value}
              className={cx('sc-filter', library.type === value && 'is-active')}
              onClick={() => library.setType(value)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={library.favouritesOnly}
            className={cx('sc-filter sc-filter--crew', library.favouritesOnly && 'is-active')}
            onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}
          >
            ★ Trusted crew
          </button>
        </div>
      </div>

      <p className="sc-resultline" aria-live="polite">
        {library.list.isPending
          ? 'Checking the fence…'
          : library.total === 0
            ? 'No cards match that description.'
            : `Cards ${library.rangeStart}–${library.rangeEnd} of ${library.total}`}
        {library.filtered ? (
          <>
            {' · '}
            <button type="button" className="sc-link" onClick={library.clear}>Clear filters</button>
          </>
        ) : null}
      </p>

      {library.list.isError ? (
        <p className="sc-alert" role="alert">
          {library.list.error}{' '}
          <button type="button" className="sc-link" onClick={() => void library.list.refetch()}>Try again</button>
        </p>
      ) : library.list.isPending ? (
        <ul className="sc-cards" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <li key={index} className="sc-card sc-card--skeleton" />)}
        </ul>
      ) : library.items.length === 0 ? (
        <div className="sc-empty sc-empty--block">
          <p className="sc-typelabel">Nothing on the fence</p>
          <p>No cards match those filters. Widen the search or clear the filters.</p>
          {library.filtered ? <button type="button" className="sc-btn" onClick={library.clear}>Clear filters</button> : null}
        </div>
      ) : (
        <ul className="sc-cards">
          {library.items.map(exercise => (
            <li key={exercise.id} className="sc-card">
              <div className="sc-card__paper">
                <div className="sc-card__head">
                  <span>Known associate</span>
                  <span>File #{String(exercise.id).padStart(4, '0')}</span>
                </div>
                <button
                  type="button"
                  className="sc-card__main"
                  onClick={() => setDetail(exercise)}
                  aria-label={`Open file for ${exercise.name}`}
                >
                  <span className="sc-card__type">{exercise.typeLabel}</span>
                  <strong className="sc-card__name">{exercise.name}</strong>
                  <span className="sc-card__muscles">
                    {exercise.muscleAreas.length > 0
                      ? exercise.muscleAreas.slice(0, 3).map(muscleName).join(' · ')
                      : 'No known hangouts'}
                  </span>
                  <span className="sc-card__desc">{exercise.description || 'No notes on file yet.'}</span>
                  <span className="sc-card__dose">Standard dose {exercise.defaultSets} × {exercise.defaultReps}</span>
                </button>
                <button
                  type="button"
                  className={cx('sc-crew', exercise.isFavourite && 'is-on')}
                  onClick={() => library.favourite(exercise)}
                  aria-pressed={exercise.isFavourite}
                  aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} trusted crew favourites`}
                >
                  {exercise.isFavourite ? '★ Trusted crew' : '☆ Add to crew'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {library.totalPages > 1 ? (
        <div className="sc-pager sc-pager--center" role="group" aria-label="Card pages">
          <button
            type="button"
            className="sc-btn sc-btn--ghost"
            onClick={() => library.setPage(library.page - 1)}
            disabled={library.page <= 1}
          >
            ← Previous
          </button>
          <span className="sc-pagenum">Card {library.page} / {library.totalPages}</span>
          <button
            type="button"
            className="sc-btn sc-btn--ghost"
            onClick={() => library.setPage(library.page + 1)}
            disabled={library.page >= library.totalPages}
          >
            Next →
          </button>
        </div>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Getaway ─────────────────────────────────────────────────────────────────

const NODES: ReadonlyArray<readonly [number, number]> = [
  [68, 244], [188, 148], [308, 244], [428, 52], [548, 148], [668, 52],
  [668, 148], [548, 244], [428, 148], [308, 52], [188, 244], [68, 148],
]
const STREETS_X = [68, 188, 308, 428, 548, 668] as const
const STREETS_Y = [52, 148, 244] as const
const BLOCKS: ReadonlyArray<readonly [number, number, number, number]> = (() => {
  const out: Array<[number, number, number, number]> = []
  const xs = [4, ...STREETS_X, 756]
  const ys = [8, ...STREETS_Y, 312]
  for (let xi = 0; xi < xs.length - 1; xi++) {
    for (let yi = 0; yi < ys.length - 1; yi++) {
      const x = xs[xi] + 8
      const y = ys[yi] + 8
      const w = xs[xi + 1] - xs[xi] - 16
      const h = ys[yi + 1] - ys[yi] - 16
      if (w > 10 && h > 8) out.push([x, y, w, h])
    }
  }
  return out
})()

function GetawaySessionRow({ runs, session, onLog }: {
  runs: RunPlan; session: ModeRunSession; onLog: (session: ModeRunSession) => void
}) {
  const done = runs.isDone(session.date)
  return (
    <li className={cx('sc-drop', done && 'is-done', session.isRest && 'is-rest')}>
      <span className="sc-drop__day">{DOW_SHORT[session.dayOfWeek - 1]}</span>
      <span className="sc-drop__body">
        <b>{session.title}</b>
        <small>
          {session.isRest
            ? 'Lie low · rest day'
            : done ? `Logged · ${logLine(runs, session.date)}` : sessionTargets(session)}
        </small>
      </span>
      {session.isRest ? (
        <span className="sc-drop__tag">REST</span>
      ) : (
        <button
          type="button"
          className="sc-drop__btn"
          onClick={() => onLog(session)}
          aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}
        >
          {done ? 'Edit' : 'Log'}
        </button>
      )}
    </li>
  )
}

export function ScoreGetawayPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [freeOpen, setFreeOpen] = useState(false)
  const [editing, setEditing] = useState<FreeRun | null>(null)
  const [starting, setStarting] = useState<string | null>(null)
  const [weekChoice, setWeekChoice] = useState<number | null>(null)

  const activeWeek = Math.min(
    Math.max(1, weekChoice ?? runs.currentWeek),
    Math.max(1, runs.totalWeeks),
  )
  const sessions = runs.active ? runs.sessionsForWeek(activeWeek) : []
  const week = runs.active ? runs.weekInfo(activeWeek) : null

  const loggedEntries = [...runs.history].slice(0, 8).reverse()
  const upcoming = runs.active
    ? runs.sessions.filter(session => !session.isRest && session.date >= today && !runs.isDone(session.date)).slice(0, 4)
    : []
  const loggedPoints = loggedEntries.map((_, index) => NODES[index])
  let plannedPoints: Array<readonly [number, number]> = []
  if (upcoming.length > 0) {
    if (loggedEntries.length > 0) {
      const startIndex = loggedEntries.length - 1
      plannedPoints = NODES.slice(startIndex, Math.min(NODES.length, startIndex + upcoming.length + 1))
    } else {
      plannedPoints = NODES.slice(0, upcoming.length)
    }
  }

  const totalDistanceM = runs.history.reduce((sum, entry) => sum + (entry.distanceM ?? 0), 0)
  const totalDurationS = runs.history.reduce((sum, entry) => sum + (entry.durationS ?? 0), 0)
  const avgPace = totalDistanceM > 0 && totalDurationS > 0
    ? Math.round(totalDurationS / (totalDistanceM / 1000))
    : null

  const mapLabel = loggedEntries.length === 0 && upcoming.length === 0
    ? 'Getaway map: no route drawn yet.'
    : `Getaway map: ${plural(loggedEntries.length, 'logged run')} drawn as a solid route${upcoming.length > 0 ? `, followed by ${plural(upcoming.length, 'planned session')} in dashes` : ''}.`

  const lede = runs.loading
    ? 'Reading the getaway map…'
    : runs.active
      ? `${runs.planName} · week ${runs.currentWeek} of ${runs.totalWeeks} · ${runs.done} of ${runs.total} sessions banked (${runs.pct}%).`
      : 'No getaway mapped. Log any run, or pick a plan and draw the route.'

  return (
    <article className="sc-page" aria-labelledby="sc-getaway-title">
      <header className="sc-hero">
        <p className="sc-kicker">Getaway · city blocks &amp; loose ends</p>
        <h1 id="sc-getaway-title" className="sc-title">The <em>Getaway</em></h1>
        <p className="sc-lede">{lede}</p>
      </header>

      {runs.error ? (
        <p className="sc-alert" role="alert">
          {runs.error}{' '}
          <button type="button" className="sc-link" onClick={() => void runs.refetch()}>Try again</button>
        </p>
      ) : null}

      <section className="sc-mapcard" aria-labelledby="sc-map-title">
        <header className="sc-mapcard__head">
          <div>
            <p className="sc-typelabel">Route sketch · {plural(loggedEntries.length, 'logged run')}</p>
            <h2 id="sc-map-title">The way out of town</h2>
          </div>
          <div className="sc-legend" aria-hidden="true">
            <span><i className="sc-legend__line" /> logged</span>
            <span><i className="sc-legend__line sc-legend__line--planned" /> planned</span>
          </div>
        </header>
        <svg className="sc-map" viewBox="0 0 760 320" role="img" aria-label={mapLabel}>
          <g className="sc-map__blocks" aria-hidden="true">
            {BLOCKS.map(([x, y, w, h], index) => (
              <rect key={index} x={x} y={y} width={w} height={h} rx="5" />
            ))}
          </g>
          <g className="sc-map__streets" aria-hidden="true">
            {STREETS_X.map(x => <line key={`x-${x}`} x1={x} y1="0" x2={x} y2="320" />)}
            {STREETS_Y.map(y => <line key={`y-${y}`} x1="0" y1={y} x2="760" y2={y} />)}
          </g>
          {plannedPoints.length > 1 ? (
            <polyline
              className="sc-map__planned"
              points={plannedPoints.map(([x, y]) => `${x},${y}`).join(' ')}
            />
          ) : null}
          {loggedPoints.length > 1 ? (
            <polyline
              className="sc-map__logged"
              points={loggedPoints.map(([x, y]) => `${x},${y}`).join(' ')}
            />
          ) : null}
          {loggedEntries.map((entry, index) => {
            const [x, y] = NODES[index]
            return (
              <circle key={entry.key} className={cx('sc-map__dot', entry.freeRun && 'is-free')} cx={x} cy={y} r="6">
                <title>{`${fmt(entry.date, { day: 'numeric', month: 'short' })} — ${entry.title}: ${entryLine(entry)}`}</title>
              </circle>
            )
          })}
          {upcoming.map((session, index) => {
            const point = plannedPoints[loggedEntries.length > 0 ? index + 1 : index]
            if (!point) return null
            return (
              <circle key={session.date} className="sc-map__dot sc-map__dot--planned" cx={point[0]} cy={point[1]} r="5.5">
                <title>{`${fmt(session.date, { day: 'numeric', month: 'short' })} — planned: ${session.title}`}</title>
              </circle>
            )
          })}
          {loggedEntries.length > 0 ? (
            <g className="sc-map__start" aria-hidden="true">
              <circle cx={NODES[0][0]} cy={NODES[0][1]} r="11" />
              <text x={NODES[0][0] + 16} y={NODES[0][1] - 10}>START</text>
            </g>
          ) : null}
          {loggedEntries.length === 0 && upcoming.length === 0 ? (
            <text className="sc-map__emptytext" x="380" y="170" textAnchor="middle">
              {runs.loading ? 'READING THE MAP…' : 'NO ROUTE DRAWN YET'}
            </text>
          ) : null}
        </svg>
        <dl className="sc-mapstats">
          <div><dt>Distance</dt><dd>{formatKm(totalDistanceM)}</dd></div>
          <div><dt>Time</dt><dd>{totalDurationS > 0 ? formatDuration(totalDurationS) : '—'}</dd></div>
          <div><dt>Avg pace</dt><dd>{formatPaceShort(avgPace)}</dd></div>
          <div><dt>Runs on file</dt><dd>{runs.history.length}</dd></div>
        </dl>
      </section>

      <div className="sc-layout sc-layout--getaway">
        <section className="sc-dossier" aria-labelledby="sc-plan-title">
          <header className="sc-dossier__head">
            <div>
              <p className="sc-typelabel">Planned route · weeks &amp; drop points</p>
              <h2 id="sc-plan-title">{runs.active ? runs.planName : 'No getaway on file'}</h2>
            </div>
            {runs.active ? <span className="sc-count">WK {activeWeek}/{runs.totalWeeks}</span> : null}
          </header>

          {runs.loading ? (
            <p className="sc-quiet">Checking the glovebox for a plan…</p>
          ) : runs.active ? (
            <>
              <div className="sc-planbar">
                <div className="sc-progress" role="progressbar" aria-label="Plan progress" aria-valuemin={0} aria-valuemax={runs.total} aria-valuenow={runs.done}>
                  <i style={{ width: `${runs.pct}%` }} />
                </div>
                <p className="sc-quiet sc-quiet--tight">
                  {runs.done} of {runs.total} sessions banked
                  {runs.raceDate && runs.daysToRace !== null
                    ? ` · ${runs.daysToRace > 0 ? `${plural(runs.daysToRace, 'day')} to race day` : runs.daysToRace === 0 ? 'race day is today' : 'race day has passed'}`
                    : ''}
                </p>
              </div>
              <div className="sc-pager" role="group" aria-label="Choose plan week">
                <button
                  type="button"
                  className="sc-btn sc-btn--ghost sc-btn--sm"
                  onClick={() => setWeekChoice(activeWeek - 1)}
                  disabled={activeWeek <= 1}
                >
                  ← Prev week
                </button>
                <button
                  type="button"
                  className="sc-btn sc-btn--ghost sc-btn--sm"
                  onClick={() => setWeekChoice(null)}
                  disabled={activeWeek === runs.currentWeek}
                >
                  This week
                </button>
                <button
                  type="button"
                  className="sc-btn sc-btn--ghost sc-btn--sm"
                  onClick={() => setWeekChoice(activeWeek + 1)}
                  disabled={activeWeek >= runs.totalWeeks}
                >
                  Next week →
                </button>
                <button type="button" className="sc-btn sc-btn--ghost sc-btn--sm" onClick={() => void runs.stop()}>
                  Abandon plan
                </button>
              </div>
              <p className="sc-typelabel sc-planweek">
                Week {activeWeek}{week ? ` · ${week.phase} · ${week.weeklyKm} km · ${week.focus}` : ''}
              </p>
              <ol className="sc-drops">
                {sessions.map(session => (
                  <GetawaySessionRow key={session.date} runs={runs} session={session} onLog={setLogSession} />
                ))}
              </ol>
            </>
          ) : (
            <div className="sc-empty">
              <p className="sc-typelabel">Nothing mapped</p>
              <p>Pick a prebuilt getaway below, or keep it loose with a free run. Every run you log draws the solid line on the map.</p>
              <div className="sc-actions">
                <button type="button" className="sc-btn sc-btn--ruby" onClick={() => setFreeOpen(true)}>Log a free run</button>
              </div>
            </div>
          )}
        </section>

        <aside className="sc-side">
          <section className="sc-card" aria-labelledby="sc-free-title">
            <div className="sc-card__rowhead">
              <h2 id="sc-free-title" className="sc-h2">Loose ends</h2>
              <button type="button" className="sc-btn sc-btn--ghost sc-btn--sm" onClick={() => setFreeOpen(true)}>Log a run</button>
            </div>
            {runs.freeRuns.length === 0 ? (
              <p className="sc-quiet">No free runs on the books.</p>
            ) : (
              <ul className="sc-freelist">
                {runs.freeRuns.map(run => (
                  <li key={run.ref} className="sc-freerun">
                    <span className="sc-freerun__date">{fmt(run.date, { day: 'numeric', month: 'short' })}</span>
                    <span className="sc-freerun__body">
                      <b>{entryLine(run)}</b>
                      <small>{run.notes ?? 'No notes on file.'}</small>
                    </span>
                    <span className="sc-freerun__actions">
                      <button
                        type="button"
                        className="sc-link"
                        onClick={() => setEditing(run)}
                        aria-label={`Edit free run on ${run.date}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="sc-link sc-link--danger"
                        onClick={() => void runs.deleteFreeRun(run)}
                        aria-label={`Delete free run on ${run.date}`}
                      >
                        Delete
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <section className="sc-plansection" aria-labelledby="sc-plans-title">
        <div className="sc-plansection__head">
          <div>
            <p className="sc-typelabel">Prebuilt getaways</p>
            <h2 id="sc-plans-title" className="sc-h2">Pick a route</h2>
          </div>
        </div>
        <ul className="sc-plans">
          {runs.catalogue.map(plan => {
            const isActive = runs.template?.id === plan.id
            return (
              <li key={plan.id} className={cx('sc-plan', isActive && 'is-on')}>
                <div className="sc-plan__body">
                  <p className="sc-typelabel">{plan.goal} · {plan.weeks} weeks · {plan.level}</p>
                  <b>{plan.name}</b>
                  <small>{plan.description}</small>
                </div>
                <button
                  type="button"
                  className={cx('sc-btn', isActive ? 'sc-btn--ghost' : 'sc-btn--ruby')}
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

      <RunLogDialog runs={runs} session={logSession} eyebrow="Getaway log" onClose={() => setLogSession(null)} />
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
