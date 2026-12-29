import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../../components/toastContext'
import { type ModeExercise } from '../data'
import { BuildDayDialog, ExerciseDetailDialog } from '../ui'
import { modePath } from '../registry'
import { DOW_SHORT, cx, fmt, pad2 } from '../format'
import { useMode } from '../ModeContext'
import { useGaugeReading } from './useGaugeReading'
import { GAUGE_FACTORS, checkInProgress, completeCheckIn, computeReadiness, factorScale, type GaugeDraft, type GaugeFactorKey, type GaugeLevel } from './model'

import { GaugeDial, FactorRow, PlanState } from './GaugeShared'

function factorAnswer(key: GaugeFactorKey, value: GaugeLevel): string {
  return factorScale(key).find(option => option.value === value)?.label ?? String(value)
}

// ─── Today: Readiness ────────────────────────────────────────────────────────

export function GaugeTodayPage() {
  const { today, firstName } = useMode()
  const toast = useToast()
  const { week, todayNode, activity, plannedSets, recentActive, factors, checkIns } = useGaugeReading()
  const storedCheckIn = checkIns.get(today)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<GaugeDraft>(() => (
    storedCheckIn ? { sleep: storedCheckIn.sleep, energy: storedCheckIn.energy, freshness: storedCheckIn.freshness } : {}
  ))
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const saved = editing ? null : storedCheckIn
  const verdict = computeReadiness(saved, factors)
  const progress = checkInProgress(draft)
  const doneSlots = todayNode.slots.filter(slot => slot.done).length
  const openSlots = todayNode.slots.filter(slot => !slot.done)
  const heaviestOpen = [...openSlots].sort((a, b) => b.sets - a.sets)[0] ?? null
  const trimSlot = [...openSlots].sort((a, b) => b.sets - a.sets).find(slot => slot.sets >= 2) ?? null
  const swapTarget = heaviestOpen
    ? [...week.days]
      .filter(day => day.date > today && !day.complete && !day.slots.some(slot => slot.exercise.id === heaviestOpen.exercise.id))
      .sort((a, b) => {
        const setsA = a.slots.reduce((sum, slot) => sum + slot.sets, 0)
        const setsB = b.slots.reduce((sum, slot) => sum + slot.sets, 0)
        return setsA - setsB || a.date.localeCompare(b.date)
      })[0] ?? null
    : null

  const pickLevel = (key: GaugeFactorKey, value: GaugeLevel) => {
    setDraft(prev => ({ ...prev, [key]: value }))
  }

  const submit = () => {
    const completed = completeCheckIn(draft, today)
    if (!completed) return
    checkIns.save(completed)
    setEditing(false)
    const reading = computeReadiness(completed, factors)
    toast({
      title: `Gauge read: ${reading?.label ?? 'Ready'}`,
      description: reading?.summary,
      tone: reading?.key === 'proceed' ? 'success' : 'info',
    })
  }

  const edit = () => {
    if (storedCheckIn) setDraft({ sleep: storedCheckIn.sleep, energy: storedCheckIn.energy, freshness: storedCheckIn.freshness })
    setEditing(true)
  }

  const clear = () => {
    checkIns.remove(today)
    setEditing(false)
    setDraft({})
    toast({
      title: 'Check-in cleared',
      description: 'Today’s check-in is removed from your account and this device.',
      tone: 'info',
    })
  }

  const echo = (value: number, max: number, tone: 'green' | 'amber' | 'coral' | 'red' = 'green') => (
    <span className={`gg-echo gg-echo--${tone}`} style={{ '--gg-fill': `${Math.round((value / max) * 100)}%` } as CSSProperties} aria-hidden="true">
      <i />
    </span>
  )

  return (
    <article className="gg-screen" aria-labelledby="gg-today-title">
      <header className="gg-hero">
        <div className="gg-hero__copy">
          <p className="gg-kicker">Readiness · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="gg-today-title" className="gg-display">Morning <em>reading</em></h1>
          <p className="gg-lede">
            {firstName}, three taps set today’s gauge. It reads your sleep, energy and freshness against
            the load you have actually carried, then suggests how much of today’s plan to spend.
          </p>
          <div className="gg-hero__chips">
            <span className="gg-chiplet"><b>{todayNode.slots.length}</b> {todayNode.slots.length === 1 ? 'movement' : 'movements'} planned</span>
            <span className="gg-chiplet"><b>{plannedSets}</b> sets queued</span>
            <span className="gg-chiplet"><b>{recentActive}</b> active {recentActive === 1 ? 'day' : 'days'} in last 3</span>
          </div>
        </div>
        <div className="gg-hero__dial">
          <GaugeDial
            score={verdict?.score ?? null}
            caption="READINESS"
            emptyCaption="CHECK IN"
            tone={verdict?.tone ?? 'green'}
          />
          <p className="gg-hero__verdict">
            {verdict ? <><span className={`gg-dot gg-dot--${verdict.tone}`} aria-hidden="true" />{verdict.label}</> : 'No reading yet'}
          </p>
        </div>
      </header>

      <div className="gg-grid">
        <div className="gg-stack">
          <section className="gg-panel gg-checkin" aria-labelledby="gg-checkin-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">Three taps</p>
                <h2 id="gg-checkin-title" className="gg-h2">Today’s check-in</h2>
              </div>
              <span className="gg-progress" aria-label={`${progress} of 3 answered`}>{progress}/3 answered</span>
            </header>

            {saved ? (
              <>
                <ul className="gg-answers">
                  {GAUGE_FACTORS.map(factor => (
                    <li key={factor.key} className="gg-answer">
                      <span className="gg-answer__label">{factor.label}</span>
                      <span className="gg-answer__value">
                        <b>{factorAnswer(factor.key, saved[factor.key])}</b>
                        <span className="gg-answer__n">{saved[factor.key]}/3</span>
                      </span>
                      {echo(saved[factor.key], 3, saved[factor.key] === 1 ? 'coral' : saved[factor.key] === 2 ? 'amber' : 'green')}
                    </li>
                  ))}
                </ul>
                <p className="gg-note">Saved to your account and cached on this device for {fmt(today, { day: 'numeric', month: 'short' })}. Edit any time to re-read.</p>
                <div className="gg-actions">
                  <button type="button" className="gg-btn" onClick={edit}>Edit check-in</button>
                  <button type="button" className="gg-btn gg-btn--ghost" onClick={clear}>Clear answers</button>
                </div>
              </>
            ) : (
              <>
                <div className="gg-factors">
                  {GAUGE_FACTORS.map(factor => (
                    <FactorRow
                      key={factor.key}
                      factor={factor}
                      value={draft[factor.key]}
                      onPick={value => pickLevel(factor.key, value)}
                    />
                  ))}
                </div>
                <div className="gg-actions">
                  <button type="button" className="gg-btn gg-btn--signal" onClick={submit} disabled={progress < 3}>
                    Read my gauge
                  </button>
                  {progress > 0 ? (
                    <button type="button" className="gg-btn gg-btn--ghost" onClick={() => setDraft({})}>Reset taps</button>
                  ) : null}
                </div>
              </>
            )}
          </section>

          <section className="gg-panel" aria-labelledby="gg-plan-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">On the bench today</p>
                <h2 id="gg-plan-title" className="gg-h2">Today’s plan</h2>
              </div>
              <div className="gg-actions gg-actions--tight">
                <button type="button" className="gg-btn gg-btn--quiet" onClick={() => setBuilder(today)} disabled={week.saving}>
                  {todayNode.slots.length ? 'Add movements' : 'Build today'}
                </button>
                <Link to={modePath('gauge', 'week')} className="gg-textlink">Load ledger →</Link>
              </div>
            </header>
            <PlanState week={week}>
              {week.week.isPending && todayNode.slots.length === 0 ? (
                <p className="gg-state" role="status">Opening the load ledger…</p>
              ) : todayNode.slots.length === 0 ? (
                <div className="gg-state gg-state--empty">
                  <span className="gg-state__mark" aria-hidden="true">◌</span>
                  <p><b>A clear day.</b> Add a session if you want to spend the energy you have.</p>
                  <button type="button" className="gg-btn gg-btn--signal" onClick={() => setBuilder(today)}>Build today</button>
                </div>
              ) : (
                <>
                  <div className="gg-planmeta">
                    <span>{doneSlots}/{todayNode.slots.length} done</span>
                    <span>{plannedSets} sets planned</span>
                    {todayNode.complete ? <span className="gg-badge">Day complete ✓</span> : null}
                  </div>
                  <ul className="gg-checklist">
                    {todayNode.slots.map((slot, index) => {
                      const busy = week.isBusy(slot.id)
                      return (
                        <li key={slot.id} className={cx('gg-check', slot.done && 'is-done')}>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={slot.done}
                            aria-label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
                            className="gg-check__box"
                            onClick={() => week.toggle(slot)}
                            disabled={busy}
                          >
                            <span aria-hidden="true">{slot.done ? '✓' : pad2(index + 1)}</span>
                          </button>
                          <button type="button" className="gg-check__name" onClick={() => setDetail(slot.exercise)}>
                            <b>{slot.exercise.name}</b>
                            <small>{slot.sets} × {slot.reps} · {slot.exercise.typeLabel}</small>
                          </button>
                          <button
                            type="button"
                            className="gg-check__remove"
                            aria-label={`Remove ${slot.exercise.name}`}
                            title="Remove (Undo available)"
                            onClick={() => void week.remove(slot)}
                            disabled={busy}
                          >✕</button>
                        </li>
                      )
                    })}
                  </ul>
                  <div className="gg-actions">
                    <button type="button" className="gg-btn gg-btn--quiet" onClick={() => week.setComplete(today, !todayNode.complete)} disabled={week.saving}>
                      {todayNode.complete ? 'Reopen day' : 'Mark day done'}
                    </button>
                    <button type="button" className="gg-btn gg-btn--ghost" onClick={() => void week.wipe(today)} disabled={week.saving}>
                      Clear today
                    </button>
                  </div>
                </>
              )}
            </PlanState>
          </section>
        </div>

        <aside className="gg-stack">
          <section className={cx('gg-panel gg-verdict', verdict ? `gg-verdict--${verdict.tone}` : 'gg-verdict--empty')} aria-labelledby="gg-verdict-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">Spend plan</p>
                <h2 id="gg-verdict-title" className="gg-h2">
                  {verdict ? verdict.label : 'Awaiting taps'}
                </h2>
              </div>
              {verdict ? <span className={`gg-badge gg-badge--${verdict.tone}`}>{verdict.score}/100</span> : null}
            </header>
            {verdict ? (
              <>
                <p className="gg-verdict__summary">{verdict.summary}</p>
                <p className="gg-verdict__advice">{verdict.advice}</p>
                <div className="gg-actions gg-verdict__actions">
                  {verdict.key === 'proceed' ? (
                    todayNode.slots.length === 0 ? (
                      <button type="button" className="gg-btn gg-btn--signal" onClick={() => setBuilder(today)}>Build today’s session</button>
                    ) : (
                      <span className="gg-verdict__done">Green light · run the session as written.</span>
                    )
                  ) : null}
                  {verdict.key === 'trim' ? (
                    trimSlot ? (
                      <button
                        type="button"
                        className="gg-btn gg-btn--signal"
                        onClick={() => void week.setSets(trimSlot, trimSlot.sets - 1)}
                        disabled={week.saving}
                      >
                        Trim one set from {trimSlot.exercise.name}
                      </button>
                    ) : (
                      <span className="gg-verdict__done">Nothing left to trim — keep the session easy.</span>
                    )
                  ) : null}
                  {verdict.key === 'swap' ? (
                    heaviestOpen && swapTarget ? (
                      <button
                        type="button"
                        className="gg-btn gg-btn--signal"
                        onClick={() => void week.moveSlot(heaviestOpen, swapTarget)}
                        disabled={week.saving}
                      >
                        Move {heaviestOpen.exercise.name} to {DOW_SHORT[week.days.findIndex(day => day.date === swapTarget.date)]}
                      </button>
                    ) : (
                      <span className="gg-verdict__done">No lighter open day later this week — drop the heaviest lift and keep the rest easy.</span>
                    )
                  ) : null}
                  {verdict.key === 'rest' ? (
                    todayNode.slots.length > 0 ? (
                      <button
                        type="button"
                        className="gg-btn gg-btn--signal"
                        onClick={() => void week.wipe(today)}
                        disabled={week.saving}
                      >
                        Clear today’s plan (Undo available)
                      </button>
                    ) : (
                      <span className="gg-verdict__done">Today is already clear — recovery is the session.</span>
                    )
                  ) : null}
                  <Link to={modePath('gauge', 'week')} className="gg-textlink">Open load ledger →</Link>
                </div>
                <p className="gg-note">Gauge is a training guide, not medical advice. Stop if something hurts.</p>
              </>
            ) : (
              <>
                <p className="gg-verdict__summary">Answer all three taps to get today’s spend plan.</p>
                <p className="gg-verdict__advice">Gauge weighs how you feel against recent training days, today’s planned sets and accumulated strain.</p>
              </>
            )}
          </section>

          <section className="gg-panel" aria-labelledby="gg-breakdown-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">Under the needle</p>
                <h2 id="gg-breakdown-title" className="gg-h2">Load factors</h2>
              </div>
            </header>
            <dl className="gg-facts">
              <div>
                <dt>Recent active days</dt>
                <dd>{factors.recentActiveDays}<small> / 3</small></dd>
                <span className="gg-factbar">{echo(factors.recentActiveDays, 3, factors.recentActiveDays >= 3 ? 'coral' : factors.recentActiveDays === 2 ? 'amber' : 'green')}</span>
              </div>
              <div>
                <dt>Sets planned today</dt>
                <dd>{factors.plannedSets}</dd>
                <span className="gg-factbar">{echo(factors.plannedSets, 20, factors.plannedSets > 14 ? 'coral' : factors.plannedSets > 8 ? 'amber' : 'green')}</span>
              </div>
              <div>
                <dt>Strain points</dt>
                <dd>−{factors.strain}<small> pts</small></dd>
                <span className="gg-factbar">{echo(factors.strain, 24, factors.strain > 15 ? 'coral' : factors.strain > 8 ? 'amber' : 'green')}</span>
              </div>
              <div>
                <dt>Streak</dt>
                <dd>{activity.streak}<small> days</small></dd>
                <span className="gg-factbar">{echo(activity.thisWeek, 7, 'green')}</span>
              </div>
            </dl>
            <p className="gg-note">
              Score = recovery {saved ? 30 + (saved.sleep + saved.energy + saved.freshness - 3) * 10 : '—'} minus {factors.strain} strain,
              clamped to 0–100. 65+ proceed, 46–64 trim, 30–45 swap, under 30 rest.
            </p>
          </section>
        </aside>
      </div>

      <BuildDayDialog plan={week} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

