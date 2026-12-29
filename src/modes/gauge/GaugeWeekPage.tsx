import { useState } from 'react'
import { type ModeExercise, type ModeSlot } from '../data'
import { BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog } from '../ui'
import { muscleName } from '../muscles'
import { DOW_SHORT, addDays, cx, fmt, pad2, weekStartOf, weekdayLong } from '../format'
import { useMode } from '../ModeContext'
import { useGaugeWeek } from './useGaugeWeek'
import { suggestRebalance } from './model'

import { PlanState } from './GaugeShared'

// ─── Week: Load Ledger ───────────────────────────────────────────────────────

function daySets(day: { slots: readonly ModeSlot[] }): number {
  return day.slots.reduce((sum, slot) => sum + slot.sets, 0)
}

function dayDoneSets(day: { slots: readonly ModeSlot[] }): number {
  return day.slots.reduce((sum, slot) => sum + (slot.done ? slot.sets : 0), 0)
}

export function GaugeWeekPage() {
  const { today } = useMode()
  const [start, setStart] = useState(() => weekStartOf(today))
  const [selectedDate, setSelectedDate] = useState(today)
  const week = useGaugeWeek(start)
  const [builder, setBuilder] = useState<string | null>(null)
  const [weekBuilder, setWeekBuilder] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const selected = week.days.find(day => day.date === selectedDate) ?? week.days[0]
  const selectedIndex = week.days.findIndex(day => day.date === selected.date)

  const totalPlanned = week.days.reduce((sum, day) => sum + daySets(day), 0)
  const totalDone = week.days.reduce((sum, day) => sum + dayDoneSets(day), 0)
  const maxSets = Math.max(1, ...week.days.map(daySets))
  const activeDays = week.days.filter(day => dayDoneSets(day) > 0).length
  const completeDays = week.days.filter(day => day.complete).length

  // Rebalance only moves work forward on the current/future week, so a plan
  // is never shuffled into a day that has already passed.
  const weekIsPast = addDays(week.weekStart, 6) < today
  const balanceDays = weekIsPast
    ? []
    : week.days
      .filter(day => day.date >= today)
      .map(day => ({
        date: day.date,
        weekday: fmt(day.date, { weekday: 'short' }),
        sets: daySets(day),
        complete: day.complete,
      }))
  const suggestion = suggestRebalance(balanceDays)
  const suggestionFrom = suggestion ? week.dayFor(suggestion.fromDate) : null
  const suggestionTo = suggestion ? week.dayFor(suggestion.toDate) : null
  const candidateSlot = suggestionFrom && suggestionTo
    ? [...suggestionFrom.slots]
      .filter(slot => !slot.done && !suggestionTo.slots.some(item => item.exercise.id === slot.exercise.id))
      .sort((a, b) => b.sets - a.sets || a.id - b.id)[0] ?? null
    : null
  const fallbackTrim = suggestionFrom
    ? [...suggestionFrom.slots]
      .filter(slot => !slot.done && slot.sets >= 2)
      .sort((a, b) => b.sets - a.sets)[0] ?? null
    : null

  const goWeek = (nextStart: string, preferred?: string) => {
    setStart(nextStart)
    setSelectedDate(preferred && preferred >= nextStart && preferred <= addDays(nextStart, 6) ? preferred : nextStart)
  }

  const moveWeek = (delta: number) => {
    const next = addDays(week.weekStart, delta)
    goWeek(next)
  }

  return (
    <article className="gg-screen" aria-labelledby="gg-week-title">
      <header className="gg-hero gg-hero--row">
        <div className="gg-hero__copy">
          <p className="gg-kicker">Load Ledger · week of {fmt(week.weekStart, { day: 'numeric', month: 'long' })}</p>
          <h1 id="gg-week-title" className="gg-display gg-display--md">Load <em>ledger</em></h1>
          <p className="gg-lede">
            Every set written down against the day it lands. Read where the load sits, trim or move an
            exercise, and balance the week without guessing.
          </p>
        </div>
        <div className="gg-week-tools">
          <div className="gg-pager" role="group" aria-label="Choose week">
            <button type="button" className="gg-btn gg-btn--quiet" onClick={() => moveWeek(-7)}>← Prev</button>
            <button type="button" className="gg-btn gg-btn--quiet" onClick={() => goWeek(weekStartOf(today), today)}>This week</button>
            <button type="button" className="gg-btn gg-btn--quiet" onClick={() => moveWeek(7)}>Next →</button>
          </div>
          <button type="button" className="gg-btn gg-btn--signal" onClick={() => setWeekBuilder(true)}>Build week</button>
        </div>
      </header>

      <div className="gg-week-grid">
        <div className="gg-stack">
          <section className="gg-panel" aria-labelledby="gg-ledger-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">{fmt(week.weekStart, { day: 'numeric', month: 'short' })} – {fmt(addDays(week.weekStart, 6), { day: 'numeric', month: 'short' })}</p>
                <h2 id="gg-ledger-title" className="gg-h2">Seven-day load</h2>
              </div>
              <div className="gg-summary-chips">
                <span><b>{totalDone}</b>/{totalPlanned} sets done</span>
                <span><b>{activeDays}</b> active {activeDays === 1 ? 'day' : 'days'}</span>
                <span><b>{completeDays}</b>/7 complete</span>
              </div>
            </header>
            <PlanState week={week}>
              <ol className="gg-ledger" aria-label="Load by day">
                {week.days.map((day, index) => {
                  const sets = daySets(day)
                  const done = dayDoneSets(day)
                  const isSelected = day.date === selected.date
                  const isToday = day.date === today
                  return (
                    <li key={day.date}>
                      <button
                        type="button"
                        className={cx(
                          'gg-ledger__day',
                          isSelected && 'is-selected',
                          isToday && 'is-today',
                          day.complete && 'is-complete',
                          sets === 0 && 'is-empty',
                        )}
                        aria-pressed={isSelected}
                        aria-label={`${weekdayLong(day.date)}: ${sets} sets planned, ${done} done${day.complete ? ', complete' : ''}`}
                        onClick={() => setSelectedDate(day.date)}
                      >
                        <span className="gg-ledger__dow">{DOW_SHORT[index]}</span>
                        <span className="gg-ledger__date">{day.date.slice(8, 10)}</span>
                        <span className="gg-ledger__bar" aria-hidden="true">
                          <span className="gg-ledger__planned" style={{ height: `${sets ? Math.max(8, (sets / maxSets) * 100) : 0}%` }} />
                          <span className="gg-ledger__done" style={{ height: `${done ? Math.max(6, (done / maxSets) * 100) : 0}%` }} />
                        </span>
                        <span className="gg-ledger__sets">{sets ? `${done}/${sets}` : '—'}</span>
                        {day.complete ? <span className="gg-ledger__flag" aria-hidden="true">✓</span> : null}
                      </button>
                    </li>
                  )
                })}
              </ol>
              {week.week.isPending ? <p className="gg-note" role="status">Loading the ledger…</p> : null}
            </PlanState>
          </section>

          <section className="gg-panel" aria-labelledby="gg-day-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">
                  {selectedIndex === -1 ? '' : `Day ${DOW_SHORT[selectedIndex]} · `}
                  {fmt(selected.date, { day: 'numeric', month: 'long' })}
                  {selected.date === today ? ' · Today' : ''}
                </p>
                <h2 id="gg-day-title" className="gg-h2">{weekdayLong(selected.date)}</h2>
              </div>
              <div className="gg-actions gg-actions--tight">
                <button type="button" className="gg-btn gg-btn--quiet" onClick={() => setBuilder(selected.date)} disabled={week.saving}>
                  {selected.slots.length ? 'Add movements' : 'Build day'}
                </button>
                {selected.slots.length > 0 ? (
                  <>
                    <button
                      type="button"
                      className="gg-btn gg-btn--quiet"
                      onClick={() => week.setComplete(selected.date, !selected.complete)}
                      disabled={week.saving}
                    >
                      {selected.complete ? 'Reopen day' : 'Mark done'}
                    </button>
                    <button
                      type="button"
                      className="gg-btn gg-btn--ghost"
                      onClick={() => void week.wipe(selected.date)}
                      disabled={week.saving}
                    >
                      Clear day
                    </button>
                  </>
                ) : null}
              </div>
            </header>

            {selected.slots.length === 0 ? (
              <div className="gg-state gg-state--empty">
                <span className="gg-state__mark" aria-hidden="true">◌</span>
                <p><b>Nothing on the bench.</b> Rest days keep the gauge honest — build this day only if the week needs it.</p>
                <button type="button" className="gg-btn gg-btn--signal" onClick={() => setBuilder(selected.date)}>Build {DOW_SHORT[selectedIndex]}</button>
              </div>
            ) : (
              <>
                <div className="gg-planmeta">
                  <span>{selected.slots.length} {selected.slots.length === 1 ? 'movement' : 'movements'}</span>
                  <span>{daySets(selected)} sets planned</span>
                  <span>{dayDoneSets(selected)} sets done</span>
                  {selected.complete ? <span className="gg-badge">Day complete ✓</span> : null}
                </div>
                <ol className="gg-loadlist">
                  {selected.slots.map((slot, index) => {
                    const busy = week.isBusy(slot.id)
                    const primary = slot.exercise.muscles[0]
                    return (
                      <li key={slot.id} className={cx('gg-loadrow', slot.done && 'is-done')}>
                        <span className="gg-loadrow__no" aria-hidden="true">{pad2(index + 1)}</span>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={slot.done}
                          aria-label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
                          className="gg-loadrow__tick"
                          onClick={() => week.toggle(slot)}
                          disabled={busy}
                        >
                          <span aria-hidden="true">{slot.done ? '✓' : ''}</span>
                        </button>
                        <button type="button" className="gg-loadrow__name" onClick={() => setDetail(slot.exercise)}>
                          <b>{slot.exercise.name}</b>
                          <small>
                            {slot.exercise.typeLabel}{primary ? ` · ${muscleName(primary)}` : ''} · {slot.reps} reps
                            {slot.notes ? ` · ${slot.notes}` : ''}
                          </small>
                        </button>
                        <div className="gg-stepper" role="group" aria-label={`Sets for ${slot.exercise.name}`}>
                          <button
                            type="button"
                            className="gg-stepper__btn"
                            aria-label={`Remove one set from ${slot.exercise.name}`}
                            onClick={() => void week.setSets(slot, slot.sets - 1)}
                            disabled={busy || slot.sets <= 1}
                          >−</button>
                          <span className="gg-stepper__val" aria-live="polite">{slot.sets}<small> sets</small></span>
                          <button
                            type="button"
                            className="gg-stepper__btn"
                            aria-label={`Add one set to ${slot.exercise.name}`}
                            onClick={() => void week.setSets(slot, slot.sets + 1)}
                            disabled={busy || slot.sets >= 20}
                          >+</button>
                        </div>
                        <button
                          type="button"
                          className="gg-loadrow__remove"
                          aria-label={`Remove ${slot.exercise.name} from ${weekdayLong(selected.date)}`}
                          title="Remove (Undo available)"
                          onClick={() => void week.remove(slot)}
                          disabled={busy}
                        >✕</button>
                      </li>
                    )
                  })}
                </ol>
              </>
            )}
          </section>
        </div>

        <aside className="gg-stack">
          <section className="gg-panel gg-balance" aria-labelledby="gg-balance-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">One-gentle-move check</p>
                <h2 id="gg-balance-title" className="gg-h2">Rebalance</h2>
              </div>
            </header>
            {weekIsPast ? (
              <>
                <p className="gg-balance__ok"><span className="gg-dot gg-dot--green" aria-hidden="true" />A past week, kept as logged.</p>
                <p className="gg-note">Rebalance only suggests gentle moves within today and the days ahead.</p>
              </>
            ) : !suggestion ? (
              <>
                <p className="gg-balance__ok"><span className="gg-dot gg-dot--green" aria-hidden="true" />No obvious imbalance this week.</p>
                <p className="gg-note">Rebalance looks for an open day carrying at least two more sets than another open day ahead.</p>
              </>
            ) : candidateSlot && suggestionTo ? (
              <>
                <p className="gg-balance__line">
                  <b>{suggestion.fromWeekday}</b> carries <b>{suggestion.fromSets} sets</b> while
                  <b> {suggestion.toWeekday}</b> has <b>{suggestion.toSets}</b>.
                </p>
                <div className="gg-balance__move">
                  <span className="gg-balance__pill">{suggestion.fromWeekday}</span>
                  <span className="gg-balance__arrow" aria-hidden="true">→</span>
                  <span className="gg-balance__pill">{suggestion.toWeekday}</span>
                </div>
                <p className="gg-balance__pick">
                  Move <b>{candidateSlot.exercise.name}</b> ({candidateSlot.sets} sets) to {weekdayLong(suggestionTo.date)}.
                  Sets, reps and notes travel with it, and Undo is available.
                </p>
                <button
                  type="button"
                  className="gg-btn gg-btn--signal"
                  onClick={() => void week.moveSlot(candidateSlot, suggestionTo)}
                  disabled={week.saving || suggestionTo.complete}
                >
                  Move {candidateSlot.exercise.name} to {suggestion.toWeekday}
                </button>
              </>
            ) : fallbackTrim && suggestionFrom ? (
              <>
                <p className="gg-balance__line">
                  <b>{suggestion.fromWeekday}</b> carries <b>{suggestion.fromSets} sets</b> against
                  <b> {suggestion.toWeekday}</b>’s <b>{suggestion.toSets}</b>, but the light day already has the heaviest exercise.
                </p>
                <p className="gg-balance__pick">
                  Instead, trim one set from <b>{fallbackTrim.exercise.name}</b> on {suggestion.fromWeekday}.
                </p>
                <button
                  type="button"
                  className="gg-btn gg-btn--signal"
                  onClick={() => void week.setSets(fallbackTrim, fallbackTrim.sets - 1)}
                  disabled={week.saving}
                >
                  Trim a set from {fallbackTrim.exercise.name}
                </button>
              </>
            ) : (
              <>
                <p className="gg-balance__ok"><span className="gg-dot gg-dot--amber" aria-hidden="true" />The busiest open day has no unfinished movement left to move.</p>
                <p className="gg-note">Finish or remove the completed work first, or simply keep the lighter day as it is.</p>
              </>
            )}
          </section>

          <section className="gg-panel" aria-labelledby="gg-week-notes-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">Reading the bars</p>
                <h2 id="gg-week-notes-title" className="gg-h2">Ledger key</h2>
              </div>
            </header>
            <ul className="gg-keylist">
              <li><i className="gg-keylist__planned" aria-hidden="true" /><span><b>Planned</b> — every set on the day.</span></li>
              <li><i className="gg-keylist__done" aria-hidden="true" /><span><b>Done</b> — sets you have ticked off.</span></li>
              <li><i className="gg-keylist__today" aria-hidden="true" /><span><b>Today</b> — marked in signal green.</span></li>
            </ul>
            <p className="gg-note">
              A complete day is locked out of rebalancing so a logged session never changes behind your back.
              Trim or move from the day panel, and Undo each move from its toast.
            </p>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={week} date={builder} onClose={() => setBuilder(null)} />
      <BuildWeekDialog plan={week} open={weekBuilder} onClose={() => setWeekBuilder(false)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

