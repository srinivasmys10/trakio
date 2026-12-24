import { useId, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS, type ExerciseType } from '../../types'
import { useMode } from '../ModeContext'
import {
  useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan,
  type DayNode, type ModeExercise, type RunPlan, type WeekPlan, logLine,
} from '../data'
import {
  BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, RunLogDialog, RunningPanel,
} from '../ui'
import { CANONICAL_MUSCLES, muscleName } from '../muscles'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { modePath } from '../registry'
import { DOW_SHORT, addDays, cx, fmt, pad2, plural, weekStartOf, weekdayLong } from '../format'
import {
  areaPath, campDayStats, campProfile, campWeekTotals, formatMetres, gearKind, GEAR_LABELS, linePath,
  type CampDayLike, type GearKind,
} from './model'

// ─── Shared pieces ──────────────────────────────────────────────────────────

function CampProfileSvg({ days, highlightIndex }: {
  days: readonly CampDayLike[]
  highlightIndex?: number
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const width = 760
  const height = 240
  const points = campProfile(days, width, height)
  const planned = points.map(point => ({ x: point.x, y: point.yPlanned }))
  const reached = points.map(point => ({ x: point.x, y: point.yReached }))
  const baseline = height - 16
  if (points.length === 0) return null

  return (
    <svg className="cp-profile" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Weekly ridge profile of planned and climbed elevation">
      <defs>
        <linearGradient id={`cp-peak-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--cp-ice)" stopOpacity="0.72" />
          <stop offset="100%" stopColor="var(--cp-ice)" stopOpacity="0.06" />
        </linearGradient>
        <linearGradient id={`cp-gain-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--cp-orange)" stopOpacity="0.32" />
          <stop offset="100%" stopColor="var(--cp-orange)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[64, 112, 160, 208].map(y => (
        <line key={y} x1="18" x2={width - 18} y1={y} y2={y} className="cp-profile__contour" />
      ))}
      <path d={areaPath(planned, baseline)} fill={`url(#cp-peak-${uid})`} />
      <path d={linePath(planned)} className="cp-profile__planned" />
      <path d={areaPath(reached, baseline)} fill={`url(#cp-gain-${uid})`} />
      <path d={linePath(reached)} className="cp-profile__reached" />
      {points.map((point, index) => (
        <g key={point.stats.index}>
          {highlightIndex === index ? (
            <line x1={point.x} x2={point.x} y1={38} y2={baseline} className="cp-profile__cursor" />
          ) : null}
          <circle cx={point.x} cy={point.yPlanned} r="4" className="cp-profile__dot cp-profile__dot--planned" />
          <circle cx={point.x} cy={point.yReached} r={highlightIndex === index ? 6 : 4} className="cp-profile__dot cp-profile__dot--reached" />
          <text x={point.x} y={236} textAnchor="middle" className={cx('cp-profile__day', highlightIndex === index && 'is-active')}>
            {DOW_SHORT[index]}
          </text>
        </g>
      ))}
    </svg>
  )
}

function CampSlotList({ day, plan, onOpen }: {
  day: DayNode
  plan: WeekPlan
  onOpen: (exercise: ModeExercise) => void
}) {
  if (plan.week.isError) {
    return (
      <div className="cp-state cp-state--error" role="alert">
        <p>{plan.week.error}</p>
        <button type="button" className="cp-btn cp-btn--quiet" onClick={() => plan.week.refetch()}>Try again</button>
      </div>
    )
  }
  if (plan.week.isPending && day.slots.length === 0) {
    return <p className="cp-state" role="status">Reading the route book…</p>
  }
  if (day.slots.length === 0) {
    return (
      <div className="cp-state cp-state--empty">
        <span className="cp-state__mark" aria-hidden="true">△</span>
        <p><b>Open snowfield.</b> Nothing is pitched for {weekdayLong(day.date)} yet.</p>
      </div>
    )
  }
  return (
    <ol className="cp-pitches">
      {day.slots.map((slot, index) => {
        const busy = plan.isBusy(slot.id)
        const primary = slot.exercise.muscleAreas[0]
        return (
          <li key={slot.id} className={cx('cp-pitch', slot.done && 'is-done')}>
            <span className="cp-pitch__rail" aria-hidden="true">
              <i />
            </span>
            <span className="cp-pitch__no" aria-hidden="true">{pad2(index + 1)}</span>
            <button type="button" className="cp-pitch__name" onClick={() => onOpen(slot.exercise)}>
              <b>{slot.exercise.name}</b>
              <small>
                {slot.sets} × {slot.reps} · {slot.exercise.typeLabel}
                {primary ? ` · ${muscleName(primary)}` : ''}
              </small>
            </button>
            <button
              type="button"
              role="checkbox"
              aria-checked={slot.done}
              aria-label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
              className="cp-flag"
              onClick={() => plan.toggle(slot)}
              disabled={busy}
              title={slot.done ? 'Lower the flag (not done)' : 'Plant the flag (done)'}
            >
              <span className="cp-flag__cloth" aria-hidden="true" />
              <span className="cp-flag__pole" aria-hidden="true" />
              <span className="cp-sr-only">{slot.done ? 'Done' : 'Pending'}</span>
            </button>
            <button
              type="button"
              className="cp-remove"
              aria-label={`Remove ${slot.exercise.name} from ${weekdayLong(day.date)}`}
              title="Remove (Undo available)"
              onClick={() => void plan.remove(slot)}
              disabled={busy}
            >
              ✕
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function CampDayActions({ day, plan, onBuild }: {
  day: DayNode
  plan: WeekPlan
  onBuild: (date: string) => void
}) {
  return (
    <div className="cp-actions">
      <button type="button" className="cp-btn cp-btn--primary" onClick={() => onBuild(day.date)} disabled={plan.saving}>
        {day.slots.length ? 'Add a pitch' : 'Build this camp'}
      </button>
      {day.slots.length > 0 ? (
        <>
          <button
            type="button"
            className="cp-btn cp-btn--quiet"
            onClick={() => plan.setComplete(day.date, !day.complete)}
            disabled={plan.saving}
          >
            {day.complete ? 'Reopen camp' : 'Flag all done'}
          </button>
          <button type="button" className="cp-btn cp-btn--danger" onClick={() => void plan.wipe(day.date)} disabled={plan.saving}>
            Clear camp
          </button>
        </>
      ) : null}
    </div>
  )
}

function RunNote({ runs, onLog }: { runs: RunPlan; onLog: (session: ModeRunSession) => void }) {
  const run = runs.todays
  const done = run ? runs.isDone(run.date) : false
  return (
    <section className="cp-panel cp-run-note" aria-labelledby="cp-run-note-title">
      <header className="cp-panel__head">
        <div>
          <p className="cp-kicker">Valley log</p>
          <h2 id="cp-run-note-title" className="cp-h2">Today’s descent</h2>
        </div>
        <Link to={modePath('camp', 'running')} className="cp-textlink">The Valley →</Link>
      </header>
      {runs.loading ? (
        <p className="cp-muted">Checking the valley trail…</p>
      ) : run ? (
        <>
          <p className="cp-run-note__title">{run.title}</p>
          <p className="cp-run-note__line">{done ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}</p>
          <button type="button" className="cp-btn cp-btn--primary" onClick={() => onLog(run)}>
            {done ? 'Edit run log' : 'Log this run'}
          </button>
        </>
      ) : (
        <>
          <p className="cp-run-note__line">
            {runs.error ? runs.error : !runs.active
              ? 'No running plan yet. Any run you log still counts toward the climb.'
              : runs.upcoming
                ? `Next up: ${runs.upcoming.title} on ${weekdayLong(runs.upcoming.date)}.`
                : 'Plan complete. The valley is yours.'}
          </p>
          {!runs.active ? <Link to={modePath('camp', 'running')} className="cp-btn cp-btn--quiet">Choose a route</Link> : null}
        </>
      )}
    </section>
  )
}

// ─── Today: Base Camp ───────────────────────────────────────────────────────

export function CampTodayPage() {
  const { today, firstName } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const todayIndex = Math.max(0, plan.days.findIndex(day => day.date === today))
  const day = plan.days[todayIndex] ?? plan.days[0]
  const stats = campDayStats(day, todayIndex)
  const totals = campWeekTotals(plan.days)

  return (
    <article className="cp-screen" aria-labelledby="cp-today-title">
      <header className="cp-hero">
        <div className="cp-hero__copy">
          <p className="cp-kicker">Base Camp · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="cp-today-title" className="cp-display">Climb well,<br /><em>{firstName}.</em></h1>
          <p className="cp-lede">
            {stats.hasPlan
              ? `${stats.name}: ${stats.doneSlots} of ${stats.totalSlots} pitches flagged, ${formatMetres(stats.doneSets * 120)} gained today.`
              : 'A clear day at base camp. Build a route, or rest and let the mountain settle.'}
          </p>
        </div>
        <dl className="cp-hud">
          <div>
            <dt>Camp ASL</dt>
            <dd>{stats.hasPlan ? formatMetres(stats.altitude) : '—'}</dd>
          </div>
          <div>
            <dt>Climbed</dt>
            <dd>{formatMetres(stats.reached > 0 ? stats.reached : 0)}</dd>
          </div>
          <div>
            <dt>Summits</dt>
            <dd>{totals.summits}<span>/7</span></dd>
          </div>
          <div>
            <dt>Streak</dt>
            <dd>{activity.streak}<span> days</span></dd>
          </div>
        </dl>
      </header>

      <section className="cp-panorama" aria-label="This week's elevation profile">
        <div className="cp-panorama__head">
          <span className="cp-panorama__label">Week ridge · planned vs climbed</span>
          <span className="cp-key"><i className="cp-key__planned" /> Planned ridge</span>
          <span className="cp-key"><i className="cp-key__reached" /> Climbed</span>
        </div>
        <CampProfileSvg days={plan.days} highlightIndex={todayIndex} />
      </section>

      <div className="cp-grid">
        <section className="cp-panel cp-panel--route" aria-labelledby="cp-route-title">
          <header className="cp-panel__head">
            <div>
              <p className="cp-kicker">{stats.name} · {stats.plannedSets} planned sets</p>
              <h2 id="cp-route-title" className="cp-h2">Today’s pitches</h2>
            </div>
            <span className="cp-progress" aria-label={`${stats.pct}% of today's pitches done`}>{stats.pct}%</span>
          </header>
          <div className="cp-bar" role="progressbar" aria-label="Today's route progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.pct}>
            <i style={{ width: `${stats.pct}%` }} />
          </div>
          <CampSlotList day={day} plan={plan} onOpen={setDetail} />
          <CampDayActions day={day} plan={plan} onBuild={setBuilder} />
        </section>

        <aside className="cp-side">
          <RunNote runs={runs} onLog={setLogSession} />
          <section className="cp-panel cp-ledger" aria-labelledby="cp-ledger-title">
            <header className="cp-panel__head">
              <div>
                <p className="cp-kicker">Field notes</p>
                <h2 id="cp-ledger-title" className="cp-h2">On the mountain</h2>
              </div>
            </header>
            <dl className="cp-facts">
              <div><dt>Week gain</dt><dd>{formatMetres(totals.gained)}</dd></div>
              <div><dt>Week planned</dt><dd>{formatMetres(totals.plannedGain)}</dd></div>
              <div><dt>Active this week</dt><dd>{activity.thisWeek} {plural(activity.thisWeek, 'day')}</dd></div>
              <div><dt>Six-month base</dt><dd>{activity.total} {plural(activity.total, 'day')}</dd></div>
            </dl>
            <div className="cp-tally" role="img" aria-label={`${totals.summits} completed days this week`}>
              {plan.days.map((item, index) => {
                const dayStats = campDayStats(item, index)
                return (
                  <span
                    key={item.date}
                    className={cx('cp-tally__day', dayStats.complete && dayStats.hasPlan && 'is-summit', item.date === today && 'is-today')}
                    title={`${weekdayLong(item.date)} · ${dayStats.hasPlan ? `${dayStats.name} ${formatMetres(dayStats.altitude)}` : 'rest'}`}
                  >
                    <i aria-hidden="true" />
                    {DOW_SHORT[index].slice(0, 1)}
                  </span>
                )
              })}
            </div>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Valley log" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── Week: The Ascent ───────────────────────────────────────────────────────

export function CampWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selected, setSelected] = useState(today)
  const plan = useWeekPlan(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const selectedIndex = Math.max(0, plan.days.findIndex(day => day.date === selected))
  const selectedDay = plan.days[selectedIndex] ?? plan.days[0]
  const totals = campWeekTotals(plan.days)
  const fallbackAlt = campDayStats({ slots: [], complete: false }, 0).reached

  const moveWeek = (delta: number) => {
    const nextStart = addDays(plan.weekStart, delta)
    const next = addDays(nextStart, selectedIndex)
    setStart(nextStart)
    setSelected(next)
  }

  return (
    <article className="cp-screen" aria-labelledby="cp-week-title">
      <header className="cp-hero cp-hero--row">
        <div className="cp-hero__copy">
          <p className="cp-kicker">Week of {fmt(plan.weekStart, { day: 'numeric', month: 'long' })}</p>
          <h1 id="cp-week-title" className="cp-display cp-display--md">The <em>Ascent</em></h1>
          <p className="cp-lede">Seven camps, one ridge. Pick a camp to inspect its pitches and flags.</p>
        </div>
        <div className="cp-week-tools">
          <div className="cp-pager" role="group" aria-label="Choose week">
            <button type="button" className="cp-btn cp-btn--quiet" onClick={() => moveWeek(-7)}>← Prev</button>
            <button type="button" className="cp-btn cp-btn--quiet" onClick={() => { setStart(weekStartOf(today)); setSelected(today) }}>Now</button>
            <button type="button" className="cp-btn cp-btn--quiet" onClick={() => moveWeek(7)}>Next →</button>
          </div>
          <button type="button" className="cp-btn cp-btn--primary" onClick={() => setWeekBuilder(true)}>Build week</button>
        </div>
      </header>

      <section className="cp-panorama cp-panorama--compact" aria-label="Weekly elevation profile">
        <div className="cp-panorama__head">
          <span className="cp-panorama__label">The ridge · week {fmt(plan.weekStart, { day: 'numeric', month: 'short' })}</span>
          <span className="cp-key"><i className="cp-key__planned" /> Planned</span>
          <span className="cp-key"><i className="cp-key__reached" /> Climbed</span>
          <span className="cp-panorama__gain">{formatMetres(totals.gained)} / {formatMetres(totals.plannedGain)}</span>
        </div>
        <CampProfileSvg days={plan.days} highlightIndex={selectedIndex} />
      </section>

      <div className="cp-ascent-layout">
        <section className="cp-panel cp-stack" aria-labelledby="cp-stack-title">
          <header className="cp-panel__head">
            <div>
              <p className="cp-kicker">Camp stack</p>
              <h2 id="cp-stack-title" className="cp-h2">Seven terraces</h2>
            </div>
            <span className="cp-muted">{totals.summits} {plural(totals.summits, 'summit')}</span>
          </header>
          <ol className="cp-camps">
            {plan.days.map((day, index) => {
              const stats = campDayStats(day, index)
              const isSelected = day.date === selectedDay.date
              return (
                <li key={day.date}>
                  <button
                    type="button"
                    className={cx('cp-camp', isSelected && 'is-selected', stats.complete && stats.hasPlan && 'is-complete', day.date === today && 'is-today')}
                    aria-pressed={isSelected}
                    onClick={() => setSelected(day.date)}
                    style={{ '--camp-step': index } as CSSProperties}
                  >
                    <span className="cp-camp__no" aria-hidden="true">{pad2(index + 1)}</span>
                    <span className="cp-camp__body">
                      <b>{DOW_SHORT[index]} <span>· {stats.name}</span></b>
                      <small>
                        {stats.hasPlan
                          ? `${stats.doneSlots}/${stats.totalSlots} pitches · ${stats.doneSets}/${stats.plannedSets} sets`
                          : 'Open snowfield / rest'}
                      </small>
                      <span className="cp-camp__bar" aria-hidden="true"><i style={{ width: `${stats.pct}%` }} /></span>
                    </span>
                    <span className="cp-camp__meta">
                      <b>{stats.hasPlan ? formatMetres(stats.altitude) : 'REST'}</b>
                      <small>{stats.complete && stats.hasPlan ? 'Summit ✓' : stats.hasPlan ? `${stats.pct}%` : ''}</small>
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </section>

        <section className="cp-panel cp-camp-detail" aria-labelledby="cp-detail-title">
          <header className="cp-panel__head">
            <div>
              <p className="cp-kicker">
                Camp {pad2(selectedIndex + 1)} · {fmt(selectedDay.date, { weekday: 'long', day: 'numeric', month: 'long' })}
              </p>
              <h2 id="cp-detail-title" className="cp-h2">{campDayStats(selectedDay, selectedIndex).name}</h2>
            </div>
            {selectedDay.date === today ? <span className="cp-badge">Today</span> : null}
          </header>
          <dl className="cp-mini-facts">
            <div><dt>ASL</dt><dd>{campDayStats(selectedDay, selectedIndex).hasPlan ? formatMetres(campDayStats(selectedDay, selectedIndex).altitude) : '—'}</dd></div>
            <div><dt>Planned</dt><dd>{plural(campDayStats(selectedDay, selectedIndex).plannedSets, 'set')}</dd></div>
            <div><dt>Climbed</dt><dd>{formatMetres(Math.max(0, campDayStats(selectedDay, selectedIndex).reached - fallbackAlt))}</dd></div>
          </dl>
          <CampSlotList day={selectedDay} plan={plan} onOpen={setDetail} />
          <CampDayActions day={selectedDay} plan={plan} onBuild={setBuilder} />
        </section>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Library: The Outfitter ─────────────────────────────────────────────────

function GearGlyph({ kind }: { kind: GearKind }) {
  return (
    <svg className="cp-gear__glyph" viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind === 'rope' ? (
        <>
          <circle cx="29" cy="29" r="16" />
          <circle cx="29" cy="29" r="7" />
          <path d="M44 34c5 4 6 11 2 16M48 45c4 0 7 2 8 6" />
        </>
      ) : kind === 'boot' ? (
        <>
          <path d="M20 12h17v24l15 8v8H17V32l3-5Z" />
          <path d="M18 46h36M27 19h8M27 26h8" />
        </>
      ) : kind === 'axe' ? (
        <>
          <path d="m18 52 28-40" />
          <path d="M39 10c6 1 11 4 13 9l-8 3-1-7Z" />
          <path d="m18 52-4 2" />
        </>
      ) : kind === 'pack' ? (
        <>
          <rect x="18" y="16" width="28" height="36" rx="8" />
          <path d="M22 27h20M22 36h20M25 16v-4h14v4M14 30h4M46 30h4" />
        </>
      ) : kind === 'flask' ? (
        <>
          <path d="M26 8h12v8l5 7v28a5 5 0 0 1-5 5H26a5 5 0 0 1-5-5V23l5-7Z" />
          <path d="M22 30h20M28 8V5h8v3" />
        </>
      ) : kind === 'compass' ? (
        <>
          <circle cx="32" cy="32" r="23" />
          <path d="m23 42 7-18 11 8-12 10Z" />
          <circle cx="32" cy="32" r="2.5" />
        </>
      ) : kind === 'shell' ? (
        <>
          <path d="M22 13 12 25l7 7 5-5v24h16V27l5 5 7-7-10-12-6 5h-8Z" />
          <path d="M32 13v38M24 34h16" />
        </>
      ) : (
        <>
          <path d="M17 27c0-5 7-8 15-8s15 3 15 8v20c0 5-7 8-15 8s-15-3-15-8Z" />
          <path d="M26 17v-5M32 16v-5M38 17v-5M25 34c4 3 10 3 14 0" />
        </>
      )}
    </svg>
  )
}

const TYPE_INDEX: Record<ExerciseType, number> = {
  upper_body: 0, lower_body: 1, core: 2, cardio: 3, full_body: 4, flexibility: 5, other: 6,
}

export function CampLibraryPage() {
  const library = useLibraryBrowser(12)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  return (
    <article className="cp-screen" aria-labelledby="cp-library-title">
      <header className="cp-hero cp-hero--row">
        <div className="cp-hero__copy">
          <p className="cp-kicker">The Outfitter · kit catalogue</p>
          <h1 id="cp-library-title" className="cp-display cp-display--md">Pack the <em>right kit.</em></h1>
          <p className="cp-lede">Every movement filed like a piece of mountain equipment. Pick what the route calls for.</p>
        </div>
        <div className="cp-library-count">
          <b>{library.list.isPending ? '…' : library.total}</b>
          <span>{library.filtered ? 'matching items' : 'exercises catalogued'}</span>
        </div>
      </header>

      <div className="cp-toolbar">
        <label className="cp-search">
          <span className="cp-sr-only">Search exercises</span>
          <span className="cp-search__icon" aria-hidden="true">⌕</span>
          <input
            type="search"
            value={library.query}
            onChange={event => library.setQuery(event.target.value)}
            placeholder="Search the outfitter…"
          />
        </label>
        <label className="cp-select">
          <span>Muscle</span>
          <select value={library.muscle} onChange={event => library.setMuscle(event.target.value as typeof library.muscle)}>
            <option value="">All muscles</option>
            {CANONICAL_MUSCLES.map(muscle => <option key={muscle} value={muscle}>{muscleName(muscle)}</option>)}
          </select>
        </label>
        <div className="cp-chips" role="group" aria-label="Filter by exercise type">
          <button type="button" className={cx('cp-chip', library.type === '' && 'is-on')} aria-pressed={library.type === ''} onClick={() => library.setType('')}>All</button>
          {EXERCISE_TYPES.map((value, index) => (
            <button
              key={value}
              type="button"
              className={cx('cp-chip', library.type === value && 'is-on')}
              aria-pressed={library.type === value}
              onClick={() => library.setType(value)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
              <span className="cp-chip__n" aria-hidden="true">{String(TYPE_INDEX[value] ?? index + 1).padStart(2, '0')}</span>
            </button>
          ))}
          <button type="button" className={cx('cp-chip', library.favouritesOnly && 'is-on')} aria-pressed={library.favouritesOnly} onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}>★ Favourites</button>
          {library.filtered ? <button type="button" className="cp-chip cp-chip--clear" onClick={library.clear}>Clear filters</button> : null}
        </div>
      </div>

      {library.list.isError ? (
        <div className="cp-state cp-state--error" role="alert">
          <p>{library.list.error}</p>
          <button type="button" className="cp-btn cp-btn--quiet" onClick={() => library.list.refetch()}>Try again</button>
        </div>
      ) : library.list.isPending ? (
        <p className="cp-state" role="status">Unpacking the kit room…</p>
      ) : library.items.length === 0 ? (
        <div className="cp-state cp-state--empty">
          <p><b>No kit matches.</b> Try a broader search or clear the filters.</p>
          {library.filtered ? <button type="button" className="cp-btn cp-btn--quiet" onClick={library.clear}>Clear filters</button> : null}
        </div>
      ) : (
        <ul className="cp-gear-grid">
          {library.items.map(exercise => {
            const kind = gearKind(exercise)
            const primary = exercise.muscleAreas[0]
            return (
              <li key={exercise.id} className={cx('cp-gear', `cp-gear--${kind}`)}>
                <button type="button" className="cp-gear__main" onClick={() => setDetail(exercise)}>
                  <span className="cp-gear__art">
                    <GearGlyph kind={kind} />
                    <span className="cp-gear__kind">{GEAR_LABELS[kind]}</span>
                  </span>
                  <span className="cp-gear__body">
                    <b>{exercise.name}</b>
                    <small>{exercise.typeLabel}{primary ? ` · ${muscleName(primary)}` : ''}</small>
                    <span className="cp-gear__dose">{exercise.defaultSets} × {exercise.defaultReps}</span>
                  </span>
                </button>
                <button
                  type="button"
                  className={cx('cp-star', exercise.isFavourite && 'is-on')}
                  aria-pressed={exercise.isFavourite}
                  aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                  onClick={() => library.favourite(exercise)}
                >
                  ★
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {library.totalPages > 1 ? (
        <nav className="cp-pager cp-pager--pages" aria-label="Outfitter pages">
          <button type="button" className="cp-btn cp-btn--quiet" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>← Prev</button>
          <span className="cp-pagenum">Page {library.page} of {library.totalPages}</span>
          <button type="button" className="cp-btn cp-btn--quiet" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next →</button>
        </nav>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Running: The Valley ────────────────────────────────────────────────────

function ValleyTrail({ sessions, runs, today }: { sessions: ModeRunSession[]; runs: RunPlan; today: string }) {
  const width = 720
  const height = 190
  const padX = 38
  const baseline = height - 38
  const km = sessions.map(session => session.km ?? 0)
  const maxKm = Math.max(1, ...km)
  const points = sessions.map((session, index) => {
    const x = sessions.length === 1 ? width / 2 : padX + (index / Math.max(1, sessions.length - 1)) * (width - padX * 2)
    const value = km[index] ?? 0
    const y = baseline - (value / maxKm) * (height - 90)
    return { x, y, session, km: value }
  })
  const line = points.map(point => ({ x: point.x, y: point.y }))

  return (
    <svg className="cp-trail" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Planned trail for the selected running week">
      <defs>
        <linearGradient id="cp-valley-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--cp-orange)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--cp-orange)" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d="M0 136 80 106l74 20 88-54 78 40 88-28 78 26 84-46 76 22 74-18v122H0Z" className="cp-trail__ridge" />
      <path d={areaPath(line, baseline)} fill="url(#cp-valley-fill)" />
      <path d={linePath(line)} className="cp-trail__path" />
      {points.map((point, index) => {
        const done = runs.isDone(point.session.date)
        return (
          <g key={point.session.date}>
            <line x1={point.x} x2={point.x} y1={point.y} y2={baseline} className="cp-trail__drop" />
            <circle cx={point.x} cy={point.y} r={done ? 7 : 5} className={cx('cp-trail__dot', done && 'is-done', point.session.date === today && 'is-today')} />
            <circle cx={point.x} cy={point.y} r="2" className="cp-trail__dot-core" />
            <text x={point.x} y={baseline + 20} textAnchor="middle" className="cp-trail__day">{DOW_SHORT[index]}</text>
            <text x={point.x} y={point.y - 12} textAnchor="middle" className="cp-trail__km">
              {point.session.isRest ? 'rest' : point.km ? `${point.km}k` : '—'}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function ActiveValley({ runs, today }: { runs: RunPlan; today: string }) {
  const [weekChoice, setWeekChoice] = useState<number | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const maxWeek = Math.max(1, runs.totalWeeks)
  const weekNum = Math.min(maxWeek, Math.max(1, weekChoice ?? runs.currentWeek))
  const sessions = runs.sessionsForWeek(weekNum)
  const week = runs.weekInfo(weekNum)
  const doneCount = sessions.filter(session => !session.isRest && runs.isDone(session.date)).length
  const plannedKm = Math.round(sessions.reduce((sum, session) => sum + (session.km ?? 0), 0) * 10) / 10
  const loggedKm = Math.round(sessions.reduce((sum, session) => {
    const log = runs.logFor(session.date)
    if (log?.distanceM) return sum + log.distanceM / 1000
    if (runs.isDone(session.date) && session.km) return sum + session.km
    return sum
  }, 0) * 10) / 10

  return (
    <section className="cp-valley" aria-labelledby="cp-valley-title">
      <header className="cp-valley__head">
        <div>
          <p className="cp-kicker">The Valley · {runs.planName}</p>
          <h2 id="cp-valley-title" className="cp-h2">
            Week {weekNum}{week ? ` · ${week.phase}` : ''}
          </h2>
        </div>
        <div className="cp-week-tools">
          <div className="cp-pager" role="group" aria-label="Choose plan week">
            <button type="button" className="cp-btn cp-btn--quiet" onClick={() => setWeekChoice(weekNum - 1)} disabled={weekNum <= 1}>← Prev</button>
            <button type="button" className="cp-btn cp-btn--quiet" onClick={() => setWeekChoice(null)} disabled={weekNum === runs.currentWeek}>Now</button>
            <button type="button" className="cp-btn cp-btn--quiet" onClick={() => setWeekChoice(weekNum + 1)} disabled={weekNum >= maxWeek}>Next →</button>
          </div>
          <button type="button" className="cp-btn cp-btn--danger" onClick={() => void runs.stop()}>Stop plan</button>
        </div>
      </header>

      <div className="cp-valley__grid">
        <div className="cp-panel cp-panel--trail">
          <div className="cp-panorama__head">
            <span className="cp-panorama__label">Week trail · {plannedKm} km planned · {loggedKm} km logged</span>
            <span className="cp-key"><i className="cp-key__reached" /> Logged session</span>
            <span className="cp-key"><i className="cp-key__planned" /> Planned route</span>
          </div>
          <ValleyTrail sessions={sessions} runs={runs} today={today} />
        </div>
        <aside className="cp-panel cp-valley__side">
          <p className="cp-kicker">Trail plan</p>
          <dl className="cp-mini-facts cp-mini-facts--two">
            <div><dt>Done</dt><dd>{doneCount}/{runs.sessionsForWeek(weekNum).filter(session => !session.isRest).length}</dd></div>
            <div><dt>Plan progress</dt><dd>{runs.pct}%</dd></div>
            <div><dt>Planned km</dt><dd>{plannedKm}</dd></div>
            <div><dt>Logged km</dt><dd>{loggedKm}</dd></div>
          </dl>
          {runs.daysToRace !== null ? (
            <p className="cp-muted">{runs.daysToRace > 0 ? `${runs.daysToRace} days to race day` : 'Race day has arrived.'}</p>
          ) : (
            <p className="cp-muted">Campaign progress across {runs.totalWeeks} {plural(runs.totalWeeks, 'week')}.</p>
          )}
        </aside>
      </div>

      <ol className="cp-sessions">
        {sessions.map(session => {
          const done = runs.isDone(session.date)
          return (
            <li key={session.date} className={cx('cp-session', done && 'is-done', session.isRest && 'is-rest', session.date === today && 'is-today')}>
              <span className="cp-session__date">
                <b>{DOW_SHORT[Math.max(0, session.dayOfWeek - 1)]}</b>
                <small>{fmt(session.date, { day: 'numeric', month: 'short' })}</small>
              </span>
              <span className="cp-session__body">
                <b>{session.title}</b>
                <small>{done ? `Logged · ${logLine(runs, session.date)}` : session.isRest ? 'Hut day · rest and refill' : sessionTargets(session)}</small>
              </span>
              {session.isRest ? (
                <span className="cp-session__rest">Rest</span>
              ) : (
                <button
                  type="button"
                  className="cp-btn cp-btn--small"
                  onClick={() => setLogSession(session)}
                  aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}
                >
                  {done ? 'Edit log' : 'Log run'}
                </button>
              )}
            </li>
          )
        })}
      </ol>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Valley log" onClose={() => setLogSession(null)} />
    </section>
  )
}

export function CampRunningPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  return (
    <article className="cp-screen" aria-labelledby="cp-valley-page-title">
      <header className="cp-hero cp-hero--row">
        <div className="cp-hero__copy">
          <p className="cp-kicker">The Valley · running</p>
          <h1 id="cp-valley-page-title" className="cp-display cp-display--md">Follow the <em>river.</em></h1>
          <p className="cp-lede">Every run draws a line through the valley. Log the session, or wander without a plan.</p>
        </div>
        <div className="cp-library-count">
          <b>{runs.history.length}</b>
          <span>{plural(runs.history.length, 'run')} in the valley log</span>
        </div>
      </header>

      {runs.error ? (
        <div className="cp-state cp-state--error" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="cp-btn cp-btn--quiet" onClick={() => void runs.refetch()}>Try again</button>
        </div>
      ) : null}

      {runs.loading ? (
        <p className="cp-state" role="status">Surveying the valley…</p>
      ) : runs.active ? (
        <ActiveValley runs={runs} today={today} />
      ) : (
        <section className="cp-valley-empty" aria-labelledby="cp-valley-empty-title">
          <span className="cp-valley-empty__mark" aria-hidden="true">⌇</span>
          <h2 id="cp-valley-empty-title" className="cp-h2">No route plotted yet</h2>
          <p className="cp-lede">Choose a prebuilt running plan below. The valley will map every week as a trail of distances.</p>
        </section>
      )}

      <RunningPanel runs={runs} showCatalogue={!runs.active} historyLimit={6} />
    </article>
  )
}
