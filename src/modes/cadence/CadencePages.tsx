import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS } from '../../types'
import { useMode } from '../ModeContext'
import {
  entryLine, useLibraryBrowser, useModeActivity, useRunPlan, useWeekPlan,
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
  formatKm, layoutNotes, motifFor, noteShape, noteTone, ribbonShape, soundedCount,
  type CadenceNoteLayout, type NoteShape,
} from './model'

// ─── Notation primitives ────────────────────────────────────────────────────

function NoteHead({ shape, filled }: { shape: NoteShape; filled: boolean }) {
  const fill = filled ? 'currentColor' : 'var(--cd-paper)'
  switch (shape) {
    case 'diamond':
      return <path d="M12 2.6 21.4 12 12 21.4 2.6 12Z" fill={fill} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    case 'square':
      return <rect x="4" y="4" width="16" height="16" rx="2" fill={fill} stroke="currentColor" strokeWidth="2" />
    case 'triangle':
      return <path d="M12 3 21.2 20H2.8Z" fill={fill} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    case 'cross':
      return <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z" fill={fill} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    case 'ring':
      return <><circle cx="12" cy="12" r="8" fill={fill} stroke="currentColor" strokeWidth="2" />{filled ? <circle cx="12" cy="12" r="3" fill="var(--cd-paper)" /> : null}</>
    default:
      return <ellipse cx="12" cy="12" rx="8.4" ry="6.1" transform="rotate(-18 12 12)" fill={fill} stroke="currentColor" strokeWidth="2" />
  }
}

function NoteGlyph({ shape, filled, className }: { shape: NoteShape; filled: boolean; className?: string }) {
  return (
    <svg className={cx('cd-glyph', className)} viewBox="0 0 24 24" aria-hidden="true">
      <NoteHead shape={shape} filled={filled} />
    </svg>
  )
}

function ScoreNote({ note, slot, plan, small = false, onSelect }: {
  note: CadenceNoteLayout
  slot: DayNode['slots'][number]
  plan: WeekPlan
  small?: boolean
  onSelect?: () => void
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={note.done}
      aria-label={`${slot.exercise.name}, ${note.done ? 'done' : 'pending'}, ${slot.sets} sets of ${slot.reps}. Toggle done.`}
      className={cx('cd-note', `cd-tone-${note.tone}`, note.done && 'is-done', small && 'cd-note--small', note.sets >= 3 && 'has-flag')}
      style={{ '--note-x': `${note.xPct}%`, '--note-y': `${note.yPct}%` } as CSSProperties}
      onClick={() => { onSelect?.(); plan.toggle(slot) }}
      disabled={plan.isBusy(slot.id)}
      title={`${slot.exercise.name} · ${note.done ? 'done' : 'pending'}`}
    >
      <span className="cd-note__stem" aria-hidden="true" />
      {note.sets >= 3 ? <span className="cd-note__flag" aria-hidden="true" /> : null}
      <NoteGlyph shape={note.shape} filled={note.done} />
    </button>
  )
}

function ClefMark() {
  return (
    <svg className="cd-clef" viewBox="0 0 34 72" aria-hidden="true">
      <path d="M17 66c-8 0-12-9-6-15 5-5 13-1 11 6-2 5-9 5-9-1 0-8 11-10 12-22 1-8-4-15-9-15-6 0-10 6-10 13 0 12 12 20 18 29" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="18" cy="58" r="3" fill="currentColor" />
    </svg>
  )
}

function CadenceActions({ day, plan, onBuild }: {
  day: DayNode
  plan: WeekPlan
  onBuild: (date: string) => void
}) {
  return (
    <div className="cd-actions">
      <button type="button" className="cd-btn cd-btn--accent" onClick={() => onBuild(day.date)} disabled={plan.saving}>
        {day.slots.length ? 'Add notes' : 'Build the bar'}
      </button>
      {day.slots.length > 0 ? (
        <>
          <button type="button" className="cd-btn cd-btn--quiet" onClick={() => plan.setComplete(day.date, !day.complete)} disabled={plan.saving}>
            {day.complete ? 'Reopen bar' : 'Sound all'}
          </button>
          <button type="button" className="cd-btn cd-btn--ghost" onClick={() => void plan.wipe(day.date)} disabled={plan.saving}>
            Clear bar
          </button>
        </>
      ) : null}
    </div>
  )
}

function CadenceLedger({ day, plan, onOpen }: {
  day: DayNode
  plan: WeekPlan
  onOpen: (exercise: ModeExercise) => void
}) {
  if (plan.week.isError) {
    return (
      <div className="cd-state cd-state--error" role="alert">
        <p>{plan.week.error}</p>
        <button type="button" className="cd-btn cd-btn--quiet" onClick={() => plan.week.refetch()}>Try again</button>
      </div>
    )
  }
  if (plan.week.isPending && day.slots.length === 0) {
    return <p className="cd-state" role="status">Setting the type…</p>
  }
  if (day.slots.length === 0) {
    return (
      <div className="cd-state cd-state--empty">
        <NoteGlyph shape="ring" filled={false} />
        <p><b>Silent bar.</b> Nothing is written for {weekdayLong(day.date)} yet.</p>
      </div>
    )
  }
  return (
    <ol className="cd-ledger">
      {day.slots.map((slot, index) => {
        const shape = noteShape(slot.exercise.exerciseType)
        const tone = noteTone(slot.exercise.exerciseType, slot.exercise.muscles)
        const busy = plan.isBusy(slot.id)
        const primary = slot.exercise.muscleAreas[0]
        return (
          <li key={slot.id} className={cx('cd-row', slot.done && 'is-done')}>
            <span className="cd-row__no" aria-hidden="true">{pad2(index + 1)}</span>
            <span className={cx('cd-row__glyph', `cd-tone-${tone}`)} aria-hidden="true">
              <NoteGlyph shape={shape} filled={slot.done} />
            </span>
            <button type="button" className="cd-row__name" onClick={() => onOpen(slot.exercise)}>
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
              className="cd-row__tick"
              onClick={() => plan.toggle(slot)}
              disabled={busy}
            >
              <span aria-hidden="true">{slot.done ? '●' : '○'}</span>
            </button>
            <button
              type="button"
              className="cd-row__remove"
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

function RunCoda({ runs, onLog }: { runs: RunPlan; onLog: (session: ModeRunSession) => void }) {
  const run = runs.todays
  const done = run ? runs.isDone(run.date) : false
  return (
    <section className="cd-panel cd-coda" aria-labelledby="cd-coda-title">
      <header className="cd-panel__head">
        <div>
          <p className="cd-kicker">Coda</p>
          <h2 id="cd-coda-title" className="cd-h2">Today’s movement</h2>
        </div>
        <Link to={modePath('cadence', 'running')} className="cd-textlink">Long Movement →</Link>
      </header>
      {runs.loading ? (
        <p className="cd-muted">Tuning the running track…</p>
      ) : run ? (
        <>
          <p className="cd-coda__title">{run.title}</p>
          <p className="cd-coda__line">{done ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}</p>
          <button type="button" className="cd-btn cd-btn--accent" onClick={() => onLog(run)}>
            {done ? 'Edit run log' : 'Log this run'}
          </button>
        </>
      ) : (
        <>
          <p className="cd-coda__line">
            {runs.error ? runs.error : !runs.active
              ? 'No running plan yet. Any free run still gets its own ribbon.'
              : runs.upcoming
                ? `Next up: ${runs.upcoming.title} on ${weekdayLong(runs.upcoming.date)}.`
                : 'Plan complete. Let the final chord ring.'}
          </p>
          {!runs.active ? <Link to={modePath('cadence', 'running')} className="cd-btn cd-btn--quiet">Choose a plan</Link> : null}
        </>
      )}
    </section>
  )
}

const TYPE_SHAPE_LEGEND = EXERCISE_TYPES.map(type => ({
  type,
  label: EXERCISE_TYPE_LABELS[type].label,
  shape: noteShape(type),
}))

// ─── Today: First Bar ───────────────────────────────────────────────────────

export function CadenceTodayPage() {
  const { today, firstName } = useMode()
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const day = plan.days.find(item => item.date === today) ?? plan.days[0]
  const notes = layoutNotes(day.slots)
  const done = soundedCount(day.slots)
  const total = day.slots.length
  const pct = total ? Math.round((done / total) * 100) : 0
  const signature = total > 0 ? `${done}/${total}` : '0/0'

  return (
    <article className="cd-screen" aria-labelledby="cd-today-title">
      <header className="cd-hero">
        <div>
          <p className="cd-kicker">First Bar · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="cd-today-title" className="cd-display">First <em>bar</em></h1>
          <p className="cd-lede">
            {firstName}’s day, written as a graphic measure. Filled noteheads are sounded; outlines are still waiting.
          </p>
        </div>
        <div className="cd-hero__meter" role="img" aria-label={`${done} of ${total} notes sounded`}>
          <span className="cd-hero__big">{done}<small>/{total}</small></span>
          <span className="cd-hero__label">notes sounded</span>
          <span className="cd-hero__bar"><i style={{ width: `${pct}%` }} /></span>
        </div>
      </header>

      <section className="cd-panel cd-score-card" aria-labelledby="cd-measure-title">
        <header className="cd-panel__head">
          <div>
            <p className="cd-kicker">Bar 01 · {weekdayLong(day.date)} · {plural(total, 'note')}</p>
            <h2 id="cd-measure-title" className="cd-h2">Today’s measure</h2>
          </div>
          <div className="cd-legend" aria-hidden="true">
            <span><NoteGlyph shape="round" filled /> done</span>
            <span><NoteGlyph shape="round" filled={false} /> pending</span>
          </div>
        </header>
        <div className="cd-measure">
          <span className="cd-measure__clef" aria-hidden="true"><ClefMark /></span>
          <span className="cd-measure__sig" aria-hidden="true">{signature}</span>
          <div className="cd-measure__field">
            {[73, 62, 51, 40, 29].map(top => (
              <span key={top} className="cd-measure__line" style={{ top: `${top}%` }} aria-hidden="true" />
            ))}
            {day.slots.length === 0 ? (
              <button type="button" className="cd-measure__empty" onClick={() => setBuilder(day.date)}>
                <span className="cd-measure__rest" aria-hidden="true">𝄽</span>
                <span>Open a silent bar — add notes</span>
              </button>
            ) : notes.map(note => {
              const slot = day.slots[note.index]
              return slot ? <ScoreNote key={note.slotId} note={note} slot={slot} plan={plan} /> : null
            })}
          </div>
        </div>
        {plan.week.isError ? (
          <p className="cd-error" role="alert">{plan.week.error} <button type="button" className="cd-textlink" onClick={() => plan.week.refetch()}>Retry</button></p>
        ) : null}
        <CadenceActions day={day} plan={plan} onBuild={setBuilder} />
      </section>

      <div className="cd-layout">
        <section className="cd-panel" aria-labelledby="cd-libretto-title">
          <header className="cd-panel__head">
            <div>
              <p className="cd-kicker">Libretto · plain reading</p>
              <h2 id="cd-libretto-title" className="cd-h2">What the bar says</h2>
            </div>
            <span className="cd-count">{done}/{total}</span>
          </header>
          <CadenceLedger day={day} plan={plan} onOpen={setDetail} />
        </section>

        <aside className="cd-side">
          <RunCoda runs={runs} onLog={setLogSession} />
          <section className="cd-panel cd-key-panel" aria-labelledby="cd-key-title">
            <header className="cd-panel__head">
              <div>
                <p className="cd-kicker">Reading key</p>
                <h2 id="cd-key-title" className="cd-h2">Shapes &amp; tones</h2>
              </div>
            </header>
            <ul className="cd-key-list">
              {TYPE_SHAPE_LEGEND.map(item => (
                <li key={item.type}>
                  <span className={`cd-tone-${noteTone(item.type, [])}`}><NoteGlyph shape={item.shape} filled /></span>
                  {item.label}
                </li>
              ))}
            </ul>
            <dl className="cd-facts">
              <div><dt>Streak</dt><dd>{activity.streak}<small> days</small></dd></div>
              <div><dt>Active this week</dt><dd>{activity.thisWeek}<small> days</small></dd></div>
            </dl>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Coda" onClose={() => setLogSession(null)} />
    </article>
  )
}

// ─── Week: The Score ────────────────────────────────────────────────────────

function dayOffset(start: string, date: string): number {
  const toUTC = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((toUTC(date) - toUTC(start)) / 86_400_000)
}

export function CadenceWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, dayOffset(weekStartOf(today), today)))
  const plan = useWeekPlan(start)
  const runs = useRunPlan(today)
  const activity = useModeActivity(today)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const activeDay = plan.days[Math.min(activeIndex, plan.days.length - 1)] ?? plan.days[0]
  const activeRuns = runs.history.filter(entry => entry.date === activeDay.date)
  const activeRibbon = ribbonShape(activeRuns)
  const activeDone = soundedCount(activeDay.slots)
  const activeTotal = activeDay.slots.length
  const activeRunText = activeRuns.length === 0
    ? 'No run ribbon on this day.'
    : activeRibbon
      ? `Run ribbon: ${formatKm(activeRibbon.km * 1000) || 'unmeasured'}, ${activeRuns.length} ${plural(activeRuns.length, 'run')}.`
      : `Run ribbon: ${activeRuns.length} ${plural(activeRuns.length, 'run')}, no measurable distance.`
  const captionText = [
    activeTotal === 0
      ? 'A silent bar, open for rest or building.'
      : `${activeDone} of ${activeTotal} notes sounded. ${activeDay.slots.map(slot => `${slot.exercise.name} (${slot.done ? 'done' : 'pending'}, ${slot.sets} × ${slot.reps})`).join('; ')}.`,
    activeRunText,
  ].join(' ')
  const weekEnd = addDays(plan.weekStart, 6)
  const weekRuns = runs.history.filter(entry => entry.date >= plan.weekStart && entry.date <= weekEnd)

  const moveWeek = (delta: number) => {
    setStart(addDays(plan.weekStart, delta))
  }

  return (
    <article className="cd-screen" aria-labelledby="cd-week-title">
      <header className="cd-hero cd-hero--row">
        <div>
          <p className="cd-kicker">The Score · week of {fmt(plan.weekStart, { day: 'numeric', month: 'long' })}</p>
          <h1 id="cd-week-title" className="cd-display cd-display--md">The <em>score</em></h1>
          <p className="cd-lede">Seven lanes of real training. Drag the playhead or use the arrow keys to read any day aloud.</p>
        </div>
        <div className="cd-week-tools">
          <div className="cd-pager" role="group" aria-label="Choose week">
            <button type="button" className="cd-btn cd-btn--quiet" onClick={() => moveWeek(-7)}>← Prev</button>
            <button
              type="button"
              className="cd-btn cd-btn--quiet"
              onClick={() => { setStart(weekStartOf(today)); setActiveIndex(Math.max(0, dayOffset(weekStartOf(today), today))) }}
            >
              Now
            </button>
            <button type="button" className="cd-btn cd-btn--quiet" onClick={() => moveWeek(7)}>Next →</button>
          </div>
          <button type="button" className="cd-btn cd-btn--accent" onClick={() => setWeekBuilder(true)}>Build week</button>
        </div>
      </header>

      <section className="cd-panel cd-score-card cd-score-card--week" aria-labelledby="cd-week-score-title">
        <header className="cd-panel__head">
          <div>
            <p className="cd-kicker">Full score · {fmt(plan.weekStart, { day: 'numeric', month: 'short' })} – {fmt(weekEnd, { day: 'numeric', month: 'short' })}</p>
            <h2 id="cd-week-score-title" className="cd-h2">Seven lanes</h2>
          </div>
          <div className="cd-legend" aria-hidden="true">
            <span><NoteGlyph shape="round" filled /> done</span>
            <span><NoteGlyph shape="round" filled={false} /> pending</span>
            <span><span className="cd-legend__ribbon" /> run</span>
          </div>
        </header>
        <div className="cd-score-scroll">
          <div className="cd-score">
            <div className="cd-score__lanes">
              {plan.days.map((day, dayIndex) => {
                const notes = layoutNotes(day.slots)
                const dayRuns = runs.history.filter(entry => entry.date === day.date)
                const ribbon = ribbonShape(dayRuns)
                const km = dayRuns.reduce((sum, entry) => sum + (entry.distanceM ?? 0), 0)
                const doneCount = soundedCount(day.slots)
                return (
                  <div
                    key={day.date}
                    className={cx('cd-lane', dayIndex === activeIndex && 'is-active', day.date === today && 'is-today', day.complete && day.slots.length > 0 && 'is-complete')}
                  >
                    <button
                      type="button"
                      className="cd-lane__head"
                      aria-pressed={dayIndex === activeIndex}
                      aria-label={`Focus ${weekdayLong(day.date)}: ${day.slots.length ? `${doneCount} of ${day.slots.length} notes sounded` : 'silent bar'}`}
                      onClick={() => setActiveIndex(dayIndex)}
                    >
                      <span>{DOW_SHORT[dayIndex]}</span>
                      <b>{day.date.slice(8, 10)}</b>
                      <small>{day.slots.length ? `${doneCount}/${day.slots.length}` : 'rest'}</small>
                    </button>
                    <div className="cd-lane__field">
                      {[73, 62, 51, 40, 29].map(top => (
                        <span key={top} className="cd-lane__line" style={{ top: `${top}%` }} aria-hidden="true" />
                      ))}
                      {notes.map(note => {
                        const slot = day.slots[note.index]
                        return slot ? (
                          <ScoreNote
                            key={note.slotId}
                            note={note}
                            slot={slot}
                            plan={plan}
                            small
                            onSelect={() => setActiveIndex(dayIndex)}
                          />
                        ) : null
                      })}
                      {ribbon ? (
                        <svg className="cd-ribbon" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
                          <path d={ribbon.path} strokeWidth={ribbon.strokeWidth} />
                        </svg>
                      ) : dayRuns.length > 0 ? (
                        <svg className="cd-ribbon" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
                          <line x1="6" y1="13" x2="58" y2="13" strokeWidth="2.5" />
                        </svg>
                      ) : null}
                    </div>
                    <span className="cd-lane__foot">
                      {dayRuns.length > 0 ? (formatKm(km) || `${dayRuns.length} run${dayRuns.length === 1 ? '' : 's'}`) : day.slots.length ? '' : 'silent'}
                    </span>
                  </div>
                )
              })}
              <div className="cd-playhead" style={{ left: `${((activeIndex + 0.5) / 7) * 100}%` }} aria-hidden="true">
                <span />
              </div>
            </div>
          </div>
        </div>

        <div className="cd-scrub-row">
          <label className="cd-scrubber">
            <span className="cd-kicker">Playhead</span>
            <input
              type="range"
              min={0}
              max={6}
              step={1}
              value={activeIndex}
              onChange={event => setActiveIndex(Number(event.target.value))}
              aria-label="Scrub playhead through the week"
              aria-valuetext={`${weekdayLong(activeDay.date)}: ${activeTotal === 0 ? 'silent bar' : `${activeDone} of ${activeTotal} notes sounded`}`}
            />
          </label>
          <span className="cd-playnum" aria-hidden="true">{pad2(activeIndex + 1)} <small>/ 07</small></span>
        </div>
        <div className="cd-caption" aria-live="polite">
          <p className="cd-kicker">Playhead · {weekdayLong(activeDay.date)}</p>
          <p>{captionText}</p>
        </div>
        {plan.week.isError ? (
          <p className="cd-error" role="alert">{plan.week.error} <button type="button" className="cd-textlink" onClick={() => plan.week.refetch()}>Retry</button></p>
        ) : null}
      </section>

      <div className="cd-layout">
        <section className="cd-panel" aria-labelledby="cd-day-title">
          <header className="cd-panel__head">
            <div>
              <p className="cd-kicker">Bar {pad2(activeIndex + 1)} · {fmt(activeDay.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <h2 id="cd-day-title" className="cd-h2">{activeDay.slots.length ? `${activeDone}/${activeTotal} sounded` : 'Silent bar'}</h2>
            </div>
            {activeDay.complete && activeDay.slots.length > 0 ? <span className="cd-badge">Full bar ✓</span> : null}
          </header>
          <CadenceLedger day={activeDay} plan={plan} onOpen={setDetail} />
          <CadenceActions day={activeDay} plan={plan} onBuild={setBuilder} />
        </section>

        <aside className="cd-side">
          <section className="cd-panel" aria-labelledby="cd-week-runs-title">
            <header className="cd-panel__head">
              <div>
                <p className="cd-kicker">Ribbons</p>
                <h2 id="cd-week-runs-title" className="cd-h2">Runs this week</h2>
              </div>
              <Link to={modePath('cadence', 'running')} className="cd-textlink">Long Movement →</Link>
            </header>
            {weekRuns.length === 0 ? (
              <p className="cd-muted">No ribbons yet. Runs logged in Long Movement appear here as waves sized by distance and pace.</p>
            ) : (
              <ul className="cd-week-runs">
                {weekRuns.map(entry => (
                  <li key={entry.key}>
                    <span>{fmt(entry.date, { weekday: 'short' })}</span>
                    <b>{entry.title}</b>
                    <small>{entryLine(entry) || 'Logged run'}</small>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="cd-panel cd-key-panel" aria-labelledby="cd-key-week-title">
            <header className="cd-panel__head">
              <div>
                <p className="cd-kicker">Reading key</p>
                <h2 id="cd-key-week-title" className="cd-h2">How to listen</h2>
              </div>
            </header>
            <ul className="cd-key-list">
              {TYPE_SHAPE_LEGEND.map(item => (
                <li key={item.type}>
                  <span className={`cd-tone-${noteTone(item.type, [])}`}><NoteGlyph shape={item.shape} filled /></span>
                  {item.label}
                </li>
              ))}
            </ul>
            <p className="cd-muted">Higher notes are upper-body movements; low notes are legs. Each wave below the staff is a run.</p>
            <dl className="cd-facts">
              <div><dt>Streak</dt><dd>{activity.streak}<small> days</small></dd></div>
              <div><dt>Active this week</dt><dd>{activity.thisWeek}<small> days</small></dd></div>
            </dl>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={plan} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Library: Motif Index ───────────────────────────────────────────────────

export function CadenceLibraryPage() {
  const library = useLibraryBrowser(12)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  return (
    <article className="cd-screen" aria-labelledby="cd-library-title">
      <header className="cd-hero cd-hero--row">
        <div>
          <p className="cd-kicker">Motif Index · {library.filtered ? `${library.total} matching` : `${library.total} motifs`}</p>
          <h1 id="cd-library-title" className="cd-display cd-display--md">Motif <em>index</em></h1>
          <p className="cd-lede">Every exercise has its own short figure — a shape for its type, a pitch for its primary mover.</p>
        </div>
        <div className="cd-index-count" aria-hidden="true">
          <b>{pad2(library.total)}</b>
          <span>figures filed</span>
        </div>
      </header>

      <div className="cd-toolbar">
        <label className="cd-search">
          <span className="cd-sr-only">Search exercises</span>
          <input
            type="search"
            value={library.query}
            onChange={event => library.setQuery(event.target.value)}
            placeholder="Search motifs…"
          />
        </label>
        <label className="cd-select">
          <span>Muscle</span>
          <select value={library.muscle} onChange={event => library.setMuscle(event.target.value as typeof library.muscle)}>
            <option value="">All muscles</option>
            {CANONICAL_MUSCLES.map(muscle => <option key={muscle} value={muscle}>{muscleName(muscle)}</option>)}
          </select>
        </label>
        <div className="cd-chips" role="group" aria-label="Filter by exercise type">
          <button type="button" className={cx('cd-chip', library.type === '' && 'is-on')} aria-pressed={library.type === ''} onClick={() => library.setType('')}>All</button>
          {EXERCISE_TYPES.map(value => (
            <button
              key={value}
              type="button"
              className={cx('cd-chip', library.type === value && 'is-on')}
              aria-pressed={library.type === value}
              onClick={() => library.setType(value)}
            >
              {EXERCISE_TYPE_LABELS[value].label}
            </button>
          ))}
          <button type="button" className={cx('cd-chip', library.favouritesOnly && 'is-on')} aria-pressed={library.favouritesOnly} onClick={() => library.setFavouritesOnly(!library.favouritesOnly)}>★ Favourites</button>
          {library.filtered ? <button type="button" className="cd-chip cd-chip--clear" onClick={library.clear}>Clear filters</button> : null}
        </div>
      </div>

      {library.list.isError ? (
        <div className="cd-state cd-state--error" role="alert">
          <p>{library.list.error}</p>
          <button type="button" className="cd-btn cd-btn--quiet" onClick={() => library.list.refetch()}>Try again</button>
        </div>
      ) : library.list.isPending ? (
        <p className="cd-state" role="status">Copying the parts…</p>
      ) : library.items.length === 0 ? (
        <div className="cd-state cd-state--empty">
          <NoteGlyph shape="ring" filled={false} />
          <p><b>No motifs match.</b> Try another search or clear the filters.</p>
          {library.filtered ? <button type="button" className="cd-btn cd-btn--quiet" onClick={library.clear}>Clear filters</button> : null}
        </div>
      ) : (
        <ul className="cd-motif-grid">
          {library.items.map(exercise => {
            const notes = motifFor(exercise)
            const primary = exercise.muscleAreas[0]
            return (
              <li key={exercise.id} className={cx('cd-motif-card', exercise.isFavourite && 'is-fav')}>
                <button type="button" className="cd-motif-card__main" onClick={() => setDetail(exercise)}>
                  <span className="cd-motif-card__art" aria-hidden="true">
                    <svg className="cd-motif-svg" viewBox="0 0 160 86">
                      {[28, 38, 48, 58, 68].map(y => <line key={y} x1="8" x2="152" y1={y} y2={y} className="cd-motif-svg__line" />)}
                      {notes.map((note, index) => (
                        <g key={index} transform={`translate(${Math.round(10 + note.x * 1.4)}, ${Math.round(note.y * 0.84 + 6)})`} className={`cd-tone-${note.tone}`}>
                          <line x1="0" y1="0" x2="0" y2="-18" stroke="currentColor" strokeWidth="1.6" />
                          <svg x="-7" y="-7" width="14" height="14" viewBox="0 0 24 24">
                            <NoteHead shape={note.shape} filled={note.filled} />
                          </svg>
                        </g>
                      ))}
                    </svg>
                    <span className="cd-motif-card__no">Motif {pad2((exercise.id % 89) + 1)}</span>
                  </span>
                  <span className="cd-motif-card__body">
                    <b>{exercise.name}</b>
                    <small>{exercise.typeLabel}{primary ? ` · ${muscleName(primary)}` : ''}</small>
                    <span className="cd-motif-card__dose">{exercise.defaultSets} × {exercise.defaultReps}</span>
                  </span>
                </button>
                <button
                  type="button"
                  className={cx('cd-star', exercise.isFavourite && 'is-on')}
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
        <nav className="cd-pager cd-pager--pages" aria-label="Motif Index pages">
          <button type="button" className="cd-btn cd-btn--quiet" onClick={() => library.setPage(library.page - 1)} disabled={library.page <= 1}>← Prev</button>
          <span className="cd-pagenum">{pad2(library.page)} <small>/ {pad2(library.totalPages)}</small></span>
          <button type="button" className="cd-btn cd-btn--quiet" onClick={() => library.setPage(library.page + 1)} disabled={library.page >= library.totalPages}>Next →</button>
        </nav>
      ) : null}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Running: Long Movement ─────────────────────────────────────────────────

function ActiveMovement({ runs, today }: { runs: RunPlan; today: string }) {
  const [weekChoice, setWeekChoice] = useState<number | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const maxWeek = Math.max(1, runs.totalWeeks)
  const weekNum = Math.min(maxWeek, Math.max(1, weekChoice ?? runs.currentWeek))
  const sessions = runs.sessionsForWeek(weekNum)
  const week = runs.weekInfo(weekNum)
  const totalKm = runs.history.reduce((sum, entry) => sum + (entry.distanceM ?? 0), 0)
  const totalDone = runs.done
  const totalCountable = runs.total
  const weeks = Array.from({ length: maxWeek }, (_, index) => index + 1)

  return (
    <section className="cd-movement-section" aria-labelledby="cd-movement-title">
      <div className="cd-movement-head">
        <div>
          <p className="cd-kicker">Long Movement · {runs.planName}</p>
          <h2 id="cd-movement-title" className="cd-h2">Whole score, week by week</h2>
        </div>
        <div className="cd-movement-head__stats">
          <span><b>{totalDone}/{totalCountable}</b> sessions</span>
          <span><b>{formatKm(totalKm) || '0 km'}</b> logged</span>
          {runs.daysToRace !== null ? <span><b>{Math.max(0, runs.daysToRace)}</b> days to race</span> : null}
          <button type="button" className="cd-btn cd-btn--ghost" onClick={() => void runs.stop()}>Stop plan</button>
        </div>
      </div>

      <div className="cd-panel cd-movement-panel">
        <div className="cd-movement-scroll">
          <div className="cd-movement" style={{ '--cd-weeks': maxWeek } as CSSProperties}>
            <div className="cd-movement__phases" aria-label="Training phases">
              {runs.phases.map((phase, index) => (
                <span
                  key={phase.num}
                  className={cx('cd-phase', `cd-phase--${index % 5}`, phase.complete && 'is-complete')}
                  style={{ gridColumn: `${phase.firstWeek} / ${phase.lastWeek + 1}` }}
                  title={`${phase.name}: ${phase.done}/${phase.total} sessions`}
                >
                  {phase.name}
                </span>
              ))}
            </div>
            <div className="cd-movement__weeks">
              {weeks.map(weekNumber => {
                const weekSessions = runs.sessionsForWeek(weekNumber)
                const nonRest = weekSessions.filter(session => !session.isRest)
                const done = nonRest.filter(session => runs.isDone(session.date)).length
                const km = Math.round(weekSessions.reduce((sum, session) => sum + (session.km ?? 0), 0) * 10) / 10
                const maxKm = Math.max(1, ...weekSessions.map(session => session.km ?? 0))
                return (
                  <button
                    key={weekNumber}
                    type="button"
                    className={cx('cd-week', weekNumber === weekNum && 'is-active', weekNumber === runs.currentWeek && 'is-current')}
                    aria-pressed={weekNumber === weekNum}
                    aria-label={`Week ${weekNumber}: ${done} of ${nonRest.length} sessions done, ${km} km planned`}
                    onClick={() => setWeekChoice(weekNumber === runs.currentWeek ? null : weekNumber)}
                  >
                    <span className="cd-week__label"><b>W{pad2(weekNumber)}</b><small>{done}/{nonRest.length}</small></span>
                    <svg className="cd-week__glyph" viewBox="0 0 64 78" aria-hidden="true">
                      <line x1="4" x2="60" y1="68" y2="68" className="cd-week__base" />
                      {weekSessions.map((session, index) => {
                        const x = 10 + index * 7.3
                        if (session.isRest) return <circle key={session.date} cx={x} cy="68" r="1.5" className="cd-week__rest" />
                        const kmSession = session.km ?? 0
                        const height = 8 + (kmSession / maxKm) * 44
                        const y = 68 - height
                        const done = runs.isDone(session.date)
                        return (
                          <g key={session.date} className={cx('cd-week__mark', done && 'is-done', session.isRace && 'is-race', session.isLong && 'is-long')}>
                            <line x1={x} x2={x} y1="68" y2={y} />
                            {session.isRace ? (
                              <polygon points={`${x},${y - 4} ${x + 4},${y} ${x},${y + 4} ${x - 4},${y}`} />
                            ) : session.isLong ? (
                              <rect x={x - 3} y={y - 2} width="6" height="6" />
                            ) : (
                              <circle cx={x} cy={y} r="2.7" />
                            )}
                          </g>
                        )
                      })}
                    </svg>
                    <span className="cd-week__km">{km ? `${km}k` : '—'}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        <div className="cd-movement-legend">
          <span><i className="cd-movement-legend__dot is-done" /> done</span>
          <span><i className="cd-movement-legend__dot" /> planned</span>
          <span><i className="cd-movement-legend__long" /> long run</span>
          <span><i className="cd-movement-legend__race" /> race</span>
          <span className="cd-movement-legend__hint">Select a week to read its sessions.</span>
        </div>
      </div>

      <section className="cd-panel cd-week-detail" aria-labelledby="cd-week-detail-title">
        <header className="cd-panel__head">
          <div>
            <p className="cd-kicker">Selected week · {week ? week.phase : 'Campaign'}</p>
            <h2 id="cd-week-detail-title" className="cd-h2">Week {weekNum}{week ? ` · ${week.focus}` : ''}</h2>
          </div>
          <div className="cd-pager" role="group" aria-label="Choose plan week">
            <button type="button" className="cd-btn cd-btn--quiet" onClick={() => setWeekChoice(Math.max(1, weekNum - 1))} disabled={weekNum <= 1}>← Prev</button>
            <button type="button" className="cd-btn cd-btn--quiet" onClick={() => setWeekChoice(null)} disabled={weekNum === runs.currentWeek}>Now</button>
            <button type="button" className="cd-btn cd-btn--quiet" onClick={() => setWeekChoice(Math.min(maxWeek, weekNum + 1))} disabled={weekNum >= maxWeek}>Next →</button>
          </div>
        </header>
        <ol className="cd-session-list">
          {sessions.map(session => {
            const done = runs.isDone(session.date)
            return (
              <li key={session.date} className={cx('cd-session', done && 'is-done', session.isRest && 'is-rest', session.date === today && 'is-today')}>
                <span className="cd-session__day">
                  <b>{DOW_SHORT[Math.max(0, session.dayOfWeek - 1)]}</b>
                  <small>{fmt(session.date, { day: 'numeric', month: 'short' })}</small>
                </span>
                <span className="cd-session__body">
                  <b>{session.title}</b>
                  <small>{done ? `Logged · ${logLine(runs, session.date)}` : session.isRest ? 'Rest — leave the instrument quiet' : sessionTargets(session)}</small>
                </span>
                {session.isRest ? <span className="cd-session__rest">Rest</span> : (
                  <button
                    type="button"
                    className="cd-btn cd-btn--small"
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
      </section>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Long Movement" onClose={() => setLogSession(null)} />
    </section>
  )
}

export function CadenceRunningPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  return (
    <article className="cd-screen" aria-labelledby="cd-running-title">
      <header className="cd-hero cd-hero--row">
        <div>
          <p className="cd-kicker">Long Movement · running score</p>
          <h1 id="cd-running-title" className="cd-display cd-display--md">Long <em>movement</em></h1>
          <p className="cd-lede">A whole running campaign written as one continuous graphic score.</p>
        </div>
        <div className="cd-index-count" aria-hidden="true">
          <b>{pad2(runs.history.length)}</b>
          <span>runs notated</span>
        </div>
      </header>

      {runs.error ? (
        <div className="cd-state cd-state--error" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="cd-btn cd-btn--quiet" onClick={() => void runs.refetch()}>Try again</button>
        </div>
      ) : null}

      {runs.loading ? (
        <p className="cd-state" role="status">Reading the long score…</p>
      ) : runs.active ? (
        <ActiveMovement runs={runs} today={today} />
      ) : (
        <div className="cd-state cd-state--empty cd-state--tall">
          <NoteGlyph shape="ring" filled={false} />
          <p><b>No running campaign yet.</b> Pick a prebuilt plan below and its weeks will be scored here.</p>
        </div>
      )}

      <RunningPanel runs={runs} showCatalogue={!runs.active} historyLimit={6} />
    </article>
  )
}
