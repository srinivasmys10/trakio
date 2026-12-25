import { useId, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EXERCISE_TYPES, EXERCISE_TYPE_LABELS, type ExerciseType } from '../../types'
import { useToast } from '../../components/toastContext'
import { useExerciseLibrary } from '../../hooks/useExerciseLibrary'
import {
  toModeExercise, useRunPlan,
  type ModeExercise, type ModeSlot,
} from '../data'
import {
  BuildDayDialog, BuildWeekDialog, ExerciseDetailDialog, RunLogDialog, RunningPanel,
} from '../ui'
import { CANONICAL_MUSCLES, muscleName } from '../muscles'
import { modePath } from '../registry'
import type { ModeRunSession } from '../marathon'
import { DOW_SHORT, addDays, cx, fmt, pad2, weekStartOf, weekdayLong } from '../format'
import { useMode } from '../ModeContext'
import { useGaugeReading } from './useGaugeReading'
import { useGaugeWeek, type GaugeWeekPlan } from './useGaugeWeek'
import {
  GAUGE_FACTORS, RECOVERY_TIERS, RECOVERY_TIER_LABELS, SHELF_DESCRIPTIONS,
  checkInProgress, completeCheckIn, computeReadiness, exerciseDemand, factorScale,
  recoveryTier, runStress,
  suggestRebalance,
  type GaugeDraft, type GaugeFactorKey, type GaugeLevel, type GaugeVerdict,
  type RecoveryTier, type RunStressReading,
} from './model'

// ─── Dial ───────────────────────────────────────────────────────────────────

function polar(score: number, radius: number): { x: number; y: number } {
  const angle = Math.PI - (Math.min(100, Math.max(0, score)) / 100) * Math.PI
  return { x: 130 + Math.cos(angle) * radius, y: 126 - Math.sin(angle) * radius }
}

function arcPath(startScore: number, endScore: number, radius: number): string {
  const start = polar(startScore, radius)
  const end = polar(endScore, radius)
  return `M${start.x.toFixed(1)} ${start.y.toFixed(1)} A${radius} ${radius} 0 0 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`
}

const DIAL_ZONES = [
  { tone: 'red', from: 0, to: 29 },
  { tone: 'coral', from: 31, to: 45 },
  { tone: 'amber', from: 47, to: 64 },
  { tone: 'green', from: 66, to: 100 },
] as const

function GaugeDial({ score, caption, tone, emptyCaption }: {
  score: number | null
  caption: string
  tone: VerdictTraitTone
  emptyCaption: string
}) {
  const needle = score !== null ? polar(score, 88) : null
  const ticks = Array.from({ length: 21 }, (_, index) => index * 5)
  return (
    <div className={cx('gg-dial', score === null && 'is-empty', `gg-dial--${tone}`)}>
      <svg
        viewBox="0 0 260 204"
        role="img"
        aria-label={score === null ? `${caption}: ${emptyCaption}` : `${caption}: ${score} out of 100`}
      >
        <path d="M20 126a110 110 0 0 1 220 0" className="gg-dial__track" />
        {DIAL_ZONES.map(zone => (
          <path
            key={zone.tone}
            d={arcPath(zone.from, zone.to, 98)}
            className={`gg-dial__zone gg-dial__zone--${zone.tone}`}
          />
        ))}
        {ticks.map(tick => {
          const outer = polar(tick, 114)
          const inner = polar(tick, tick % 25 === 0 ? 106 : 110)
          return (
            <line
              key={tick}
              x1={outer.x.toFixed(1)} y1={outer.y.toFixed(1)}
              x2={inner.x.toFixed(1)} y2={inner.y.toFixed(1)}
              className={cx('gg-dial__tick', tick % 25 === 0 && 'is-major')}
            />
          )
        })}
        {[0, 25, 50, 75, 100].map(value => {
          const point = polar(value, 122)
          return (
            <text key={value} x={point.x.toFixed(1)} y={(point.y + 3).toFixed(1)} textAnchor="middle" className="gg-dial__num">
              {value}
            </text>
          )
        })}
        {needle ? (
          <>
            <line x1="130" y1="126" x2={needle.x.toFixed(1)} y2={needle.y.toFixed(1)} className="gg-dial__needle" />
            <circle cx="130" cy="126" r="7" className="gg-dial__hub" />
            <circle cx="130" cy="126" r="2.6" className="gg-dial__pin" />
          </>
        ) : (
          <circle cx="130" cy="126" r="7" className="gg-dial__hub gg-dial__hub--empty" />
        )}
        <text x="130" y="174" textAnchor="middle" className="gg-dial__score">
          {score ?? '—'}
        </text>
        <text x="130" y="193" textAnchor="middle" className="gg-dial__cap">
          {score === null ? emptyCaption : caption}
        </text>
      </svg>
    </div>
  )
}

type VerdictTraitTone = GaugeVerdict['tone']

// ─── Small shared pieces ─────────────────────────────────────────────────────

function FactorRow({ factor, value, onPick, disabled }: {
  factor: (typeof GAUGE_FACTORS)[number]
  value: GaugeLevel | undefined
  onPick: (value: GaugeLevel) => void
  disabled?: boolean
}) {
  const labelId = useId()
  return (
    <div className="gg-factor" role="group" aria-labelledby={labelId}>
      <div className="gg-factor__head">
        <span id={labelId} className="gg-factor__label">{factor.label}</span>
        <span className="gg-factor__q">{factor.question}</span>
      </div>
      <div className="gg-factor__options">
        {factor.options.map(option => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            className={cx('gg-choice', value === option.value && 'is-on')}
            onClick={() => onPick(option.value)}
            disabled={disabled}
          >
            <span className="gg-choice__n" aria-hidden="true">{option.value}</span>
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function factorAnswer(key: GaugeFactorKey, value: GaugeLevel): string {
  return factorScale(key).find(option => option.value === value)?.label ?? String(value)
}

function PlanState({ week, onRetry, children }: {
  week: GaugeWeekPlan
  onRetry?: () => void
  children: ReactNode
}) {
  if (week.week.isError) {
    return (
      <div className="gg-state gg-state--error" role="alert">
        <p>{week.week.error}</p>
        <button type="button" className="gg-btn gg-btn--quiet" onClick={onRetry ?? week.week.refetch}>Try again</button>
      </div>
    )
  }
  return <>{children}</>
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

// ─── Library: Recovery Shelf ─────────────────────────────────────────────────

const SHELF_TONE: Record<RecoveryTier, 'green' | 'amber' | 'red'> = {
  ready: 'green',
  light: 'amber',
  park: 'red',
}

function ShelfGlyph({ tier, demand }: { tier: RecoveryTier; demand: 'low' | 'medium' | 'high' }) {
  const level = demand === 'high' ? 3 : demand === 'medium' ? 2 : 1
  return (
    <svg viewBox="0 0 86 58" className="gg-shelf-glyph" aria-hidden="true">
      <line x1="8" y1="46" x2="78" y2="46" className="gg-shelf-glyph__base" />
      {[0, 1, 2].map(index => (
        <rect
          key={index}
          x={16 + index * 15}
          y={42 - (12 + index * 8)}
          width="9"
          height={12 + index * 8}
          rx="1.5"
          className={cx('gg-shelf-glyph__bar', index < level && 'is-on', `gg-tone-${SHELF_TONE[tier]}`)}
        />
      ))}
      <circle cx="68" cy="22" r="11" className={cx('gg-shelf-glyph__ring', `gg-tone-${SHELF_TONE[tier]}`)} />
      <path d={tier === 'ready' ? 'M63 22l3.4 3.5L73 18.8' : tier === 'light' ? 'M68 15v8' : 'M63 22h10'} className={cx('gg-shelf-glyph__mark', `gg-tone-${SHELF_TONE[tier]}`)} />
      {tier === 'light' ? (
        <><circle cx="63" cy="22" r="1.5" className={`gg-tone-${SHELF_TONE[tier]} gg-shelf-glyph__dot`} /><circle cx="73" cy="22" r="1.5" className={`gg-tone-${SHELF_TONE[tier]} gg-shelf-glyph__dot`} /></>
      ) : null}
    </svg>
  )
}

export function GaugeLibraryPage() {
  const { userId, favourites, toggleFavourite } = useMode()
  const { verdict } = useGaugeReading()
  const library = useExerciseLibrary()
  const [query, setQuery] = useState('')
  const [type, setType] = useState<ExerciseType | ''>('')
  const [muscle, setMuscle] = useState<(typeof CANONICAL_MUSCLES)[number] | ''>('')
  const [favouritesOnly, setFavouritesOnly] = useState(false)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const all = useMemo(
    () => library.exercises.map(ex => toModeExercise(ex, favourites, userId)),
    [library.exercises, favourites, userId],
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return all.filter(ex =>
      (!q || ex.name.toLowerCase().includes(q) || ex.muscleAreas.some(area => area.toLowerCase().includes(q))) &&
      (!type || ex.exerciseType === type) &&
      (!muscle || ex.muscles.includes(muscle)) &&
      (!favouritesOnly || ex.isFavourite),
    )
  }, [all, query, type, muscle, favouritesOnly])
  const shelves = useMemo(() => {
    const grouped: Record<RecoveryTier, ModeExercise[]> = { ready: [], light: [], park: [] }
    for (const exercise of filtered) {
      grouped[recoveryTier(exercise, verdict?.key ?? null)].push(exercise)
    }
    for (const tier of RECOVERY_TIERS) {
      grouped[tier].sort((a, b) => Number(b.isFavourite) - Number(a.isFavourite) || a.name.localeCompare(b.name))
    }
    return RECOVERY_TIERS.map(tier => ({ tier, items: grouped[tier] }))
  }, [filtered, verdict])
  const hasFilters = Boolean(query.trim() || type || muscle || favouritesOnly)
  const clear = () => {
    setQuery('')
    setType('')
    setMuscle('')
    setFavouritesOnly(false)
  }

  return (
    <article className="gg-screen" aria-labelledby="gg-library-title">
      <header className="gg-hero gg-hero--row">
        <div className="gg-hero__copy">
          <p className="gg-kicker">Recovery Shelf · {library.loading && all.length === 0 ? 'loading' : `${filtered.length} of ${all.length} movements`}</p>
          <h1 id="gg-library-title" className="gg-display gg-display--md">Recovery <em>shelf</em></h1>
          <p className="gg-lede">
            The same real library, sorted onto three shelves by what it asks of you today. Low-cost movements
            stay ready; heavy patterns wait until the gauge climbs back.
          </p>
          {verdict ? (
            <p className="gg-shelf-reading">
              Today’s reading: <span className={`gg-dot gg-dot--${verdict.tone}`} aria-hidden="true" />
              <b>{verdict.label} · {verdict.score}/100</b> — {verdict.summary}
            </p>
          ) : (
            <p className="gg-shelf-reading">
              No check-in today, so everything is shown as <b>Ready now</b>.
              <Link to={modePath('gauge', 'today')} className="gg-textlink"> Take the reading →</Link>
            </p>
          )}
        </div>
        <div className="gg-shelf-count" aria-hidden="true">
          <b>{pad2(all.length)}</b>
          <span>movements filed</span>
        </div>
      </header>

      <div className="gg-toolbar">
        <label className="gg-search">
          <span className="gg-sr-only">Search movements</span>
          <span className="gg-search__icon" aria-hidden="true">⌕</span>
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search by name or muscle…"
          />
        </label>
        <label className="gg-select">
          <span>Type</span>
          <select value={type} onChange={event => setType(event.target.value as ExerciseType | '')}>
            <option value="">All types</option>
            {EXERCISE_TYPES.map(value => <option key={value} value={value}>{EXERCISE_TYPE_LABELS[value].label}</option>)}
          </select>
        </label>
        <label className="gg-select">
          <span>Muscle</span>
          <select value={muscle} onChange={event => setMuscle(event.target.value as typeof muscle)}>
            <option value="">All muscles</option>
            {CANONICAL_MUSCLES.map(value => <option key={value} value={value}>{muscleName(value)}</option>)}
          </select>
        </label>
        <div className="gg-toolbar__chips" role="group" aria-label="Filter movements">
          <button
            type="button"
            className={cx('gg-chip', favouritesOnly && 'is-on')}
            aria-pressed={favouritesOnly}
            onClick={() => setFavouritesOnly(value => !value)}
          >★ Favourites</button>
          {hasFilters ? <button type="button" className="gg-chip gg-chip--clear" onClick={clear}>Clear filters</button> : null}
        </div>
      </div>

      {library.error && all.length === 0 ? (
        <div className="gg-state gg-state--error" role="alert">
          <p>{library.error}</p>
          <button type="button" className="gg-btn gg-btn--quiet" onClick={() => void library.refetch()}>Try again</button>
        </div>
      ) : library.loading && all.length === 0 ? (
        <p className="gg-state" role="status">Filing the shelf…</p>
      ) : filtered.length === 0 ? (
        <div className="gg-state gg-state--empty">
          <span className="gg-state__mark" aria-hidden="true">◌</span>
          <p><b>No movements match.</b> Try another search or reset the filters.</p>
          {hasFilters ? <button type="button" className="gg-btn gg-btn--quiet" onClick={clear}>Clear filters</button> : null}
        </div>
      ) : (
        <div className="gg-shelves">
          {shelves.filter(shelf => shelf.items.length > 0).map(({ tier, items }, shelfIndex) => (
            <section key={tier} className={`gg-shelf gg-shelf--${tier}`} aria-labelledby={`gg-shelf-${tier}`}>
              <header className="gg-shelf__head">
                <div className="gg-shelf__title">
                  <span className="gg-shelf__no" aria-hidden="true">{pad2(shelfIndex + 1)}</span>
                  <div>
                    <p className="gg-kicker">Shelf {shelfIndex + 1} · {items.length} {items.length === 1 ? 'movement' : 'movements'}</p>
                    <h2 id={`gg-shelf-${tier}`} className="gg-h2">{RECOVERY_TIER_LABELS[tier]}</h2>
                  </div>
                </div>
                <p className="gg-shelf__desc">{SHELF_DESCRIPTIONS[tier]}</p>
              </header>
              <ul className="gg-shelf-grid">
                {items.map(exercise => {
                  const primary = exercise.muscles[0]
                  const demand = exerciseDemand(exercise)
                  return (
                    <li key={exercise.id} className={cx('gg-shelf-card', exercise.isFavourite && 'is-fav')}>
                      <button type="button" className="gg-shelf-card__main" onClick={() => setDetail(exercise)}>
                        <span className="gg-shelf-card__art">
                          <ShelfGlyph tier={tier} demand={demand} />
                          <span className="gg-shelf-card__no" aria-hidden="true">No. {pad2((exercise.id % 89) + 1)}</span>
                        </span>
                        <span className="gg-shelf-card__body">
                          <b>{exercise.name}</b>
                          <small>{exercise.typeLabel}{primary ? ` · ${muscleName(primary)}` : ''}</small>
                          <span className="gg-shelf-card__meta">
                            <span className="gg-shelf-card__dose">{exercise.defaultSets} × {exercise.defaultReps}</span>
                            <span className="gg-shelf-card__demand">{demand} demand</span>
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className={cx('gg-star', exercise.isFavourite && 'is-on')}
                        aria-pressed={exercise.isFavourite}
                        aria-label={`${exercise.isFavourite ? 'Remove' : 'Add'} ${exercise.name} ${exercise.isFavourite ? 'from' : 'to'} favourites`}
                        onClick={() => toggleFavourite(exercise.id)}
                      >★</button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}

// ─── Running: Run Stress ─────────────────────────────────────────────────────

function stressToneClass(stress: RunStressReading): 'green' | 'amber' | 'coral' | 'red' {
  return stress.tone === 'green' ? 'green' : stress.tone === 'amber' ? 'amber' : stress.tone === 'coral' ? 'coral' : 'red'
}

function stressAdviceForSession(stress: RunStressReading, isLong: boolean): string {
  if (stress.level === 'low') return 'As planned'
  if (stress.level === 'steady') return isLong ? 'Keep it relaxed' : 'Keep it easy'
  if (stress.level === 'elevated') return isLong ? 'Shorten by a fifth' : 'Trim or swap to easy'
  return isLong ? 'Walk or rest instead' : 'Rest or easy jog'
}

export function GaugeRunningPage() {
  const { today } = useMode()
  const runs = useRunPlan(today)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const windowStart = addDays(today, -6)
  const recent = runs.history.filter(entry => entry.date >= windowStart && entry.date <= today)
  const stress = runStress(recent)
  const upcoming = runs.sessions
    .filter(session => !session.isRest && session.date >= today && !runs.isDone(session.date))
    .slice(0, 4)

  return (
    <article className="gg-screen" aria-labelledby="gg-running-title">
      <header className="gg-hero">
        <div className="gg-hero__copy">
          <p className="gg-kicker">Run Stress · 7 days to {fmt(today, { day: 'numeric', month: 'short' })}</p>
          <h1 id="gg-running-title" className="gg-display">Run <em>stress</em></h1>
          <p className="gg-lede">
            The running side of the gauge. Distance and pace from your last seven days become a load
            reading, with a plain steer on the next session before you lace up.
          </p>
          <div className="gg-hero__chips">
            <span className="gg-chiplet"><b>{stress.runs}</b> {stress.runs === 1 ? 'run' : 'runs'} in 7 days</span>
            <span className="gg-chiplet"><b>{stress.km}</b> km covered</span>
            <span className="gg-chiplet"><b>{runs.active ? runs.planName : 'No plan'}</b></span>
          </div>
        </div>
        <div className="gg-hero__dial">
          <GaugeDial
            score={recent.length > 0 ? stress.score : null}
            caption="RUN STRESS"
            emptyCaption={runs.loading ? 'LOADING' : 'NO RUNS'}
            tone={stress.tone}
          />
          <p className="gg-hero__verdict">
            {recent.length > 0 ? <><span className={`gg-dot gg-dot--${stress.tone}`} aria-hidden="true" />{stress.label}</> : 'Nothing to read yet'}
          </p>
        </div>
      </header>

      {runs.error ? (
        <div className="gg-state gg-state--error" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="gg-btn gg-btn--quiet" onClick={() => void runs.refetch()}>Try again</button>
        </div>
      ) : null}

      <div className="gg-grid">
        <div className="gg-stack">
          <section className={cx('gg-panel gg-stress', `gg-verdict--${stressToneClass(stress)}`)} aria-labelledby="gg-stress-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">Last seven days</p>
                <h2 id="gg-stress-title" className="gg-h2">{recent.length > 0 ? stress.label : 'No runs yet'}</h2>
              </div>
              {recent.length > 0 ? <span className={`gg-badge gg-badge--${stressToneClass(stress)}`}>{stress.score}/100</span> : null}
            </header>
            <div className="gg-stress__meter" role="img" aria-label={`Run stress score ${recent.length > 0 ? stress.score : 0} out of 100`}>
              <span className="gg-stress__zone gg-stress__zone--green" />
              <span className="gg-stress__zone gg-stress__zone--amber" />
              <span className="gg-stress__zone gg-stress__zone--coral" />
              <span className="gg-stress__zone gg-stress__zone--red" />
              <i className="gg-stress__needle" style={{ left: `${recent.length > 0 ? stress.score : 0}%` }} />
            </div>
            <div className="gg-stress__scale" aria-hidden="true">
              <span>Fresh</span><span>Steady</span><span>Elevated</span><span>Overloaded</span>
            </div>
            <p className="gg-verdict__summary">
              {recent.length > 0 ? stress.summary : 'Log a run below and this dial will read your seven-day load.'}
            </p>
            <p className="gg-verdict__advice">
              {recent.length > 0
                ? stress.advice
                : 'Free runs and logged plan sessions both count toward run stress.'}
            </p>
            <dl className="gg-stress__facts">
              <div><dt>Runs</dt><dd>{stress.runs}</dd></div>
              <div><dt>Total km</dt><dd>{stress.km}</dd></div>
              <div><dt>Longest run</dt><dd>{stress.longestKm}<small> km</small></dd></div>
              <div><dt>Window</dt><dd>7<small> days</small></dd></div>
            </dl>
          </section>

          <section className="gg-panel" aria-labelledby="gg-next-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">{runs.active ? `${runs.planName} · week ${runs.currentWeek} of ${runs.totalWeeks}` : 'Open running'}</p>
                <h2 id="gg-next-title" className="gg-h2">Next sessions</h2>
              </div>
              {runs.active ? (
                <button type="button" className="gg-btn gg-btn--ghost" onClick={() => void runs.stop()}>Stop plan</button>
              ) : null}
            </header>
            {runs.active ? (
              <>
                <div className="gg-planmeta">
                  <span>{runs.done}/{runs.total} sessions done</span>
                  <span>{runs.pct}% complete</span>
                  {runs.daysToRace !== null ? <span><b>{Math.max(0, runs.daysToRace)}</b> days to race</span> : null}
                  <span className="gg-progress">{runs.planName}</span>
                </div>
                <div className="gg-progressbar" role="img" aria-label={`${runs.pct}% of running plan complete`}>
                  <i style={{ width: `${runs.pct}%` }} />
                </div>
                {upcoming.length === 0 ? (
                  <p className="gg-note">Every remaining session is logged or the plan is complete. Stop the plan to choose another.</p>
                ) : (
                  <ul className="gg-sessionlist">
                    {upcoming.map(session => (
                      <li key={session.date} className={cx('gg-sessionrow', session.date === today && 'is-today')}>
                        <span className="gg-sessionrow__date">
                          <b>{fmt(session.date, { weekday: 'short' })}</b>
                          <small>{fmt(session.date, { day: 'numeric', month: 'short' })}</small>
                        </span>
                        <span className="gg-sessionrow__body">
                          <b>{session.title}</b>
                          <small>
                            {session.date === today ? 'Today · ' : ''}
                            {session.km ? `${session.km} km · ` : ''}
                            {stressAdviceForSession(stress, session.isLong)}
                          </small>
                        </span>
                        <button
                          type="button"
                          className="gg-btn gg-btn--small"
                          onClick={() => setLogSession(session)}
                          aria-label={`${runs.isDone(session.date) ? 'Edit log' : 'Log run'} for ${session.title}`}
                        >
                          {runs.isDone(session.date) ? 'Edit log' : 'Log run'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <p className="gg-verdict__summary">
                  {runs.loading ? 'Checking your running plan…' : 'No running plan is active.'}
                </p>
                <p className="gg-note">
                  Start one from the catalogue below, or log any free run — every run still feeds the stress dial.
                  Once a plan is active, its next sessions appear here with a plain reading.
                </p>
              </>
            )}
          </section>

          <RunningPanel runs={runs} showCatalogue={!runs.active} showStats={false} historyLimit={8} />
        </div>

        <aside className="gg-stack">
          <section className="gg-panel" aria-labelledby="gg-runcount-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">How it adds up</p>
                <h2 id="gg-runcount-title" className="gg-h2">Stress inputs</h2>
              </div>
            </header>
            <dl className="gg-facts">
              <div>
                <dt>Runs in 7 days</dt>
                <dd>{stress.runs}<small> runs</small></dd>
                <span className="gg-factbar"><span className="gg-echo gg-echo--green" aria-hidden="true"><i style={{ width: `${Math.min(100, stress.runs * 20)}%` }} /></span></span>
              </div>
              <div>
                <dt>Distance load</dt>
                <dd>{stress.km}<small> km</small></dd>
                <span className="gg-factbar"><span className="gg-echo gg-echo--green" aria-hidden="true"><i style={{ width: `${Math.min(100, stress.km * 3.5)}%` }} /></span></span>
              </div>
              <div>
                <dt>Pace intensity</dt>
                <dd>{recent.filter(entry => (entry.durationS ?? 0) > 0 && (entry.distanceM ?? 0) > 0).length > 0 ? 'Counted' : '—'}</dd>
                <span className="gg-factbar"><span className="gg-echo gg-echo--amber" aria-hidden="true"><i style={{ width: `${recent.length ? 55 : 0}%` }} /></span></span>
              </div>
              <div>
                <dt>Plan load</dt>
                <dd>{runs.active ? `${runs.currentWeek}/${runs.totalWeeks}` : 'Free'}<small> {runs.active ? 'wk' : ''}</small></dd>
                <span className="gg-factbar"><span className="gg-echo gg-echo--green" aria-hidden="true"><i style={{ width: runs.active && runs.totalWeeks ? `${Math.round((runs.currentWeek / runs.totalWeeks) * 100)}%` : '0%' }} /></span></span>
              </div>
            </dl>
            <p className="gg-note">
              Each run adds roughly 3.6 points per kilometre, lifted by faster pace (up to 1.4×) or eased
              for very slow jogs. Every measured run adds two points of tissue load.
            </p>
            <p className="gg-note">
              This is a training-load prompt, not a diagnosis. Persistent pain or unusual fatigue deserves a clinician, not a dial.
            </p>
          </section>

          <section className="gg-panel" aria-labelledby="gg-nextstep-title">
            <header className="gg-panel__head">
              <div>
                <p className="gg-kicker">Between sessions</p>
                <h2 id="gg-nextstep-title" className="gg-h2">Next step</h2>
              </div>
            </header>
            <p className="gg-verdict__summary">
              {stress.level === 'low'
                ? 'Green board on the run side too — keep the next quality session as written.'
                : stress.level === 'steady'
                  ? 'Hold the plan, keep easy days easy, and re-read after your next run.'
                  : stress.level === 'elevated'
                    ? 'Make the next hard run shorter or swap it for an easy effort. Re-read the stress dial tomorrow.'
                    : 'Back off now: rest or a short easy jog, and protect sleep before the next quality session.'}
            </p>
            <div className="gg-actions">
              <Link to={modePath('gauge', 'today')} className="gg-btn gg-btn--quiet">Check readiness</Link>
              <Link to={modePath('gauge', 'library')} className="gg-btn gg-btn--ghost">Recovery shelf</Link>
            </div>
          </section>
        </aside>
      </div>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Run Stress" onClose={() => setLogSession(null)} />
    </article>
  )
}
