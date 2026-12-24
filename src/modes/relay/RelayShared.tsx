import { useState } from 'react'
import { ModeModal } from '../ui'
import { cx, plural } from '../format'
import { JERSEY_NAMES, type CrewMember, type RelayGoal } from './storage'

export interface CrewDraft {
  name: string
  role: string
  sessionsTarget: number
  kmTarget: number
}

function unitValue(goal: RelayGoal, value: number): string {
  return goal === 'km' ? `${value.toFixed(1)} km` : plural(Math.round(value), 'session')
}

export function JerseyAvatar({ member, size = 'md' }: { member: Pick<CrewMember, 'name' | 'color'>; size?: 'sm' | 'md' | 'lg' }) {
  const initials = member.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('') || '?'
  const label = JERSEY_NAMES[((member.color % 6) + 6) % 6]
  return (
    <span
      className={cx('rl-jersey', `rl-jersey--${((member.color % 6) + 6) % 6}`, `rl-jersey--${size}`)}
      title={`${member.name} · ${label} jersey`}
      aria-hidden="true"
    >
      {initials}
    </span>
  )
}

export function GoalBar({
  goal,
  myValue,
  crewValue,
  target,
  celebrate = false,
}: {
  goal: RelayGoal
  myValue: number
  crewValue: number
  target: number
  celebrate?: boolean
}) {
  const total = Math.round((myValue + crewValue) * 10) / 10
  const safeTarget = Math.max(1, target)
  const myPct = Math.min(100, (myValue / safeTarget) * 100)
  const crewPct = Math.min(Math.max(0, 100 - myPct), (crewValue / safeTarget) * 100)
  const reached = total >= target && target > 0
  const description = `${unitValue(goal, total)} of ${unitValue(goal, target)} — you ${unitValue(goal, myValue)}, local crew notes ${unitValue(goal, crewValue)}`
  return (
    <div className={cx('rl-goalbar', celebrate && reached && 'is-reached')}>
      <div
        className="rl-goalbar__track"
        role="progressbar"
        aria-label="Local weekly relay goal"
        aria-valuemin={0}
        aria-valuemax={Math.max(safeTarget, total)}
        aria-valuenow={total}
        aria-valuetext={description}
      >
        <i className="rl-goalbar__mine" style={{ width: `${myPct}%` }} />
        <i className="rl-goalbar__crew" style={{ width: `${crewPct}%` }} />
      </div>
      <div className="rl-goalbar__meta">
        <span><i className="rl-dot rl-dot--mine" aria-hidden="true" /> You · {unitValue(goal, myValue)}</span>
        <span><i className="rl-dot rl-dot--crew" aria-hidden="true" /> Local crew · {unitValue(goal, crewValue)}</span>
        <b>{Math.round((total / safeTarget) * 100)}%</b>
      </div>
    </div>
  )
}

export function GoalDialog({
  open,
  goal,
  target,
  onClose,
  onSave,
}: {
  open: boolean
  goal: RelayGoal
  target: number
  onClose: () => void
  onSave: (goal: RelayGoal, target: number) => void
}) {
  const [draftGoal, setDraftGoal] = useState<RelayGoal>(goal)
  const [value, setValue] = useState(String(target))
  const [error, setError] = useState<string | null>(null)

  if (!open) return null

  const submit = () => {
    const parsed = Number(value)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a goal above zero.')
      return
    }
    if (draftGoal === 'sessions' && parsed > 200) {
      setError('Keep the weekly session goal at 200 or below.')
      return
    }
    if (draftGoal === 'km' && parsed > 2000) {
      setError('Keep the weekly distance goal at 2,000 km or below.')
      return
    }
    setError(null)
    onSave(draftGoal, draftGoal === 'sessions' ? Math.round(parsed) : Math.round(parsed * 10) / 10)
  }

  return (
    <ModeModal
      open={open}
      onOpenChange={(next) => { if (!next) onClose() }}
      eyebrow="Local weekly goal"
      title="Set your local board target"
      description="Pick what you track with your local crew this week and how far the baton needs to travel. Saved on this device only; nothing is sent to teammates."
      size="sm"
      footer={(
        <>
          <button type="button" className="md-btn md-btn--ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="md-btn" onClick={submit} data-testid="rl-goal-submit">Save goal</button>
        </>
      )}
    >
      <div className="md-form-grid">
        <div className="md-field md-field--full">
          <span>Measure the week in</span>
          <div className="rl-seg" role="group" aria-label="Goal unit">
            <button
              type="button"
              className={cx('rl-seg__btn', draftGoal === 'sessions' && 'is-on')}
              aria-pressed={draftGoal === 'sessions'}
              onClick={() => { setDraftGoal('sessions'); setValue(String(draftGoal === 'sessions' ? value : 18)) }}
            >
              Sessions
            </button>
            <button
              type="button"
              className={cx('rl-seg__btn', draftGoal === 'km' && 'is-on')}
              aria-pressed={draftGoal === 'km'}
              onClick={() => { setDraftGoal('km'); setValue(String(draftGoal === 'sessions' ? '80' : value)) }}
            >
              Kilometres
            </button>
          </div>
        </div>
        <label className="md-field md-field--full">
          <span>{draftGoal === 'sessions' ? 'Local crew goal (sessions this week)' : 'Local crew goal (kilometres this week)'}</span>
          <input
            type="number"
            min={draftGoal === 'sessions' ? 1 : 0.5}
            max={draftGoal === 'sessions' ? 200 : 2000}
            step={draftGoal === 'sessions' ? 1 : 0.5}
            inputMode="decimal"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoFocus
          />
        </label>
      </div>
      {error ? <p className="md-error" role="alert">{error}</p> : null}
    </ModeModal>
  )
}

export function CrewAddDialog({
  open,
  count,
  onClose,
  onAdd,
}: {
  open: boolean
  count: number
  onClose: () => void
  onAdd: (draft: CrewDraft) => void
}) {
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [sessionsTarget, setSessions] = useState(3)
  const [kmTarget, setKm] = useState('15')
  const [error, setError] = useState<string | null>(null)

  if (!open) return null

  const submit = () => {
    if (!name.trim()) {
      setError('Give your teammate a name.')
      return
    }
    const km = Number(kmTarget)
    if (!Number.isFinite(km) || km < 0 || km > 300) {
      setError('Weekly kilometres should be between 0 and 300.')
      return
    }
    if (sessionsTarget < 1 || sessionsTarget > 7) {
      setError('Weekly sessions should be between 1 and 7.')
      return
    }
    setError(null)
    onAdd({
      name: name.trim(),
      role: role.trim(),
      sessionsTarget,
      kmTarget: Math.round(km * 10) / 10,
    })
  }

  return (
    <ModeModal
      open={open}
      onOpenChange={(next) => { if (!next) onClose() }}
      eyebrow={`Roster · ${count} member${count === 1 ? '' : 's'}`}
      title="Add a teammate to your local board"
      description="Names, commitments and toggles stay on this device under your profile. Teammates do not sign in and cannot see this; nothing is sent to them."
      footer={(
        <>
          <button type="button" className="md-btn md-btn--ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="md-btn" onClick={submit} data-testid="rl-member-submit">Add to roster</button>
        </>
      )}
    >
      <div className="md-form-grid">
        <label className="md-field md-field--full">
          <span>Name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder="e.g. Priya" autoFocus />
        </label>
        <label className="md-field md-field--full">
          <span>Leg or note (optional)</span>
          <input value={role} onChange={(event) => setRole(event.target.value)} maxLength={40} placeholder="e.g. anchor leg · 10K in autumn" />
        </label>
        <div className="md-field">
          <span>Sessions per week</span>
          <div className="rl-stepper" role="group" aria-label="Weekly session commitment">
            <button
              type="button"
              className="rl-stepper__btn"
              onClick={() => setSessions(value => Math.max(1, value - 1))}
              disabled={sessionsTarget <= 1}
              aria-label="Decrease weekly sessions"
            >
              −
            </button>
            <b aria-live="polite">{sessionsTarget}</b>
            <button
              type="button"
              className="rl-stepper__btn"
              onClick={() => setSessions(value => Math.min(7, value + 1))}
              disabled={sessionsTarget >= 7}
              aria-label="Increase weekly sessions"
            >
              +
            </button>
          </div>
        </div>
        <label className="md-field">
          <span>Kilometres per week</span>
          <input
            type="number"
            min={0}
            max={300}
            step={0.5}
            inputMode="decimal"
            value={kmTarget}
            onChange={(event) => setKm(event.target.value)}
          />
        </label>
      </div>
      <p className="rl-fineprint">
        A member’s done-days count one session each; for kilometre goals their weekly km is spread evenly across their committed sessions.
      </p>
      {error ? <p className="md-error" role="alert">{error}</p> : null}
    </ModeModal>
  )
}
