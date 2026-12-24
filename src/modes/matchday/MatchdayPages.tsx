import { useMemo, useState } from 'react'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
import type { FreeRun } from '../../lib/running'
import { CANONICAL_MUSCLES, muscleName, type CanonicalMuscle } from '../muscles'
import { useMode } from '../ModeContext'
import {
  entryLine, logLine, useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan,
  type DayNode, type ModeExercise, type ModeSlot, type RunPlan, type WeekPlan,
} from '../data'
import {
  BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, FreeRunDialog, RunLogDialog, StartPlanDialog,
} from '../ui'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { DOW_SHORT, addDays, cx, fmt, pad2, plural, stamp, weekStartOf } from '../format'
import { formatDuration, formatKm, formatPaceShort } from '../../features/running/stats'

// ─── Tactical helpers ────────────────────────────────────────────────────────

type LineKey = 'attack' | 'midfield' | 'defence' | 'bench'
const LINES: ReadonlyArray<{ key: LineKey; label: string; role: string; min: number }> = [
  { key: 'attack', label: 'Attack', role: 'Upper body', min: 2 },
  { key: 'midfield', label: 'Midfield', role: 'Core & back', min: 3 },
  { key: 'defence', label: 'Defence', role: 'Legs', min: 3 },
  { key: 'bench', label: 'Bench', role: 'Conditioning & mobility', min: 1 },
]

const ATTACK_MUSCLES = new Set(['shoulders', 'chest', 'triceps', 'biceps', 'forearms'])
const MIDFIELD_MUSCLES = new Set(['back', 'lats', 'traps', 'upper back', 'lower back', 'core', 'obliques'])
const DEFENCE_MUSCLES = new Set(['glutes', 'quads', 'hamstrings', 'calves', 'hip flexors', 'adductors'])

function lineFor(slot: ModeSlot): LineKey {
  const type = slot.exercise.exerciseType
  if (type === 'cardio' || type === 'flexibility') return 'bench'
  const primary = slot.exercise.muscles[0]
  if (primary) {
    if (ATTACK_MUSCLES.has(primary)) return 'attack'
    if (MIDFIELD_MUSCLES.has(primary)) return 'midfield'
    if (DEFENCE_MUSCLES.has(primary)) return 'defence'
    return 'bench'
  }
  if (type === 'upper_body') return 'attack'
  if (type === 'lower_body') return 'defence'
  if (type === 'core') return 'midfield'
  if (type === 'full_body') return 'midfield'
  return 'bench'
}

function resultFor(day: DayNode): { code: 'W' | 'D' | 'L' | 'BYE'; label: string } {
  if (day.slots.length === 0) return { code: 'BYE', label: 'Rest-day bye' }
  const done = day.slots.filter(slot => slot.done).length
  const pct = done / day.slots.length
  if (day.complete || pct === 1) return { code: 'W', label: 'Win' }
  if (pct >= 0.5) return { code: 'D', label: 'Draw' }
  return { code: 'L', label: 'Trailing' }
}

function ScoreBug({ done, total, status }: { done: number; total: number; status: string }) {
  return (
    <div className="mt-scorebug" role="group" aria-label={`Score: you ${done}, the plan ${total - done}. ${status}`}>
      <span className="mt-scorebug__team mt-scorebug__team--home">You</span>
      <span className="mt-scorebug__score">
        <b>{done}</b>
        <i aria-hidden="true">:</i>
        <b>{total - done}</b>
      </span>
      <span className="mt-scorebug__team">The Plan</span>
      <span className="mt-scorebug__state">{status}</span>
    </div>
  )
}

function PlayerToken({ slot, plan, onOpen, compact = false }: {
  slot: ModeSlot; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void; compact?: boolean
}) {
  const busy = plan.isBusy(slot.id)
  return (
    <div className={cx('mt-token', slot.done && 'is-done', compact && 'mt-token--compact')}>
      <button
        type="button"
        role="checkbox"
        aria-checked={slot.done}
        aria-label={`${slot.exercise.name}: ${slot.sets} sets of ${slot.reps}. ${slot.done ? 'Done — tap to reopen' : 'Mark complete'}`}
        className="mt-token__toggle"
        onClick={() => plan.toggle(slot)}
        disabled={busy}
      >
        <span className="mt-token__num" aria-hidden="true">{pad2(slot.position + 1)}</span>
        <span className="mt-token__name">{slot.exercise.name}</span>
        <span className="mt-token__dose">{slot.sets} × {slot.reps}</span>
        <span className="mt-token__check" aria-hidden="true">{slot.done ? '✓' : ''}</span>
      </button>
      <span className="mt-token__tools">
        <button
          type="button"
          className="mt-token__info"
          onClick={() => onOpen(slot.exercise)}
          aria-label={`Open scouting report for ${slot.exercise.name}`}
        >
          i
        </button>
        <button
          type="button"
          className="mt-token__info mt-token__info--rm"
          onClick={() => void plan.remove(slot)}
          disabled={busy}
          aria-label={`Remove ${slot.exercise.name} from today`}
          title="Sub off (you can undo)"
        >
          ×
        </button>
      </span>
    </div>
  )
}

function DayControls({ day, plan, onBuild }: { day: DayNode; plan: WeekPlan; onBuild: (date: string) => void }) {
  const has = day.slots.length > 0
  return (
    <div className="mt-actions">
      <button type="button" className="mt-btn" onClick={() => onBuild(day.date)}>
        {has ? 'Add to squad' : 'Name a line-up'}
      </button>
      {has ? (
        <>
          <button
            type="button"
            className="mt-btn mt-btn--ghost"
            onClick={() => plan.setComplete(day.date, !day.complete)}
            disabled={plan.completing}
          >
            {day.complete ? 'Reopen fixture' : 'Declare full time'}
          </button>
          <button
            type="button"
            className="mt-btn mt-btn--ghost"
            onClick={() => void plan.wipe(day.date)}
            disabled={plan.clearing}
          >
            Clear the day
          </button>
        </>
      ) : null}
    </div>
  )
}

// ─── Today: Matchday ─────────────────────────────────────────────────────────

export function MatchdayTodayPage() {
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
  const fullTime = total > 0 && (day.complete || done === total)
  const pending = plan.week.isPending && total === 0
  const byLine = useMemo(() => {
    const map: Record<LineKey, ModeSlot[]> = { attack: [], midfield: [], defence: [], bench: [] }
    for (const slot of day.slots) map[lineFor(slot)].push(slot)
    return map
  }, [day.slots])

  const status = pending ? 'Team news pending' : total === 0
    ? 'Rest day'
    : fullTime
      ? 'Full time'
      : done > 0 ? 'In play' : 'Kick-off'

  const run = runs.todays
  const runDone = run ? runs.isDone(run.date) : false

  const lede = pending
    ? 'Waiting for the team sheet from the dressing room.'
    : total === 0
      ? `No fixture today, ${firstName}. Rest-day bye — recover, hydrate, come back sharper.`
      : fullTime
        ? `Full time, ${firstName}. ${done} of ${plural(total, 'session')} in the net. Job done.`
        : `${done} of ${plural(total, 'session')} completed. ${total - done} still to play, ${firstName}.`

  return (
    <article className="mt-page" aria-labelledby="mt-today-title">
      <header className="mt-hero">
        <div className="mt-hero__lower">
          <p className="mt-kicker">Matchday · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="mt-today-title" className="mt-title">Matchday</h1>
        </div>
        <div className="mt-hero__bug">
          <ScoreBug done={done} total={total} status={status} />
          <p className="mt-lede">{lede}</p>
        </div>
      </header>

      {plan.week.isError ? (
        <p className="mt-alert" role="alert">
          {plan.week.error}{' '}
          <button type="button" className="mt-link" onClick={() => void plan.week.refetch()}>Try again</button>
        </p>
      ) : null}

      <div className="mt-layout">
        <section className="mt-pitchcard" aria-labelledby="mt-sheet-title">
          <header className="mt-pitchcard__head">
            <div>
              <p className="mt-eyebrow">Official team sheet · {fmt(today, { weekday: 'long' })}</p>
              <h2 id="mt-sheet-title" className="mt-h2">
                {total === 0 ? 'No XI named' : `${total} in the squad`}
              </h2>
            </div>
            <span className="mt-formation">{total === 0 ? '4-3-3' : `XI · ${done}/${total}`}</span>
          </header>

          <div className="mt-pitch" role="group" aria-label="Tactical pitch: exercises by muscle group">
            <span className="mt-pitch__halfway" aria-hidden="true" />
            <span className="mt-pitch__circle" aria-hidden="true" />
            <span className="mt-pitch__box mt-pitch__box--top" aria-hidden="true" />
            <span className="mt-pitch__box mt-pitch__box--bottom" aria-hidden="true" />

            {pending ? (
              <div className="mt-pitch__status" role="status">
                <span className="mt-pin" aria-hidden="true" />
                <p>Reading the team sheet…</p>
              </div>
            ) : (
              LINES.map(line => {
                const slots = byLine[line.key]
                const gaps = Math.max(0, line.min - slots.length)
                return (
                  <div key={line.key} className={cx('mt-line', `mt-line--${line.key}`)}>
                    <div className="mt-line__label">
                      <b>{line.label}</b>
                      <small>{line.role}</small>
                    </div>
                    <div className="mt-line__slots">
                      {slots.length === 0 && total === 0 ? (
                        Array.from({ length: line.min }, (_, index) => (
                          <span key={index} className="mt-gap" aria-hidden="true"><i>+</i></span>
                        ))
                      ) : (
                        <>
                          {slots.map(slot => (
                            <PlayerToken key={slot.id} slot={slot} plan={plan} onOpen={setDetail} />
                          ))}
                          {Array.from({ length: gaps }, (_, index) => (
                            <span key={`gap-${index}`} className="mt-gap" aria-hidden="true"><i>+</i></span>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {!pending && total === 0 ? (
            <div className="mt-empty">
              <p className="mt-eyebrow">No fixture on the board</p>
              <p>Nothing scheduled today. Name a line-up and the gaffer will pick your squad from the exercise library.</p>
            </div>
          ) : null}

          {fullTime ? (
            <div className="mt-fulltime" role="status">
              <span className="mt-fulltime__flag">Full time</span>
              <span className="mt-fulltime__score">{done} – {total - done}</span>
              <span className="mt-fulltime__note">
                {day.complete ? `Signed off ${stamp(today)}` : 'Every session ticked off'}
              </span>
            </div>
          ) : null}

          <DayControls day={day} plan={plan} onBuild={setBuilder} />
          {plan.week.isPending && total === 0 ? <p className="mt-quiet" role="status">Reading the team sheet…</p> : null}
        </section>

        <aside className="mt-side">
          <section className="mt-panel" aria-labelledby="mt-commentary-title">
            <p className="mt-eyebrow">Commentary box</p>
            <h2 id="mt-commentary-title" className="mt-h2">Today’s fixture</h2>
            {runs.loading ? (
              <p className="mt-quiet">Checking the tunnel…</p>
            ) : run ? (
              <>
                <p className="mt-panel__lead">{run.title}</p>
                <p className="mt-quiet">
                  {runDone ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}
                </p>
                <button
                  type="button"
                  className="mt-btn mt-btn--amber"
                  onClick={() => setLogSession(run)}
                  aria-label={`${runDone ? 'Edit run log' : 'Log run'} for ${run.title}`}
                >
                  {runDone ? 'Edit the match log' : 'Log the run'}
                </button>
              </>
            ) : (
              <p className="mt-quiet">
                {!runs.active
                  ? 'No running plan in the squad. Pick a training block in Commentary, or log a one-off run.'
                  : runs.upcoming
                    ? `Quiet day. Next up: ${runs.upcoming.title} on ${fmt(runs.upcoming.date, { weekday: 'long', day: 'numeric', month: 'short' })}.`
                    : 'Every scheduled session is logged. Enjoy the recovery day.'}
              </p>
            )}
          </section>

          <section className="mt-panel" aria-labelledby="mt-table-title">
            <p className="mt-eyebrow">Season so far</p>
            <h2 id="mt-table-title" className="mt-h2">The form table</h2>
            <dl className="mt-form">
              <div><dt>This week</dt><dd>{activity.thisWeek}</dd></div>
              <div><dt>Streak (days)</dt><dd>{activity.streak}</dd></div>
              <div><dt>Six months</dt><dd>{activity.total}</dd></div>
            </dl>
            <div className="mt-formbar" role="img" aria-label={`${activity.days.filter(d => d.count > 0).length} active days in the last six months`}>
              {activity.days.map(item => (
                <i key={item.date} className={cx(item.count > 0 && 'is-on', item.count > 1 && 'is-hot')} />
              ))}
            </div>
            <p className="mt-fine">Days with any ticked exercise or logged run count as matches played.</p>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Match commentary" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── Fixtures: the week ──────────────────────────────────────────────────────

function FixtureCard({ day, selected, today, onSelect }: {
  day: DayNode; selected: boolean; today: string; onSelect: () => void
}) {
  const total = day.slots.length
  const done = day.slots.filter(slot => slot.done).length
  const result = resultFor(day)
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${fmt(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${result.label}, ${done} of ${total} sessions complete`}
      className={cx('mt-fixture', selected && 'is-selected', `mt-fixture--${result.code.toLowerCase()}`)}
      onClick={onSelect}
    >
      <span className="mt-fixture__top">
        <span className="mt-fixture__day">{fmt(day.date, { weekday: 'short' })}</span>
        <span className={cx('mt-fixture__badge', `is-${result.code.toLowerCase()}`)}>{result.code}</span>
      </span>
      <span className="mt-fixture__date">{fmt(day.date, { day: 'numeric', month: 'short' })}</span>
      <span className="mt-fixture__opponent">
        {total === 0 ? 'Rest-day bye' : day.slots[0].exercise.name}
      </span>
      <span className="mt-fixture__bar" aria-hidden="true">
        <i style={{ width: total === 0 ? '0%' : `${Math.round((done / total) * 100)}%` }} />
      </span>
      <span className="mt-fixture__meta">
        {total === 0 ? 'No fixture' : `${done}/${total} sessions`}
        {day.date === today ? ' · Today' : ''}
      </span>
    </button>
  )
}

export function MatchdayFixturesPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const day = plan.days.find(item => item.date === selected) ?? plan.days[0]
  const results = plan.days.map(resultFor)
  const wins = results.filter(item => item.code === 'W').length
  const draws = results.filter(item => item.code === 'D').length
  const losses = results.filter(item => item.code === 'L').length
  const byes = results.filter(item => item.code === 'BYE').length
  const done = day.slots.filter(slot => slot.done).length
  const dayResult = resultFor(day)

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
    <article className="mt-page" aria-labelledby="mt-fixtures-title">
      <header className="mt-hero mt-hero--plain">
        <div className="mt-hero__lower">
          <p className="mt-kicker">Fixtures · week of {fmt(plan.weekStart, { day: 'numeric', month: 'short' })}</p>
          <h1 id="mt-fixtures-title" className="mt-title">Fixtures</h1>
        </div>
        <div className="mt-hero__bug">
          <p className="mt-lede">
            Seven fixtures, one week. Completed days are wins, half-finished days are draws, and empty days are rest-day byes.
          </p>
          <div className="mt-record" aria-label={`Week record: ${wins} wins, ${draws} draws, ${losses} trailing, ${byes} byes`}>
            <span className="mt-record__item is-w"><b>{wins}</b> W</span>
            <span className="mt-record__item is-d"><b>{draws}</b> D</span>
            <span className="mt-record__item is-l"><b>{losses}</b> L</span>
            <span className="mt-record__item is-b"><b>{byes}</b> Bye</span>
          </div>
        </div>
      </header>

      <div className="mt-pager" role="group" aria-label="Choose week">
        <button type="button" className="mt-btn mt-btn--ghost" onClick={() => moveWeek(-7)}>← Previous week</button>
        <button type="button" className="mt-btn mt-btn--ghost" onClick={goToday} disabled={plan.weekStart === weekStartOf(today)}>This week</button>
        <button type="button" className="mt-btn mt-btn--ghost" onClick={() => moveWeek(7)}>Next week →</button>
        <button type="button" className="mt-btn" onClick={() => setWeekBuilder(true)}>Build week</button>
      </div>

      {plan.week.isError ? (
        <p className="mt-alert" role="alert">
          {plan.week.error}{' '}
          <button type="button" className="mt-link" onClick={() => void plan.week.refetch()}>Try again</button>
        </p>
      ) : (
        <>
          <section aria-label="This week's fixtures">
            <div className="mt-fixtures">
              {plan.days.map(item => (
                <FixtureCard
                  key={item.date}
                  day={item}
                  selected={item.date === day.date}
                  today={today}
                  onSelect={() => setSelected(item.date)}
                />
              ))}
            </div>
            {plan.week.isPending && plan.days.every(item => item.slots.length === 0) ? (
              <p className="mt-quiet" role="status">Fetching the fixture list…</p>
            ) : null}
          </section>

          <section className="mt-matchreport" aria-labelledby="mt-fixture-detail">
            <header className="mt-matchreport__head">
              <div>
                <p className="mt-eyebrow">Match report · {stamp(day.date)}</p>
                <h2 id="mt-fixture-detail" className="mt-h2">
                  {fmt(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}
                </h2>
              </div>
              <div className="mt-matchreport__badge">
                <span className={cx('mt-fixture__badge', `is-${dayResult.code.toLowerCase()}`)}>{dayResult.code}</span>
                <small>{day.slots.length === 0 ? 'REST-DAY BYE' : dayResult.label.toUpperCase()}</small>
              </div>
            </header>

            {plan.week.isPending && day.slots.length === 0 ? (
              <p className="mt-quiet" role="status">Fetching the team sheet…</p>
            ) : day.slots.length === 0 ? (
              <div className="mt-empty">
                <p className="mt-eyebrow">No fixture</p>
                <p>Nothing named for this day. Leave it as a rest-day bye, or call up a line-up from the library.</p>
              </div>
            ) : (
              <ul className="mt-reportlist">
                {day.slots.map(slot => (
                  <li key={slot.id} className={cx('mt-reportrow', slot.done && 'is-done')}>
                    <PlayerToken slot={slot} plan={plan} onOpen={setDetail} compact />
                    <span className="mt-reportrow__line">{LINES.find(line => line.key === lineFor(slot))?.label}</span>
                  </li>
                ))}
              </ul>
            )}

            {day.slots.length > 0 && (day.complete || dayResult.code === 'W') ? (
              <div className="mt-fulltime mt-fulltime--inline" role="status">
                <span className="mt-fulltime__flag">Full time</span>
                <span className="mt-fulltime__note">{done} of {day.slots.length} sessions banked</span>
              </div>
            ) : null}

            <DayControls day={day} plan={plan} onBuild={setBuilder} />
          </section>
        </>
      )}

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Transfer Room: library ──────────────────────────────────────────────────

export function MatchdayTransfersPage() {
  const library = useLibraryBrowser(9)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  return (
    <article className="mt-page" aria-labelledby="mt-transfers-title">
      <header className="mt-hero mt-hero--plain">
        <div className="mt-hero__lower">
          <p className="mt-kicker">Transfer Room · scouting network</p>
          <h1 id="mt-transfers-title" className="mt-title">Transfer Room</h1>
        </div>
        <div className="mt-hero__bug">
          <p className="mt-lede">
            {library.list.isPending
              ? 'Scouts are filing their reports…'
              : `${plural(library.total, 'prospect')} on the scouting board. Star the ones you want in your squad every week.`}
          </p>
        </div>
      </header>

      <div className="mt-scoutbar">
        <label className="mt-field">
          <span>Search the shortlist</span>
          <input
            type="search"
            value={library.query}
            onChange={event => library.setQuery(event.target.value)}
            placeholder="squat, press, hamstrings…"
          />
        </label>
        <label className="mt-field mt-field--select">
          <span>Position (muscle)</span>
          <select value={library.muscle} onChange={event => library.setMuscle(event.target.value as CanonicalMuscle | '')}>
            <option value="">Any position</option>
            {CANONICAL_MUSCLES.map(muscle => (
              <option key={muscle} value={muscle}>{muscleName(muscle)}</option>
            ))}
          </select>
        </label>
        <div className="mt-filters" role="group" aria-label="Filter prospects by exercise type">
          <button type="button" aria-pressed={library.type === ''} className={cx('mt-filter', library.type === '' && 'is-active')} onClick={() => library.setType('')}>
            All
          </button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={library.type === value}
              className={cx('mt-filter', library.type === value && 'is-active')}
              onClick={() => library.setType(value)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={library.favouritesOnly}
            className={cx('mt-filter mt-filter--star', library.favouritesOnly && 'is-active')}
            onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}
          >
            ★ My shortlist
          </button>
        </div>
      </div>

      <p className="mt-resultline" aria-live="polite">
        {library.list.isPending
          ? 'Loading the scouting board…'
          : library.total === 0
            ? 'No prospects match that brief.'
            : `Prospects ${library.rangeStart}–${library.rangeEnd} of ${library.total}`}
        {library.filtered ? (
          <>
            {' · '}
            <button type="button" className="mt-link" onClick={library.clear}>Clear filters</button>
          </>
        ) : null}
      </p>

      {library.list.isError ? (
        <p className="mt-alert" role="alert">
          {library.list.error}{' '}
          <button type="button" className="mt-link" onClick={() => void library.list.refetch()}>Try again</button>
        </p>
      ) : library.list.isPending ? (
        <ul className="mt-scouts" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <li key={index} className="mt-scout mt-scout--skeleton" />)}
        </ul>
      ) : library.items.length === 0 ? (
        <div className="mt-empty mt-empty--block">
          <p className="mt-eyebrow">Empty shortlist</p>
          <p>No prospects match the current brief. Try a different position or clear the filters.</p>
          {library.filtered ? <button type="button" className="mt-btn" onClick={library.clear}>Clear filters</button> : null}
        </div>
      ) : (
        <ul className="mt-scouts">
          {library.items.map(exercise => (
            <li key={exercise.id} className={cx('mt-scout', exercise.isFavourite && 'is-starred')}>
              <div className="mt-scout__band">
                <span>{exercise.typeLabel}</span>
                <span>No. {String(exercise.id).padStart(4, '0')}</span>
              </div>
              <button
                type="button"
                className="mt-scout__main"
                onClick={() => setDetail(exercise)}
                aria-label={`Open scouting report for ${exercise.name}`}
              >
                <span className="mt-scout__pos">
                  {exercise.muscleAreas.length > 0
                    ? exercise.muscleAreas.slice(0, 3).map(muscleName).join(' · ')
                    : 'Position unknown'}
                </span>
                <strong className="mt-scout__name">{exercise.name}</strong>
                <span className="mt-scout__desc">{exercise.description || 'Scouts have not filed notes yet.'}</span>
                <span className="mt-scout__dose">Standard session · {exercise.defaultSets} × {exercise.defaultReps}</span>
              </button>
              <div className="mt-scout__foot">
                <button
                  type="button"
                  className={cx('mt-star', exercise.isFavourite && 'is-on')}
                  aria-pressed={exercise.isFavourite}
                  aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} your shortlist`}
                  onClick={() => library.favourite(exercise)}
                >
                  {exercise.isFavourite ? '★ Shortlisted' : '☆ Shortlist'}
                </button>
                <button type="button" className="mt-link" onClick={() => setDetail(exercise)}>Scout report →</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {library.totalPages > 1 ? (
        <div className="mt-pager mt-pager--center" role="group" aria-label="Scouting board pages">
          <button type="button" className="mt-btn mt-btn--ghost" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>← Previous</button>
          <span className="mt-pagenum">Page {library.page} / {library.totalPages}</span>
          <button type="button" className="mt-btn mt-btn--ghost" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next →</button>
        </div>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Commentary: running ─────────────────────────────────────────────────────

interface CopyLine {
  id: string
  minute: string
  text: string
  tone: 'goal' | 'info' | 'whistle'
}

function buildCommentary(runs: RunPlan, today: string): CopyLine[] {
  const lines: CopyLine[] = []
  const recent = runs.history.slice(0, 6)
  recent.forEach((entry, index) => {
    lines.push({
      id: `log-${entry.key}`,
      minute: `${fmt(entry.date, { day: 'numeric', month: 'short' }).toUpperCase()}`,
      text: `${entry.title} on the board — ${entryLine(entry)}.${index === 0 ? ' The crowd is on its feet.' : ''}`,
      tone: 'goal',
    })
  })
  if (runs.active) {
    const race = runs.daysToRace === null
      ? ''
      : runs.daysToRace > 0
        ? `, ${plural(runs.daysToRace, 'day')} until race day.`
        : runs.daysToRace === 0 ? '. Race day is today.' : '.'
    lines.push({
      id: 'plan-state',
      minute: `WK ${runs.currentWeek}`,
      text: `${runs.planName}: ${runs.done} of ${runs.total} sessions logged (${runs.pct}%)${race}`,
      tone: 'info',
    })
    const next = runs.sessions.find(session => !session.isRest && session.date >= today && !runs.isDone(session.date))
    if (next) {
      lines.push({
        id: `next-${next.date}`,
        minute: fmt(next.date, { day: 'numeric', month: 'short' }).toUpperCase(),
        text: `Next up: ${next.title}. Target — ${sessionTargets(next)}.`,
        tone: 'whistle',
      })
    }
  }
  if (runs.freeRuns.length > 0) {
    const latest = runs.freeRuns[0]
    lines.push({
      id: `free-${latest.ref}`,
      minute: fmt(latest.date, { day: 'numeric', month: 'short' }).toUpperCase(),
      text: `Unattached run logged${latest.notes ? `: “${latest.notes}”` : ` — ${entryLine(latest)}`}.`,
      tone: 'info',
    })
  }
  return lines
}

function CommentarySession({ runs, session, onLog }: {
  runs: RunPlan; session: ModeRunSession; onLog: (session: ModeRunSession) => void
}) {
  const done = runs.isDone(session.date)
  return (
    <li className={cx('mt-fixture-row', done && 'is-done', session.isRest && 'is-rest')}>
      <span className="mt-fixture-row__day">{DOW_SHORT[session.dayOfWeek - 1]}</span>
      <span className="mt-fixture-row__main">
        <b>{session.title}</b>
        <small>
          {session.isRest
            ? 'Rest day — no session scheduled'
            : done ? `Logged · ${logLine(runs, session.date)}` : sessionTargets(session)}
        </small>
      </span>
      {session.isRest ? (
        <span className="mt-fixture-row__tag">REST</span>
      ) : (
        <button
          type="button"
          className="mt-btn mt-btn--ghost mt-btn--sm"
          onClick={() => onLog(session)}
          aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}
        >
          {done ? 'Edit log' : 'Log run'}
        </button>
      )}
    </li>
  )
}

function runningCopy(runs: RunPlan, today: string): string {
  const latest = runs.history[0]
  if (latest) {
    const parts = [
      `${latest.title} ${entryLine(latest)}`,
      runs.active ? `${runs.planName}, ${runs.pct}% banked` : null,
      runs.upcoming ? `next up ${runs.upcoming.title}` : null,
      `in the commentary box with ${fmt(today, { day: 'numeric', month: 'short' })}`,
    ].filter(Boolean)
    return parts.join('  ///  ')
  }
  if (runs.active) {
    return `${runs.planName} — ${runs.done} of ${runs.total} sessions logged, ${runs.pct}% complete${runs.upcoming ? `  ///  next up ${runs.upcoming.title}` : ''}`
  }
  return 'No copy yet  ///  log a run or start a training block to fill the commentary box  ///  the crowd is waiting'
}

export function MatchdayCommentaryPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [freeOpen, setFreeOpen] = useState(false)
  const [editing, setEditing] = useState<FreeRun | null>(null)
  const [starting, setStarting] = useState<string | null>(null)
  const [weekChoice, setWeekChoice] = useState<number | null>(null)

  const totalWeeks = Math.max(1, runs.totalWeeks)
  const activeWeek = Math.min(Math.max(1, weekChoice ?? runs.currentWeek), totalWeeks)
  const sessions = runs.active ? runs.sessionsForWeek(activeWeek) : []
  const week = runs.active ? runs.weekInfo(activeWeek) : null
  const lines = useMemo(() => buildCommentary(runs, today), [runs, today])
  const copy = runningCopy(runs, today)
  const totalDistanceM = runs.history.reduce((sum, entry) => sum + (entry.distanceM ?? 0), 0)
  const totalDurationS = runs.history.reduce((sum, entry) => sum + (entry.durationS ?? 0), 0)
  const avgPace = totalDistanceM > 0 && totalDurationS > 0 ? Math.round(totalDurationS / (totalDistanceM / 1000)) : null

  const lede = runs.loading
    ? 'Tuning in to the commentary box…'
    : runs.active
      ? `${runs.planName} · week ${runs.currentWeek} of ${runs.totalWeeks} · ${runs.done} of ${runs.total} sessions logged (${runs.pct}%).`
      : 'No training block on the teamsheet. Start one below or log a one-off run to get the commentary going.'

  return (
    <article className="mt-page" aria-labelledby="mt-commentary-page-title">
      <header className="mt-hero mt-hero--plain">
        <div className="mt-hero__lower">
          <p className="mt-kicker">Commentary · live from the track</p>
          <h1 id="mt-commentary-page-title" className="mt-title">Commentary</h1>
        </div>
        <div className="mt-hero__bug">
          <p className="mt-lede">{lede}</p>
        </div>
      </header>

      <div className="mt-ticker" aria-hidden="true">
        <div className="mt-ticker__track">
          <span>{copy}</span>
          <span>{copy}</span>
        </div>
      </div>

      {runs.error ? (
        <p className="mt-alert" role="alert">
          {runs.error}{' '}
          <button type="button" className="mt-link" onClick={() => void runs.refetch()}>Try again</button>
        </p>
      ) : null}

      <div className="mt-layout mt-layout--commentary">
        <section className="mt-panel mt-panel--scorecard" aria-labelledby="mt-run-score-title">
          <header className="mt-panel__head">
            <div>
              <p className="mt-eyebrow">Scoreboard · running</p>
              <h2 id="mt-run-score-title" className="mt-h2">{runs.active ? runs.planName : 'No plan in play'}</h2>
            </div>
            <button type="button" className="mt-btn mt-btn--amber" onClick={() => setFreeOpen(true)}>Log a run</button>
          </header>

          {runs.loading ? (
            <p className="mt-quiet" role="status">Reading the scoreboard…</p>
          ) : runs.active ? (
            <>
              <div className="mt-scoreline">
                <span><b>{runs.done}</b> sessions logged</span>
                <span><b>{runs.pct}%</b> complete</span>
                <span><b>{runs.total - runs.done}</b> to play</span>
              </div>
              <div className="mt-runbar" role="progressbar" aria-label="Plan progress" aria-valuemin={0} aria-valuemax={runs.total} aria-valuenow={runs.done}>
                <i style={{ width: `${runs.pct}%` }} />
              </div>
              <p className="mt-quiet">
                {runs.raceDate && runs.daysToRace !== null
                  ? runs.daysToRace > 0
                    ? `${plural(runs.daysToRace, 'day')} until race day, ${fmt(runs.raceDate, { day: 'numeric', month: 'long', year: 'numeric' })}.`
                    : runs.daysToRace === 0
                      ? 'Race day is today. Go get it.'
                      : `Race day was ${fmt(runs.raceDate, { day: 'numeric', month: 'long', year: 'numeric' })}.`
                  : 'Every session counts towards the final whistle.'}
              </p>

              <div className="mt-weeks" role="group" aria-label="Choose plan week">
                <button type="button" className="mt-btn mt-btn--ghost mt-btn--sm" onClick={() => setWeekChoice(activeWeek - 1)} disabled={activeWeek <= 1}>← Prev</button>
                <button type="button" className="mt-btn mt-btn--ghost mt-btn--sm" onClick={() => setWeekChoice(null)} disabled={activeWeek === runs.currentWeek}>This week</button>
                <button type="button" className="mt-btn mt-btn--ghost mt-btn--sm" onClick={() => setWeekChoice(activeWeek + 1)} disabled={activeWeek >= totalWeeks}>Next →</button>
                <button type="button" className="mt-btn mt-btn--ghost mt-btn--sm" onClick={() => void runs.stop()}>Abandon plan</button>
              </div>
              <p className="mt-eyebrow mt-weeklabel">
                Week {activeWeek}{week ? ` · ${week.phase} · ${week.weeklyKm} km target` : ''}
              </p>
              <ul className="mt-fixture-list">
                {sessions.map(session => (
                  <CommentarySession key={session.date} runs={runs} session={session} onLog={setLogSession} />
                ))}
              </ul>
            </>
          ) : (
            <div className="mt-empty">
              <p className="mt-eyebrow">Kick-off awaits</p>
              <p>No training block active. Choose a plan below and the commentary team will follow every session, or log a one-off run.</p>
              <div className="mt-actions">
                <button type="button" className="mt-btn mt-btn--amber" onClick={() => setFreeOpen(true)}>Log a free run</button>
              </div>
            </div>
          )}
        </section>

        <aside className="mt-side">
          <section className="mt-panel" aria-labelledby="mt-copy-title">
            <p className="mt-eyebrow">Live copy</p>
            <h2 id="mt-copy-title" className="mt-h2">The commentary feed</h2>
            {runs.loading ? (
              <p className="mt-quiet">Waiting for the feed…</p>
            ) : lines.length === 0 ? (
              <p className="mt-quiet">The commentary box is quiet. Log a run and the first line will be written for you.</p>
            ) : (
              <ol className="mt-copy" aria-live="polite">
                {lines.map(line => (
                  <li key={line.id} className={cx('mt-copy__item', `is-${line.tone}`)}>
                    <span className="mt-copy__min">{line.minute}</span>
                    <p>{line.text}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="mt-panel" aria-labelledby="mt-stats-title">
            <p className="mt-eyebrow">Match stats</p>
            <h2 id="mt-stats-title" className="mt-h2">Numbers on the board</h2>
            <dl className="mt-runstats">
              <div><dt>Distance</dt><dd>{formatKm(totalDistanceM)}</dd></div>
              <div><dt>Time</dt><dd>{totalDurationS > 0 ? formatDuration(totalDurationS) : '—'}</dd></div>
              <div><dt>Avg pace</dt><dd>{formatPaceShort(avgPace)}</dd></div>
              <div><dt>Logged</dt><dd>{runs.history.length}</dd></div>
            </dl>
          </section>

          <section className="mt-panel" aria-labelledby="mt-freeruns-title">
            <div className="mt-panel__head">
              <div>
                <p className="mt-eyebrow">Off the cuff</p>
                <h2 id="mt-freeruns-title" className="mt-h2">Free runs</h2>
              </div>
              <button type="button" className="mt-btn mt-btn--ghost mt-btn--sm" onClick={() => setFreeOpen(true)}>Add</button>
            </div>
            {runs.freeRuns.length === 0 ? (
              <p className="mt-quiet">No free runs logged yet.</p>
            ) : (
              <ul className="mt-freelist">
                {runs.freeRuns.map(run => (
                  <li key={run.ref} className="mt-freerun">
                    <span className="mt-freerun__date">{fmt(run.date, { day: 'numeric', month: 'short' })}</span>
                    <span className="mt-freerun__body">
                      <b>{entryLine(run)}</b>
                      <small>{run.notes ?? 'No notes filed.'}</small>
                    </span>
                    <span className="mt-freerun__tools">
                      <button type="button" className="mt-link" onClick={() => setEditing(run)} aria-label={`Edit free run on ${run.date}`}>Edit</button>
                      <button type="button" className="mt-link mt-link--danger" onClick={() => void runs.deleteFreeRun(run)} aria-label={`Delete free run on ${run.date}`}>Delete</button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <section className="mt-plans" aria-labelledby="mt-plans-title">
        <div className="mt-plans__head">
          <div>
            <p className="mt-eyebrow">Training blocks</p>
            <h2 id="mt-plans-title" className="mt-h2">Pick a season</h2>
          </div>
        </div>
        <ul className="mt-planlist">
          {runs.catalogue.map(plan => {
            const isActive = runs.template?.id === plan.id
            return (
              <li key={plan.id} className={cx('mt-plan', isActive && 'is-on')}>
                <div className="mt-plan__body">
                  <p className="mt-eyebrow">{plan.goal} · {plan.weeks} weeks · {plan.level}</p>
                  <b>{plan.name}</b>
                  <small>{plan.description}</small>
                </div>
                <button
                  type="button"
                  className={cx('mt-btn', isActive ? 'mt-btn--ghost' : 'mt-btn--amber')}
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

      <RunLogDialog runs={runs} session={logSession} eyebrow="Match commentary" onClose={() => setLogSession(null)} />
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
