import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useExerciseLibrary } from '../../hooks/useExerciseLibrary'
import { useToast } from '../../components/toastContext'
import { useMode } from '../ModeContext'
import { logLine, useRunPlan, useWeekPlan, type ModeExercise, type ModeSlot, type RunPlan, type WeekPlan } from '../data'
import { BuildDayDialog, ExerciseDetailDialog, ModeModal, RunLogDialog } from '../ui'
import { cx, fmt, plural } from '../format'
import { sessionTargets, type ModeRunSession } from '../marathon'
import {
  LAB_TEMPLATES,
  activeExperiment,
  armForDay,
  armLabel,
  experimentDay,
  experimentEndDate,
  experimentFinished,
  newExperimentId,
  outcomeLabel,
  scoreWord,
  useLabState,
  type Arm,
  type ArmMode,
  type LabCheckIn,
  type LabExperiment,
} from './storage'

// ─── Create experiment dialog ────────────────────────────────────────────────

interface DraftExperiment {
  name: string
  hypothesis: string
  armA: string
  armB: string
  durationDays: number
  focus: string
}

function CreateExperimentDialog({
  open,
  onClose,
  onCreate,
}: {
  open: boolean
  onClose: () => void
  onCreate: (draft: DraftExperiment) => void
}) {
  const [name, setName] = useState('')
  const [hypothesis, setHypothesis] = useState('')
  const [armA, setArmA] = useState('Arm A')
  const [armB, setArmB] = useState('Arm B')
  const [duration, setDuration] = useState('14')
  const [focus, setFocus] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    const days = Number(duration)
    if (!name.trim()) { setError('Give the experiment a name.'); return }
    if (!armA.trim() || !armB.trim()) { setError('Name both arms so the notebook can tell them apart.'); return }
    if (!Number.isFinite(days) || days < 1 || days > 180) { setError('Duration should be between 1 and 180 days.'); return }
    setError(null)
    onCreate({
      name: name.trim(),
      hypothesis: hypothesis.trim(),
      armA: armA.trim(),
      armB: armB.trim(),
      durationDays: Math.round(days),
      focus: focus.trim(),
    })
  }

  return (
    <ModeModal
      open={open}
      onOpenChange={(next) => { if (!next) onClose() }}
      eyebrow="New notebook entry"
      title="Design an experiment"
      description="Pick one variable to change between Arm A and Arm B. Everything is saved to your account and cached on this device."
      footer={(
        <>
          <button type="button" className="md-btn md-btn--ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="md-btn" onClick={submit} data-testid="fl-create-submit">Start experiment</button>
        </>
      )}
    >
      <div className="md-form-grid">
        <label className="md-field md-field--full">
          <span>Experiment name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="e.g. Morning vs evening" />
        </label>
        <label className="md-field md-field--full">
          <span>Hypothesis</span>
          <textarea rows={2} value={hypothesis} maxLength={400} onChange={(event) => setHypothesis(event.target.value)} placeholder="What do you expect to happen, and why?" />
        </label>
        <label className="md-field">
          <span>Arm A label</span>
          <input value={armA} onChange={(event) => setArmA(event.target.value)} maxLength={60} />
        </label>
        <label className="md-field">
          <span>Arm B label</span>
          <input value={armB} onChange={(event) => setArmB(event.target.value)} maxLength={60} />
        </label>
        <label className="md-field">
          <span>Duration (days)</span>
          <input type="number" min={1} max={180} inputMode="numeric" value={duration} onChange={(event) => setDuration(event.target.value)} />
        </label>
        <label className="md-field">
          <span>Prescribed focus (optional)</span>
          <input value={focus} onChange={(event) => setFocus(event.target.value)} maxLength={300} placeholder="What stays constant?" />
        </label>
      </div>
      {error ? <p className="md-error" role="alert">{error}</p> : null}
    </ModeModal>
  )
}

// ─── Active experiment card ──────────────────────────────────────────────────

function ActiveExperimentCard({
  experiment,
  armMode,
  arm,
  day,
  finished,
  checkIn,
  taggedNames,
  today,
  onScore,
  onSaveNote,
  onArmMode,
}: {
  experiment: LabExperiment
  armMode: ArmMode
  arm: Arm
  day: number
  finished: boolean
  checkIn: LabCheckIn | undefined
  taggedNames: string[]
  today: string
  onScore: (score: number, note: string) => void
  onSaveNote: (note: string) => void
  onArmMode: (mode: ArmMode) => void
}) {
  const [note, setNote] = useState(() => checkIn?.note ?? '')
  const [noteSaved, setNoteSaved] = useState(false)
  const endDate = experimentEndDate(experiment)
  const currentLabel = armLabel(experiment, arm)
  const pct = Math.round((day / experiment.durationDays) * 100)

  const handleScore = (score: number) => {
    onScore(score, note)
    setNoteSaved(false)
  }
  const handleNote = () => {
    if (!checkIn) return
    onSaveNote(note)
    setNoteSaved(true)
  }

  return (
    <section className="fl-card fl-experiment" aria-labelledby="fl-exp-title">
      <div className="fl-card__tape" aria-hidden="true" />
      <header className="fl-experiment__head">
        <div>
          <p className="fl-eyebrow">Active experiment · {fmt(experiment.startDate, { day: 'numeric', month: 'short' })} → {fmt(endDate, { day: 'numeric', month: 'short' })}</p>
          <h2 id="fl-exp-title" className="fl-exp-title">{experiment.name}</h2>
        </div>
        <span className={cx('fl-armchip', `fl-armchip--${arm.toLowerCase()}`)} aria-label={`Current arm ${arm}: ${currentLabel}`}>
          <b>{arm}</b>
          <span>{currentLabel}</span>
        </span>
      </header>

      {experiment.hypothesis ? (
        <blockquote className="fl-hypothesis">
          <span aria-hidden="true">H₁</span>
          {experiment.hypothesis}
        </blockquote>
      ) : null}

      <div className="fl-dayrow">
        <div className="fl-dayrow__count">
          <span className="fl-label">Protocol day</span>
          <b>{day}<small> / {experiment.durationDays}</small></b>
        </div>
        <div className="fl-dayrow__bar" role="progressbar" aria-label="Experiment progress" aria-valuemin={1} aria-valuemax={experiment.durationDays} aria-valuenow={day}>
          <i style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
        <div className="fl-dayrow__alt" role="group" aria-label="Arm alternation">
          <button
            type="button"
            className={cx('fl-minitab', armMode === 'weekly' && 'is-on')}
            aria-pressed={armMode === 'weekly'}
            onClick={() => onArmMode('weekly')}
          >
            Weekly arms
          </button>
          <button
            type="button"
            className={cx('fl-minitab', armMode === 'daily' && 'is-on')}
            aria-pressed={armMode === 'daily'}
            onClick={() => onArmMode('daily')}
          >
            Daily arms
          </button>
        </div>
      </div>

      {finished ? (
        <p className="fl-complete" role="status">
          Protocol window complete on {fmt(endDate, { day: 'numeric', month: 'short' })}.{' '}
          <Link to="/fieldlab/protocol">Review the readout in Protocol →</Link>
        </p>
      ) : null}

      <div className="fl-prescribed">
        <div>
          <p className="fl-label">Prescribed focus</p>
          <p className="fl-prescribed__text">
            {experiment.focus || `Follow your planned training, then rate how this ${armMode === 'weekly' ? 'week’s arm' : 'day’s arm'} feels.`}
          </p>
        </div>
        <div className="fl-prescribed__arms">
          <span className={cx('fl-armbadge', arm === 'A' && 'is-current')}>
            <i>A</i> {experiment.armA}
          </span>
          <span className={cx('fl-armbadge', arm === 'B' && 'is-current')}>
            <i>B</i> {experiment.armB}
          </span>
        </div>
      </div>

      {taggedNames.length > 0 ? (
        <div className="fl-prescribed__tags">
          <span className="fl-label">Armory specimens for this arm</span>
          <ul className="fl-taglist">
            {taggedNames.map(name => <li key={name}>{name}</li>)}
          </ul>
          <Link to="/fieldlab/armory" className="fl-link">Manage tags in the Armory →</Link>
        </div>
      ) : (
        <p className="fl-note">
          No exercises tagged for Arm {arm} yet. <Link to="/fieldlab/armory" className="fl-link">Tag specimens in the Armory →</Link>
        </p>
      )}

      <section className="fl-checkin" aria-labelledby="fl-checkin-title">
        <div className="fl-checkin__head">
          <div>
            <h3 id="fl-checkin-title" className="fl-h3">Today’s outcome check-in</h3>
            <p className="fl-note">One tap to score Arm {arm} today. Saved to your account{checkIn ? ' · checked in ✓' : ''}.</p>
          </div>
          <span className="fl-scorestatus" aria-live="polite">
            {checkIn ? `${checkIn.score}/5 · ${scoreWord(checkIn.score)}` : 'Not scored yet'}
          </span>
        </div>
        <div className="fl-scores" role="group" aria-label="Outcome score from 1 (rough) to 5 (peak)">
          {[1, 2, 3, 4, 5].map(score => (
            <button
              key={score}
              type="button"
              className={cx('fl-score', checkIn?.score === score && 'is-on')}
              aria-pressed={checkIn?.score === score}
              aria-label={`Score ${score} out of 5, ${scoreWord(score)}`}
              onClick={() => handleScore(score)}
            >
              <b>{score}</b>
              <small>{scoreWord(score)}</small>
            </button>
          ))}
        </div>
        <label className="fl-notefield">
          <span className="fl-label">Field note (optional)</span>
          <textarea
            rows={2}
            value={note}
            maxLength={400}
            onChange={(event) => { setNote(event.target.value); setNoteSaved(false) }}
            placeholder="Sleep, energy, soreness, anything that could confound today…"
          />
        </label>
        <div className="fl-checkin__actions">
          <button type="button" className="fl-btn" onClick={handleNote} disabled={!checkIn}>
            Save note
          </button>
          <span className="fl-saved" aria-live="polite">
            {!checkIn ? 'Score first to attach a note.' : noteSaved ? 'Note saved ✓' : checkIn.note ? `Saved note: “${checkIn.note}”` : 'Add a note to today’s entry.'}
          </span>
        </div>
        <p className="fl-note fl-note--tiny">
          Checked-in date: {today} · your check-in is saved to your account for this profile.
        </p>
      </section>
    </section>
  )
}

// ─── Today training slot row ────────────────────────────────────────────────

function TrainingSlot({ slot, plan, onOpen }: { slot: ModeSlot; plan: WeekPlan; onOpen: (exercise: ModeExercise) => void }) {
  const busy = plan.isBusy(slot.id)
  return (
    <li className={cx('fl-slot', slot.done && 'is-done')}>
      <button
        type="button"
        role="checkbox"
        aria-checked={slot.done}
        aria-label={`Mark ${slot.exercise.name} ${slot.done ? 'not done' : 'done'}`}
        className="fl-tick"
        onClick={() => plan.toggle(slot)}
        disabled={busy}
      />
      <button type="button" className="fl-slot__name" onClick={() => onOpen(slot.exercise)}>
        {slot.exercise.name}
        <small>{slot.sets} × {slot.reps}</small>
      </button>
      <button
        type="button"
        className="fl-slot__x"
        onClick={() => void plan.remove(slot)}
        disabled={busy}
        aria-label={`Remove ${slot.exercise.name} from today`}
        title="Remove (you can undo)"
      >
        ×
      </button>
    </li>
  )
}

function TodayRun({ runs, onLog }: { runs: RunPlan; onLog: (session: ModeRunSession) => void }) {
  if (runs.loading) return <p className="fl-note">Reading the running plan…</p>
  if (runs.error) {
    return (
      <p className="fl-note" role="alert">
        {runs.error}{' '}
        <button type="button" className="fl-link" onClick={() => void runs.refetch()}>Try again</button>
      </p>
    )
  }
  const run = runs.todays
  if (run) {
    const done = runs.isDone(run.date)
    return (
      <div className="fl-run">
        <div>
          <b>{run.title}</b>
          <p className="fl-note">{done ? `Logged · ${logLine(runs, run.date)}` : sessionTargets(run)}</p>
        </div>
        <button type="button" className="fl-btn fl-btn--small" onClick={() => onLog(run)} aria-label={`${done ? 'Edit run log' : 'Log run'} for ${run.title}`}>
          {done ? 'Edit log' : 'Log run'}
        </button>
      </div>
    )
  }
  if (!runs.active) {
    return (
      <p className="fl-note">
        No running trial active. <Link to="/fieldlab/trials" className="fl-link">Open Trials →</Link>
      </p>
    )
  }
  if (runs.upcoming) {
    return (
      <p className="fl-note">
        Rest from running today. Next: <b>{runs.upcoming.title}</b>, {fmt(runs.upcoming.date, { weekday: 'short', day: 'numeric', month: 'short' })}.
      </p>
    )
  }
  return <p className="fl-note">Every running session in {runs.planName} is logged.</p>
}

// ─── Page ────────────────────────────────────────────────────────────────────

export function FieldLabTodayPage() {
  const { today, userId, displayName } = useMode()
  const toast = useToast()
  const [lab, updateLab] = useLabState(userId)
  const plan = useWeekPlan(today)
  const runs = useRunPlan(today)
  const library = useExerciseLibrary()
  const [createOpen, setCreateOpen] = useState(false)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)

  const active = activeExperiment(lab)
  const day = plan.dayFor(today)
  const doneCount = day.slots.filter(slot => slot.done).length
  const finished = active ? experimentFinished(active, today) : false
  const dayN = active ? experimentDay(active, today) : 1
  const arm: Arm = active ? armForDay(dayN, lab.armMode) : 'A'
  const checkIn = active ? lab.checkIns.find(entry => entry.experimentId === active.id && entry.date === today) : undefined

  const taggedNames = active
    ? Object.entries(lab.tags[active.id] ?? {})
        .filter(([, tag]) => tag === arm || tag === 'both')
        .map(([exerciseId]) => library.exercises.find(ex => ex.id === Number(exerciseId))?.name)
        .filter((name): name is string => Boolean(name))
    : []

  const pastExperiments = lab.experiments.filter(item => item.status === 'ended')

  const startDraft = (draft: DraftExperiment) => {
    const id = newExperimentId()
    updateLab(prev => ({
      ...prev,
      experiments: [
        ...prev.experiments.map(item => (
          item.status === 'active'
            ? { ...item, status: 'ended' as const, endedOn: today, outcome: item.outcome }
            : item
        )),
        {
          id,
          name: draft.name,
          hypothesis: draft.hypothesis,
          armA: draft.armA,
          armB: draft.armB,
          durationDays: draft.durationDays,
          focus: draft.focus,
          startDate: today,
          status: 'active' as const,
          endedOn: null,
          outcome: null,
        },
      ],
      activeId: id,
    }))
    setCreateOpen(false)
    toast({ title: 'Experiment started', description: `${draft.name} · ${plural(draft.durationDays, 'day')} saved to your account.`, tone: 'success' })
  }

  const reopen = (experiment: LabExperiment) => {
    updateLab(prev => ({
      ...prev,
      activeId: experiment.id,
      experiments: prev.experiments.map(item => (
        item.id === experiment.id
          ? { ...item, status: 'active' as const, endedOn: null, outcome: null }
          : item
      )),
    }))
    toast({ title: `${experiment.name} is open again`, description: 'Reopened as the active notebook.', tone: 'success' })
  }

  const recordCheckIn = (experimentId: string, checkArm: Arm, score: number, note: string) => {
    updateLab(prev => ({
      ...prev,
      checkIns: [
        ...prev.checkIns.filter(entry => !(entry.experimentId === experimentId && entry.date === today)),
        { date: today, experimentId, arm: checkArm, score, note: note.slice(0, 400) },
      ],
    }))
  }

  const saveNote = (experimentId: string, note: string) => {
    updateLab(prev => ({
      ...prev,
      checkIns: prev.checkIns.map(entry => (
        entry.experimentId === experimentId && entry.date === today
          ? { ...entry, note: note.slice(0, 400) }
          : entry
      )),
    }))
  }

  const setArmMode = (mode: ArmMode) => {
    updateLab(prev => ({ ...prev, armMode: mode }))
  }

  const addFromTemplate = (template: (typeof LAB_TEMPLATES)[number]) => {
    startDraft({ ...template })
  }

  return (
    <article className="fl-page" aria-labelledby="fl-today-title">
      <header className="fl-pagehead">
        <div>
          <p className="fl-kicker">Experiment · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="fl-today-title" className="fl-display">
            {displayName}’s<br />field notebook.
          </h1>
          <p className="fl-lede">
            {active
              ? `Day ${dayN} of ${active.durationDays} on “${active.name}”. Today’s arm is ${arm} — ${armLabel(active, arm)}.`
              : 'Run a personal experiment on your own training. Start from a template or design one, score how it feels, and read the evidence in Protocol.'}
          </p>
        </div>
        <dl className="fl-pagehead__stats">
          <div><dt>Active</dt><dd>{active ? '1' : '0'}</dd></div>
          <div><dt>Check-ins</dt><dd>{active ? lab.checkIns.filter(entry => entry.experimentId === active.id).length : 0}</dd></div>
          <div><dt>Finished</dt><dd>{pastExperiments.length}</dd></div>
        </dl>
      </header>

      <div className="fl-layout">
        <div className="fl-col-main">
          {active ? (
            <ActiveExperimentCard
              key={`${active.id}-${today}`}
              experiment={active}
              armMode={lab.armMode}
              arm={arm}
              day={dayN}
              finished={finished}
              checkIn={checkIn}
              taggedNames={taggedNames}
              today={today}
              onScore={(score, note) => recordCheckIn(active.id, arm, score, note)}
              onSaveNote={(note) => saveNote(active.id, note)}
              onArmMode={setArmMode}
            />
          ) : (
            <section className="fl-card fl-empty" aria-labelledby="fl-empty-title">
              <p className="fl-eyebrow">No active experiment</p>
              <h2 id="fl-empty-title" className="fl-h2">Open a fresh notebook</h2>
              <p className="fl-lede fl-lede--small">
                Choose a starting protocol. Each one changes one thing (Arm A vs Arm B) while everything else stays put.
              </p>
              <div className="fl-templates">
                {LAB_TEMPLATES.map((template, index) => (
                  <article key={template.name} className={cx('fl-template', `fl-template--${index + 1}`)}>
                    <div className="fl-template__head">
                      <span className="fl-template__no">Protocol 0{index + 1}</span>
                      <span className="fl-template__days">{plural(template.durationDays, 'day')}</span>
                    </div>
                    <h3>{template.name}</h3>
                    <p className="fl-template__hyp">{template.hypothesis}</p>
                    <div className="fl-template__arms">
                      <span><i>A</i> {template.armA}</span>
                      <span><i>B</i> {template.armB}</span>
                    </div>
                    <button type="button" className="fl-btn" onClick={() => addFromTemplate(template)}>
                      Start this template
                    </button>
                  </article>
                ))}
              </div>
              <div className="fl-empty__actions">
                <button type="button" className="fl-btn fl-btn--orange" onClick={() => setCreateOpen(true)}>
                  Design a custom experiment
                </button>
                <span className="fl-note">Saved to your account and cached on this device.</span>
              </div>
            </section>
          )}

          {!active && pastExperiments.length > 0 ? (
            <section className="fl-card" aria-labelledby="fl-past-title">
              <h2 id="fl-past-title" className="fl-h2">Past notebooks</h2>
              <ul className="fl-pastlist">
                {pastExperiments.map(item => (
                  <li key={item.id} className="fl-pastrow">
                    <div>
                      <b>{item.name}</b>
                      <small>{fmt(item.startDate, { day: 'numeric', month: 'short' })} → {fmt(item.endedOn ?? experimentEndDate(item), { day: 'numeric', month: 'short' })} · {outcomeLabel(item.outcome, item)}</small>
                    </div>
                    <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => reopen(item)}>
                      Reopen
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <aside className="fl-col-side">
          <section className="fl-card fl-today" aria-labelledby="fl-training-title">
            <div className="fl-cardhead">
              <div>
                <p className="fl-eyebrow">Real training · {fmt(today, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
                <h2 id="fl-training-title" className="fl-h3">Today’s session</h2>
              </div>
              <span className="fl-count">{doneCount}/{day.slots.length}</span>
            </div>
            {plan.week.isError ? (
              <p className="fl-note" role="alert">
                {plan.week.error}{' '}
                <button type="button" className="fl-link" onClick={() => void plan.week.refetch()}>Try again</button>
              </p>
            ) : plan.week.isPending ? (
              <p className="fl-note" role="status">Loading the day’s plan…</p>
            ) : day.slots.length === 0 ? (
              <p className="fl-note">Nothing on today’s plan yet. Build a session or take the rest day.</p>
            ) : (
              <ol className="fl-slots">
                {day.slots.map(slot => <TrainingSlot key={slot.id} slot={slot} plan={plan} onOpen={setDetail} />)}
              </ol>
            )}
            <div className="fl-actions">
              <button type="button" className="fl-btn fl-btn--small" onClick={() => setBuilder(today)}>
                {day.slots.length ? 'Add exercise' : 'Build today'}
              </button>
              {day.slots.length > 0 ? (
                <>
                  <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => plan.setComplete(today, !day.complete)} disabled={plan.completing}>
                    {day.complete ? 'Reopen day' : 'Day complete'}
                  </button>
                  <button type="button" className="fl-btn fl-btn--ghost fl-btn--small" onClick={() => void plan.wipe(today)} disabled={plan.clearing}>
                    Clear
                  </button>
                </>
              ) : null}
            </div>
          </section>

          <section className="fl-card" aria-labelledby="fl-run-title">
            <div className="fl-cardhead">
              <div>
                <p className="fl-eyebrow">Running trial</p>
                <h2 id="fl-run-title" className="fl-h3">Today’s run</h2>
              </div>
            </div>
            <TodayRun runs={runs} onLog={setLogSession} />
          </section>

          <section className="fl-card fl-protocol-card" aria-labelledby="fl-protocol-link-title">
            <p className="fl-eyebrow">Next step</p>
            <h2 id="fl-protocol-link-title" className="fl-h3">Read the protocol</h2>
            <p className="fl-note">Compare Arm A vs Arm B averages, adherence from real activity and check-ins, and the confounders to keep in mind.</p>
            <Link to="/fieldlab/protocol" className="fl-btn fl-btn--block">Open Protocol →</Link>
          </section>
        </aside>
      </div>

      <CreateExperimentDialog open={createOpen} onClose={() => setCreateOpen(false)} onCreate={startDraft} />
      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
      <RunLogDialog runs={runs} session={logSession} eyebrow="Field Lab trial" onClose={() => setLogSession(null)} />
    </article>
  )
}
