import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../../components/toastContext'
import { useMode } from '../ModeContext'
import { useModeActivity } from '../data'
import { ModeModal } from '../ui'
import { DOW_SHORT, addDays, cx, fmt, plural, weekStartOf } from '../format'
import { daysBetween } from '../marathon'
import {
  activeExperiment,
  armForDate,
  armForDay,
  armLabel,
  experimentDay,
  experimentEndDate,
  experimentFinished,
  outcomeLabel,
  useLabState,
  type Arm,
  type LabExperiment,
  type LabOutcome,
  type LabState,
} from './storage'

interface ArmStats {
  arm: Arm
  days: number
  activeDays: number
  checkIns: number
  average: number | null
}

function elapsedDates(experiment: LabExperiment, today: string): string[] {
  const end = experimentEndDate(experiment)
  const last = today < end ? today : end
  const dates: string[] = []
  let cursor = experiment.startDate
  for (let i = 0; i < experiment.durationDays && cursor <= last; i++) {
    dates.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return dates
}

function computeArmStats(
  experiment: LabExperiment,
  state: LabState,
  today: string,
  activityByDate: ReadonlyMap<string, number>,
): { arms: [ArmStats, ArmStats]; dates: string[]; trainingDays: number; checkInDays: number } {
  const dates = elapsedDates(experiment, today)
  const dateSet = new Set(dates)
  const checkIns = state.checkIns.filter(entry => entry.experimentId === experiment.id)
  const arms: [ArmStats, ArmStats] = [
    { arm: 'A', days: 0, activeDays: 0, checkIns: 0, average: null },
    { arm: 'B', days: 0, activeDays: 0, checkIns: 0, average: null },
  ]
  let trainingDays = 0
  let checkInDays = 0
  for (const date of dates) {
    const arm = armForDate(experiment, date, state.armMode)
    if (!arm) continue
    const slot = arm === 'A' ? arms[0] : arms[1]
    slot.days += 1
    if ((activityByDate.get(date) ?? 0) > 0) {
      slot.activeDays += 1
      trainingDays += 1
    }
    const dayCheckIns = checkIns.filter(entry => entry.date === date && entry.arm === arm)
    if (dayCheckIns.length > 0) {
      slot.checkIns += 1
      checkInDays += 1
    }
  }
  for (const armStats of arms) {
    const scores = checkIns
      .filter(entry => entry.arm === armStats.arm && dateSet.has(entry.date))
      .map(entry => entry.score)
    armStats.average = scores.length > 0
      ? Math.round((scores.reduce((sum, value) => sum + value, 0) / scores.length) * 10) / 10
      : null
  }
  return { arms, dates, trainingDays, checkInDays }
}

function readoutSentence(arms: [ArmStats, ArmStats], experiment: LabExperiment): string {
  const [a, b] = arms
  if (a.average === null && b.average === null) return 'No check-ins yet — score today from the Experiment page and a comparison will appear here.'
  if (a.average === null) return `Only Arm B (${experiment.armB}) has scores so far. Check in on Arm A to compare.`
  if (b.average === null) return `Only Arm A (${experiment.armA}) has scores so far. Check in on Arm B to compare.`
  const diff = a.average - b.average
  if (Math.abs(diff) < 0.3) return `Arms are running level: ${experiment.armA} ${a.average.toFixed(1)} vs ${experiment.armB} ${b.average.toFixed(1)}.`
  const leader = diff > 0 ? `Arm A · ${experiment.armA}` : `Arm B · ${experiment.armB}`
  return `${leader} is ahead on feeling so far (${a.average.toFixed(1)} vs ${b.average.toFixed(1)}). Keep collecting days.`
}

function WeekGrid({
  experiment,
  state,
  weekStart,
  today,
  activityByDate,
  onWeekStart,
}: {
  experiment: LabExperiment
  state: LabState
  weekStart: string
  today: string
  activityByDate: ReadonlyMap<string, number>
  onWeekStart: (next: string) => void
}) {
  const dates = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))
  const end = experimentEndDate(experiment)
  const checkIns = state.checkIns.filter(entry => entry.experimentId === experiment.id)

  return (
    <section className="fl-card fl-protocolgrid" aria-labelledby="fl-grid-title">
      <div className="fl-cardhead">
        <div>
          <p className="fl-eyebrow">Calendar · arms, activity & check-ins</p>
          <h2 id="fl-grid-title" className="fl-h2">
            Week of {fmt(weekStart, { day: 'numeric', month: 'long' })}
          </h2>
        </div>
        <div className="fl-pager" role="group" aria-label="Choose protocol week">
          <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => onWeekStart(addDays(weekStart, -7))}>← Prev</button>
          <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => onWeekStart(weekStartOf(today))}>This week</button>
          <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => onWeekStart(addDays(weekStart, 7))}>Next →</button>
        </div>
      </div>
      <div className="fl-weekgrid" role="list" aria-label="Protocol week by day">
        {dates.map((date, index) => {
          const inWindow = date >= experiment.startDate && date <= end
          const arm = inWindow ? armForDate(experiment, date, state.armMode) : null
          const dayNumber = inWindow ? daysBetween(experiment.startDate, date) + 1 : null
          const checkIn = checkIns.find(entry => entry.date === date)
          const activeCount = activityByDate.get(date) ?? 0
          return (
            <div
              key={date}
              role="listitem"
              className={cx(
                'fl-weekcell',
                arm && `fl-weekcell--${arm.toLowerCase()}`,
                date === today && 'is-today',
                !inWindow && 'is-outside',
              )}
              aria-label={`${fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}${inWindow && arm ? `: arm ${arm}, day ${dayNumber}` : ', outside the protocol'}`}
            >
              <div className="fl-weekcell__head">
                <span>{DOW_SHORT[index]}</span>
                <b>{fmt(date, { day: 'numeric', month: 'short' })}</b>
              </div>
              {inWindow && arm ? (
                <>
                  <span className={cx('fl-weekcell__arm', `fl-armchip--${arm.toLowerCase()}`)}>
                    Arm {arm} · Day {dayNumber}
                  </span>
                  <small className="fl-weekcell__label">{armLabel(experiment, arm)}</small>
                  <div className="fl-weekcell__marks">
                    <span className={cx('fl-mark fl-mark--score', checkIn && 'is-on')} title="Check-in score">
                      {checkIn ? `${checkIn.score}/5` : '—'}
                    </span>
                    <span className={cx('fl-mark fl-mark--activity', activeCount > 0 && 'is-on')} title="Real training activity">
                      {activeCount > 0 ? `${plural(activeCount, 'activity', 'activities')}` : 'No activity'}
                    </span>
                  </div>
                </>
              ) : (
                <p className="fl-weekcell__outside">{inWindow ? 'Rest day' : date < experiment.startDate ? 'Before start' : 'After window'}</p>
              )}
              {date === today ? <span className="fl-weekcell__today">Today</span> : null}
            </div>
          )
        })}
      </div>
      <p className="fl-note">
        Arms follow your <b>{state.armMode}</b> alternation. Activity marks come from real completed workouts, runs and free runs; scores come from your local check-ins.
      </p>
    </section>
  )
}

function ArmMap({ experiment, state, today }: { experiment: LabExperiment; state: LabState; today: string }) {
  const checkIns = state.checkIns.filter(entry => entry.experimentId === experiment.id)
  const cells = Array.from({ length: experiment.durationDays }, (_, index) => {
    const day = index + 1
    const date = addDays(experiment.startDate, index)
    const arm = armForDay(day, state.armMode)
    return { day, date, arm, checked: checkIns.some(entry => entry.date === date) }
  })
  return (
    <div className="fl-armmap" role="img" aria-label={`Arm schedule for ${experiment.durationDays} days, alternating ${state.armMode === 'weekly' ? 'weekly' : 'daily'}. Filled dots are check-ins.`}>
      {cells.map(cell => (
        <span
          key={cell.date}
          className={cx('fl-armmap__cell', `is-${cell.arm.toLowerCase()}`, cell.date === today && 'is-today', cell.date > today && 'is-future', cell.checked && 'is-checked')}
          title={`Day ${cell.day} · ${fmt(cell.date, { day: 'numeric', month: 'short' })} · Arm ${cell.arm}`}
        />
      ))}
    </div>
  )
}

export function FieldLabProtocolPage() {
  const { today, userId } = useMode()
  const toast = useToast()
  const [lab, updateLab] = useLabState(userId)
  const activity = useModeActivity(today)
  const active = activeExperiment(lab)
  const [viewStart, setViewStart] = useState(() => weekStartOf(today))
  const [endTarget, setEndTarget] = useState<LabExperiment | null>(null)
  const [endOutcome, setEndOutcome] = useState<LabOutcome>('inconclusive')
  const [switchTarget, setSwitchTarget] = useState<LabExperiment | null>(null)

  const activityByDate = useMemo(
    () => new Map(activity.days.map(day => [day.date, day.count])),
    [activity.days],
  )
  const readout = useMemo(
    () => (active ? computeArmStats(active, lab, today, activityByDate) : null),
    [active, lab, today, activityByDate],
  )

  const endExperiment = (experiment: LabExperiment, outcome: LabOutcome) => {
    updateLab(prev => ({
      ...prev,
      activeId: prev.activeId === experiment.id ? null : prev.activeId,
      experiments: prev.experiments.map(item => (
        item.id === experiment.id
          ? { ...item, status: 'ended' as const, endedOn: today, outcome }
          : item
      )),
    }))
    setEndTarget(null)
    toast({
      title: 'Experiment closed',
      description: `${experiment.name} · verdict: ${outcomeLabel(outcome, experiment)}.`,
      tone: 'info',
    })
  }

  const switchExperiment = (experiment: LabExperiment) => {
    updateLab(prev => ({
      ...prev,
      activeId: experiment.id,
      experiments: prev.experiments.map(item => {
        if (item.id === experiment.id) {
          return { ...item, status: 'active' as const, endedOn: null, outcome: null }
        }
        if (item.id === prev.activeId && item.status === 'active') {
          return { ...item, status: 'ended' as const, endedOn: today, outcome: item.outcome }
        }
        return item
      }),
    }))
    setSwitchTarget(null)
    toast({ title: 'Protocol switched', description: `${experiment.name} is now your active notebook.`, tone: 'success' })
  }

  const dayN = active ? experimentDay(active, today) : 0
  const finished = active ? experimentFinished(active, today) : false
  const end = active ? experimentEndDate(active) : null
  const totalCheckIns = readout ? readout.arms[0].checkIns + readout.arms[1].checkIns : 0
  const minArm = readout ? Math.min(readout.arms[0].checkIns, readout.arms[1].checkIns) : 0

  return (
    <article className="fl-page" aria-labelledby="fl-protocol-title">
      <header className="fl-pagehead">
        <div>
          <p className="fl-kicker">Protocol · evidence readout</p>
          <h1 id="fl-protocol-title" className="fl-display">
            Protocol.
          </h1>
          <p className="fl-lede">
            A week-by-week view of arms, adherence and outcomes. Sample sizes are tiny and life gets in the way — read this as a personal clue, not a clinical trial.
          </p>
        </div>
        {active && readout ? (
          <dl className="fl-pagehead__stats">
            <div><dt>Day</dt><dd>{dayN}<small>/{active.durationDays}</small></dd></div>
            <div><dt>Check-ins</dt><dd>{totalCheckIns}</dd></div>
            <div><dt>Active days</dt><dd>{readout.trainingDays}</dd></div>
          </dl>
        ) : null}
      </header>

      {!active ? (
        <section className="fl-card fl-empty" aria-labelledby="fl-no-active-title">
          <p className="fl-eyebrow">No open protocol</p>
          <h2 id="fl-no-active-title" className="fl-h2">Nothing to read out yet</h2>
          <p className="fl-note">
            Start an experiment and score each day from the Experiment page. Once you have check-ins, the arm comparison and adherence readout appear here.
          </p>
          <div className="fl-actions">
            <Link to="/fieldlab" className="fl-btn">Go to Experiment →</Link>
          </div>
        </section>
      ) : readout ? (
        <>
          <section className="fl-card fl-protocoltop" aria-labelledby="fl-running-title">
            <div className="fl-protocoltop__title">
              <div>
                <p className="fl-eyebrow">
                  {finished ? 'Protocol window complete' : 'Open protocol'} · {fmt(active.startDate, { day: 'numeric', month: 'short' })} → {end ? fmt(end, { day: 'numeric', month: 'short' }) : ''}
                </p>
                <h2 id="fl-running-title" className="fl-h2">{active.name}</h2>
                {active.hypothesis ? <p className="fl-protocoltop__hyp">“{active.hypothesis}”</p> : null}
              </div>
              <div className="fl-actions">
                <button
                  type="button"
                  className="fl-btn fl-btn--orange"
                  onClick={() => { setEndOutcome('inconclusive'); setEndTarget(active) }}
                >
                  End experiment…
                </button>
                <Link to="/fieldlab" className="fl-btn fl-btn--ghost">Score today →</Link>
              </div>
            </div>

            <div className="fl-readoutstats">
              <div className="fl-readoutstat">
                <span className="fl-label">Check-in adherence</span>
                <b>{readout.dates.length > 0 ? Math.round((readout.checkInDays / readout.dates.length) * 100) : 0}%</b>
                <small>{readout.checkInDays} of {plural(readout.dates.length, 'elapsed day')} scored</small>
              </div>
              <div className="fl-readoutstat">
                <span className="fl-label">Training adherence</span>
                <b>{readout.dates.length > 0 ? Math.round((readout.trainingDays / readout.dates.length) * 100) : 0}%</b>
                <small>{plural(readout.trainingDays, 'active day')} from real training</small>
              </div>
              <div className="fl-readoutstat">
                <span className="fl-label">Days remaining</span>
                <b>{Math.max(0, active.durationDays - dayN)}</b>
                <small>{finished ? 'Window finished' : `Day ${dayN} of ${active.durationDays}`}</small>
              </div>
            </div>

            <ArmMap experiment={active} state={lab} today={today} />
            <p className="fl-note fl-note--tiny">Arm map: teal = Arm A, orange = Arm B · ringed day = today · dot = checked in.</p>
          </section>

          <section aria-labelledby="fl-compare-title">
            <div className="fl-sectionhead">
              <h2 id="fl-compare-title" className="fl-h2">Outcome comparison</h2>
              <p className="fl-note">Scores are 1 (rough) to 5 (peak), grouped by the arm recorded at check-in.</p>
            </div>
            <div className="fl-compare">
              {readout.arms.map(armStats => {
                const isA = armStats.arm === 'A'
                return (
                  <article key={armStats.arm} className={cx('fl-armresult', isA ? 'fl-armresult--a' : 'fl-armresult--b')}>
                    <header className="fl-armresult__head">
                      <span className="fl-armresult__letter" aria-hidden="true">{armStats.arm}</span>
                      <div>
                        <p className="fl-label">Arm {armStats.arm}</p>
                        <h3>{armLabel(active, armStats.arm)}</h3>
                      </div>
                      <span className="fl-armresult__n">{plural(armStats.checkIns, 'check-in')}</span>
                    </header>
                    <div className="fl-armresult__score">
                      <b>{armStats.average !== null ? armStats.average.toFixed(1) : '—'}</b>
                      <span>average outcome<br />of 5</span>
                    </div>
                    <dl className="fl-armresult__meta">
                      <div><dt>Days in arm</dt><dd>{armStats.days}</dd></div>
                      <div><dt>Active days</dt><dd>{armStats.activeDays}</dd></div>
                      <div><dt>Check-ins</dt><dd>{armStats.checkIns}</dd></div>
                    </dl>
                  </article>
                )
              })}
            </div>
            <div className="fl-compare__verdict">
              <p><b>Read so far:</b> {readoutSentence(readout.arms, active)}</p>
              <p className="fl-note">
                {minArm < 2 || totalCheckIns < 4
                  ? `Small sample: ${plural(readout.arms[0].checkIns, 'check-in')} on Arm A and ${plural(readout.arms[1].checkIns, 'check-in')} on Arm B. Treat any difference as a clue, not proof.`
                  : `Still a single-person notebook: ${plural(readout.arms[0].checkIns, 'check-in')} on Arm A vs ${plural(readout.arms[1].checkIns, 'check-in')} on Arm B. Repeated weeks matter more than one good day.`}
              </p>
              <p className="fl-warning">
                <b>Confounders to keep in mind:</b> sleep, stress, training load, illness and life events all move how you feel. Try to change only one thing between Arm A and Arm B, and note anything unusual in the field note.
              </p>
            </div>
          </section>

          <WeekGrid
            experiment={active}
            state={lab}
            weekStart={viewStart}
            today={today}
            activityByDate={activityByDate}
            onWeekStart={setViewStart}
          />
        </>
      ) : null}

      <section aria-labelledby="fl-notebooks-title">
        <div className="fl-sectionhead">
          <h2 id="fl-notebooks-title" className="fl-h2">All notebooks</h2>
          <Link to="/fieldlab" className="fl-link">Start a new experiment in Experiment →</Link>
        </div>
        {lab.experiments.length === 0 ? (
          <p className="fl-note">No experiments yet. Open one from the Experiment page.</p>
        ) : (
          <ul className="fl-notebooks">
            {[...lab.experiments].sort((a, b) => Number(b.id === lab.activeId) - Number(a.id === lab.activeId) || b.startDate.localeCompare(a.startDate)).map(item => {
              const isActive = item.id === lab.activeId && item.status === 'active'
              const count = lab.checkIns.filter(entry => entry.experimentId === item.id).length
              return (
                <li key={item.id} className={cx('fl-notebook', isActive && 'is-active')}>
                  <div className="fl-notebook__main">
                    <div className="fl-notebook__title">
                      <h3>{item.name}</h3>
                      {isActive ? <span className="fl-pill fl-pill--teal">Active now</span> : <span className="fl-pill">{item.status === 'ended' ? outcomeLabel(item.outcome, item) : 'Paused'}</span>}
                    </div>
                    <p className="fl-note">
                      {fmt(item.startDate, { day: 'numeric', month: 'short', year: 'numeric' })} → {fmt(item.endedOn ?? experimentEndDate(item), { day: 'numeric', month: 'short', year: 'numeric' })} · {plural(item.durationDays, 'day')} · {plural(count, 'check-in')}
                    </p>
                    <p className="fl-notebook__arms"><span>A · {item.armA}</span><span>B · {item.armB}</span></p>
                  </div>
                  <div className="fl-notebook__actions">
                    {isActive ? (
                      <button
                        type="button"
                        className="fl-btn fl-btn--ghost fl-btn--small"
                        onClick={() => { setEndOutcome('inconclusive'); setEndTarget(item) }}
                      >
                        End…
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="fl-btn fl-btn--small"
                        onClick={() => setSwitchTarget(item)}
                        aria-label={item.status === 'ended' ? `Reopen and switch to ${item.name}` : `Switch to ${item.name}`}
                      >
                        {item.status === 'ended' ? 'Reopen as active' : 'Switch to'}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <ModeModal
        open={endTarget !== null}
        onOpenChange={(next) => { if (!next) setEndTarget(null) }}
        eyebrow="Close protocol"
        title={endTarget ? `End “${endTarget.name}”?` : 'End experiment'}
        description="The notebook closes with today’s date. Check-ins, tags and history stay saved to your account and cached on this device, and you can reopen it later."
        size="sm"
        footer={(
          <>
            <button type="button" className="md-btn md-btn--ghost" onClick={() => setEndTarget(null)}>Cancel</button>
            <button
              type="button"
              className="md-btn"
              onClick={() => { if (endTarget) endExperiment(endTarget, endOutcome) }}
              data-testid="fl-end-confirm"
            >
              End experiment
            </button>
          </>
        )}
      >
        {endTarget ? (
          <fieldset className="fl-outcomes">
            <legend className="md-label">What did you conclude?</legend>
            <label className={cx('fl-outcome', endOutcome === 'A' && 'is-on')}>
              <input type="radio" name="fl-outcome-choice" checked={endOutcome === 'A'} onChange={() => setEndOutcome('A')} />
              <span><b>Arm A worked</b><small>{endTarget.armA}</small></span>
            </label>
            <label className={cx('fl-outcome', endOutcome === 'B' && 'is-on')}>
              <input type="radio" name="fl-outcome-choice" checked={endOutcome === 'B'} onChange={() => setEndOutcome('B')} />
              <span><b>Arm B worked</b><small>{endTarget.armB}</small></span>
            </label>
            <label className={cx('fl-outcome', endOutcome === 'inconclusive' && 'is-on')}>
              <input type="radio" name="fl-outcome-choice" checked={endOutcome === 'inconclusive'} onChange={() => setEndOutcome('inconclusive')} />
              <span><b>Inconclusive</b><small>Not enough signal, or too many confounders.</small></span>
            </label>
          </fieldset>
        ) : null}
      </ModeModal>

      <ModeModal
        open={switchTarget !== null}
        onOpenChange={(next) => { if (!next) setSwitchTarget(null) }}
        eyebrow="Switch protocol"
        title={switchTarget ? `Switch to “${switchTarget.name}”?` : 'Switch protocol'}
        description={active
          ? `“${active.name}” will be closed today without a verdict. Its check-ins and tags stay in your notebook.`
          : 'This reopens the chosen notebook as your active experiment. Its old verdict is cleared so you can keep testing.'}
        size="sm"
        footer={(
          <>
            <button type="button" className="md-btn md-btn--ghost" onClick={() => setSwitchTarget(null)}>Cancel</button>
            <button
              type="button"
              className="md-btn"
              onClick={() => { if (switchTarget) switchExperiment(switchTarget) }}
              data-testid="fl-switch-confirm"
            >
              {active ? 'Switch experiment' : 'Reopen as active'}
            </button>
          </>
        )}
      >
        {switchTarget ? (
          <p className="fl-note">
            {switchTarget.armA} vs {switchTarget.armB} · {plural(switchTarget.durationDays, 'day')} · started {fmt(switchTarget.startDate, { day: 'numeric', month: 'short', year: 'numeric' })}.
          </p>
        ) : null}
      </ModeModal>
    </article>
  )
}
