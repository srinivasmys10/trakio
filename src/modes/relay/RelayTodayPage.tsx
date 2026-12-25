import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../../components/toastContext'
import { useMode } from '../ModeContext'
import type { ModeExercise, ModeSlot } from '../data'
import { BuildDayDialog, ExerciseDetailDialog } from '../ui'
import { cx, fmt, plural } from '../format'
import { CrewAddDialog, GoalBar, GoalDialog, JerseyAvatar, type CrewDraft } from './RelayShared'
import { cheerCount, useRelayBoard, weekPassCount } from './relayData'
import {
  MAX_CREW,
  crewName,
  newMemberId,
  type CrewMember,
  type RelayGoal,
} from './storage'

function MySlot({
  slot,
  busy,
  onToggle,
  onOpen,
}: {
  slot: ModeSlot
  busy: boolean
  onToggle: () => void
  onOpen: (exercise: ModeExercise) => void
}) {
  return (
    <li className={cx('rl-slot', slot.done && 'is-done')}>
      <button
        type="button"
        role="checkbox"
        aria-checked={slot.done}
        aria-label={`${slot.exercise.name}: ${slot.done ? 'done' : 'not done'}`}
        className="rl-tick"
        onClick={onToggle}
        disabled={busy}
      />
      <button type="button" className="rl-slot__name" onClick={() => onOpen(slot.exercise)}>
        {slot.exercise.name}
        <small>{slot.sets} × {slot.reps}</small>
      </button>
    </li>
  )
}

export function RelayTodayPage() {
  const { today, userId, displayName } = useMode()
  const toast = useToast()
  const board = useRelayBoard(today, userId)
  const { relay, updateRelay, plan, runs, weekStart } = board
  const [addOpen, setAddOpen] = useState(false)
  const [goalOpen, setGoalOpen] = useState(false)
  const [builder, setBuilder] = useState<string | null>(null)
  const [detail, setDetail] = useState<ModeExercise | null>(null)

  const day = plan.dayFor(today)
  const doneToday = day.slots.filter(slot => slot.done).length
  const passesThisWeek = weekPassCount(relay, weekStart)
  const lastPass = [...relay.passes].reverse().find(entry => entry.date >= weekStart)

  const participants = ['me', ...relay.members.map(member => member.id)]
  const holderIndex = Math.max(0, participants.indexOf(relay.batonHolder))
  const nextId = participants[(holderIndex + 1) % participants.length]
  const holderName = crewName(relay.members, relay.batonHolder)
  const nextName = crewName(relay.members, nextId)

  const joinRelay = () => {
    updateRelay(prev => ({ ...prev, joined: true }))
    toast({
      title: 'You’re in the relay',
      description: 'Your real training now counts toward this local weekly goal.',
      tone: 'success',
    })
  }

  const passBaton = () => {
    if (!relay.joined) {
      joinRelay()
      return
    }
    if (relay.members.length === 0) {
      toast({
        title: 'No teammates to pass to yet',
        description: 'Add a crew member to the roster, then pass the baton.',
        tone: 'info',
      })
      return
    }
    const fromName = holderName
    const targetId = nextId
    const targetName = nextName
    updateRelay(prev => ({
      ...prev,
      batonHolder: targetId,
      passes: [...prev.passes, { date: today, from: prev.batonHolder, to: targetId }].slice(-80),
    }))
    toast({
      title: targetId === 'me' ? 'Baton is back with you' : `Baton passed to ${targetName}`,
      description: `${fromName} → ${targetName} · recorded on this device only. Tell them in real life.`,
      tone: 'success',
    })
  }

  const addMember = (draft: CrewDraft) => {
    if (relay.members.length >= MAX_CREW) {
      toast({ title: 'The roster is full', description: `A local crew holds up to ${MAX_CREW} teammates.`, tone: 'error' })
      return
    }
    const used = new Set(relay.members.map(member => member.color))
    let color = 0
    while (color < 5 && used.has(color)) color += 1
    const member: CrewMember = {
      id: newMemberId(),
      name: draft.name,
      role: draft.role,
      sessionsTarget: draft.sessionsTarget,
      kmTarget: draft.kmTarget,
      color,
      joinedOn: today,
      doneDates: [],
    }
    updateRelay(prev => ({ ...prev, members: [...prev.members, member] }))
    setAddOpen(false)
    toast({
      title: `${draft.name} joined the roster`,
      description: `${plural(draft.sessionsTarget, 'session')} & ${draft.kmTarget.toFixed(1)} km a week · your local note only, saved on this device.`,
      tone: 'success',
    })
  }

  const removeMember = (member: CrewMember) => {
    const index = relay.members.findIndex(item => item.id === member.id)
    const previousCheer = relay.cheers[member.id]
    updateRelay(prev => {
      const members = prev.members.filter(item => item.id !== member.id)
      const cheers = { ...prev.cheers }
      delete cheers[member.id]
      return {
        ...prev,
        members,
        cheers,
        batonHolder: prev.batonHolder === member.id ? 'me' : prev.batonHolder,
      }
    })
    toast({
      title: `${member.name} left the roster`,
      description: 'Removed on this device.',
      tone: 'info',
      action: {
        label: 'Undo',
        onAction: () => updateRelay(prev => {
          if (prev.members.some(item => item.id === member.id) || prev.members.length >= MAX_CREW) return prev
          const members = [...prev.members]
          members.splice(Math.min(index, members.length), 0, member)
          const cheers = previousCheer ? { ...prev.cheers, [member.id]: previousCheer } : prev.cheers
          const restoresBaton = relay.batonHolder === member.id && prev.batonHolder === 'me'
          return { ...prev, members, cheers, batonHolder: restoresBaton ? member.id : prev.batonHolder }
        }),
      },
    })
  }

  const toggleMemberToday = (member: CrewMember) => {
    updateRelay(prev => ({
      ...prev,
      members: prev.members.map(item => {
        if (item.id !== member.id) return item
        const has = item.doneDates.includes(today)
        return {
          ...item,
          doneDates: has
            ? item.doneDates.filter(date => date !== today)
            : [...item.doneDates, today].sort(),
        }
      }),
    }))
  }

  const cheer = (member: CrewMember) => {
    const next = cheerCount(relay, member.id, weekStart) + 1
    updateRelay(prev => ({
      ...prev,
      cheers: { ...prev.cheers, [member.id]: { count: next, weekStart } },
    }))
    toast({
      title: `Cheered ${member.name}`,
      description: `${plural(next, 'cheer')} this week — saved locally.`,
      tone: 'success',
    })
  }

  const setGoalUnit = (goal: RelayGoal) => {
    if (goal === relay.goal) return
    updateRelay(prev => ({ ...prev, goal }))
  }

  const saveGoal = (goal: RelayGoal, target: number) => {
    updateRelay(prev => ({
      ...prev,
      goal,
      targets: { ...prev.targets, [goal]: target },
    }))
    setGoalOpen(false)
    toast({
      title: 'Local crew goal updated',
      description: goal === 'km' ? `${target.toFixed(1)} km this week.` : `${plural(target, 'session')} this week.`,
      tone: 'success',
    })
  }

  const unitShort = relay.goal === 'km' ? 'km' : 'sessions'

  return (
    <article className="rl-page" aria-labelledby="rl-today-title">
      <header className="rl-hero">
        <div className="rl-hero__copy">
          <p className="rl-kicker">Baton · {fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 id="rl-today-title" className="rl-display">
            Carry the baton,
            <br />
            <em>{displayName.split(/\s+/)[0]}.</em>
          </h1>
          <p className="rl-lede">
            A personal baton board for the people you actually train with. Your sessions count from real Trakio training;
            your crew’s done-days and baton passes are notes you keep by hand on this device — teammates never sign in, nothing syncs.
          </p>
        </div>
        <dl className="rl-scoreboard">
          <div>
            <dt>Roster</dt>
            <dd>{relay.members.length + 1}<small>crew</small></dd>
          </div>
          <div>
            <dt>Baton</dt>
            <dd className="rl-scoreboard__name">{holderName}</dd>
          </div>
          <div>
            <dt>Local progress</dt>
            <dd>{board.pct}<small>%</small></dd>
          </div>
        </dl>
      </header>

      <div className="rl-layout">
        <div className="rl-col-main">
          <section className="rl-card rl-goal" aria-labelledby="rl-goal-title">
            <div className="rl-card__head">
              <div>
                <p className="rl-kicker rl-kicker--ink">Local weekly goal</p>
                <h2 id="rl-goal-title" className="rl-h2">{board.target > 0 ? 'One local target.' : 'Set a local target.'}</h2>
              </div>
              <div className="rl-seg" role="group" aria-label="Goal unit">
                <button
                  type="button"
                  className={cx('rl-seg__btn', relay.goal === 'sessions' && 'is-on')}
                  aria-pressed={relay.goal === 'sessions'}
                  onClick={() => setGoalUnit('sessions')}
                >
                  Sessions
                </button>
                <button
                  type="button"
                  className={cx('rl-seg__btn', relay.goal === 'km' && 'is-on')}
                  aria-pressed={relay.goal === 'km'}
                  onClick={() => setGoalUnit('km')}
                >
                  Kilometres
                </button>
              </div>
            </div>
            <div className="rl-goal__numbers">
              <div className="rl-goal__big">
                <b>{relay.goal === 'km' ? board.combined.toFixed(1) : Math.round(board.combined)}</b>
                <span>/ {relay.goal === 'km' ? board.target.toFixed(1) : board.target} {unitShort}</span>
              </div>
              <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={() => setGoalOpen(true)}>
                Edit target
              </button>
            </div>
            <GoalBar goal={relay.goal} myValue={board.myValue} crewValue={board.crewValue} target={board.target} celebrate />
            <p className="rl-note">
              You contribute real active days or logged run km this week. The rest is a local estimate from done-days you toggle by hand for your crew.
              {relay.goal === 'km' ? ' Crew km is spread evenly from each member’s weekly km commitment across their committed sessions.' : ''}
            </p>
          </section>

          <section className="rl-card rl-baton" aria-labelledby="rl-baton-title">
            <div className="rl-baton__rail" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="rl-baton__main">
              <p className="rl-kicker rl-kicker--ink">Baton status</p>
              <h2 id="rl-baton-title" className="rl-h2">
                {relay.joined
                  ? relay.batonHolder === 'me'
                    ? 'The baton is with you.'
                    : `The baton is with ${holderName}.`
                  : 'Join the relay to take the baton.'}
              </h2>
              <p className="rl-note">
                {lastPass
                  ? `Last handoff: ${crewName(relay.members, lastPass.from)} → ${crewName(relay.members, lastPass.to)} on ${fmt(lastPass.date, { weekday: 'short', day: 'numeric', month: 'short' })}. ${plural(passesThisWeek, 'pass')} this week.`
                  : 'No baton passes yet this week. Passing is a one-tap record on this device — the real handoff is up to you.'}
              </p>
              <div className="rl-baton__actions">
                {relay.joined ? (
                  <button type="button" className="rl-btn rl-btn--orange" onClick={passBaton}>
                    {relay.members.length === 0
                      ? 'Pass the baton'
                      : nextId === 'me'
                        ? 'Loop the baton back to you'
                        : `Pass baton → ${nextName}`}
                  </button>
                ) : (
                  <button type="button" className="rl-btn" onClick={joinRelay}>
                    Join this week’s relay
                  </button>
                )}
                <Link to="/relay/board" className="rl-btn rl-btn--ghost">Open Crew Board →</Link>
              </div>
            </div>
            <div className="rl-baton__badge" aria-hidden="true">
              <span>RELAY</span>
              <b>{relay.joined ? '●' : '○'}</b>
              <span>{passesThisWeek} / wk</span>
            </div>
          </section>

          <section aria-labelledby="rl-roster-title">
            <div className="rl-sectionhead">
              <div>
                <p className="rl-kicker rl-kicker--ink">The crew</p>
                <h2 id="rl-roster-title" className="rl-h2">Roster &amp; today’s leg</h2>
              </div>
              <button
                type="button"
                className="rl-btn rl-btn--small"
                onClick={() => setAddOpen(true)}
                disabled={relay.members.length >= MAX_CREW}
                title={relay.members.length >= MAX_CREW ? 'Roster full' : undefined}
              >
                + Add crew member
              </button>
            </div>
            {relay.members.length === 0 ? (
              <div className="rl-card rl-empty">
                <p className="rl-empty__title">The clubhouse is quiet.</p>
                <p className="rl-note">
                  Add the people you actually train with — up to {MAX_CREW} teammates — then tap done by hand when they finish a session.
                  Teammates never sign in or see this; it’s your private local club notebook.
                </p>
                <button type="button" className="rl-btn rl-btn--orange" onClick={() => setAddOpen(true)}>
                  Add your first teammate
                </button>
              </div>
            ) : (
              <ul className="rl-roster">
                {relay.members.map(member => {
                  const isDone = member.doneDates.includes(today)
                  const cheers = cheerCount(relay, member.id, weekStart)
                  const holdsBaton = relay.joined && relay.batonHolder === member.id
                  return (
                    <li key={member.id} className={cx('rl-member', isDone && 'is-done', holdsBaton && 'has-baton')}>
                      <JerseyAvatar member={member} />
                      <div className="rl-member__id">
                        <b>{member.name}</b>
                        <small>
                          {member.role ? `${member.role} · ` : ''}
                          {plural(member.sessionsTarget, 'session')} &amp; {member.kmTarget.toFixed(1)} km / wk
                        </small>
                      </div>
                      <div className="rl-member__today">
                        <button
                          type="button"
                          className={cx('rl-checkbtn', isDone && 'is-on')}
                          aria-pressed={isDone}
                          aria-label={`${isDone ? 'Unmark' : 'Mark'} ${member.name}'s session done today`}
                          onClick={() => toggleMemberToday(member)}
                        >
                          {isDone ? '✓ Done today' : 'Mark done today'}
                        </button>
                        <button
                          type="button"
                          className="rl-cheer"
                          onClick={() => cheer(member)}
                          aria-label={`Cheer ${member.name}; ${plural(cheers, 'cheer')} this week`}
                        >
                          👏 Cheer{cheers > 0 ? ` · ${cheers}` : ''}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="rl-member__remove"
                        onClick={() => removeMember(member)}
                        aria-label={`Remove ${member.name} from the roster`}
                        title="Remove (you can undo)"
                      >
                        ×
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {relay.members.length > 0 ? (
              <p className="rl-note rl-note--tiny">
                Done counts for {fmt(today, { day: 'numeric', month: 'short' })} only. Change other days on the{' '}
                <Link to="/relay/board" className="rl-link">Local Crew Board</Link>. Each done day you tick is worth {relay.goal === 'km' ? 'their per-session km share' : 'one session'} toward your local target.
              </p>
            ) : null}
          </section>
        </div>

        <aside className="rl-col-side">
          <section className="rl-card rl-training" aria-labelledby="rl-training-title">
            <div className="rl-card__head">
              <div>
                <p className="rl-kicker rl-kicker--ink">Your leg today</p>
                <h2 id="rl-training-title" className="rl-h2 rl-h2--sm">Today’s training</h2>
              </div>
              <span className="rl-counter">{doneToday}/{day.slots.length}</span>
            </div>
            {plan.week.isError ? (
              <p className="rl-note" role="alert">
                {plan.week.error}{' '}
                <button type="button" className="rl-link" onClick={() => void plan.week.refetch()}>Try again</button>
              </p>
            ) : plan.week.isPending ? (
              <p className="rl-note" role="status">Loading your plan…</p>
            ) : day.slots.length === 0 ? (
              <p className="rl-note">No exercises planned today. Build a session or take the rest day — both are part of the relay.</p>
            ) : (
              <ol className="rl-slots">
                {day.slots.map(slot => (
                  <MySlot
                    key={slot.id}
                    slot={slot}
                    busy={plan.isBusy(slot.id)}
                    onToggle={() => plan.toggle(slot)}
                    onOpen={setDetail}
                  />
                ))}
              </ol>
            )}
            <div className="rl-actions">
              <button type="button" className="rl-btn rl-btn--small" onClick={() => setBuilder(today)}>
                {day.slots.length > 0 ? 'Add exercise' : 'Build today'}
              </button>
              {day.slots.length > 0 ? (
                <button
                  type="button"
                  className="rl-btn rl-btn--ghost rl-btn--small"
                  onClick={() => plan.setComplete(today, !day.complete)}
                  disabled={plan.completing}
                >
                  {day.complete ? 'Reopen day' : 'Day complete'}
                </button>
              ) : null}
            </div>
            <p className="rl-note rl-note--tiny">
              Real activity on this day counts as your contribution, whether or not you tick every exercise.
            </p>
          </section>

          <section className="rl-card rl-longcard" aria-labelledby="rl-long-title">
            <p className="rl-kicker rl-kicker--ink">Long Run</p>
            <h2 id="rl-long-title" className="rl-h2 rl-h2--sm">
              {runs.loading
                ? 'Reading the road…'
                : runs.raceDate && runs.daysToRace !== null
                  ? runs.daysToRace > 0
                    ? `${plural(runs.daysToRace, 'day')} to race day.`
                    : runs.daysToRace === 0 ? 'Race day is today.' : 'The race has come and gone.'
                  : runs.active ? 'Base miles, noted locally.' : 'No race on the calendar.'}
            </h2>
            <p className="rl-note">
              {runs.error
                ? runs.error
                : runs.active
                  ? `${runs.planName} · ${runs.pct}% complete. You’ve logged ${board.myWeekKm.toFixed(1)} km this week.`
                  : `You’ve logged ${board.myWeekKm.toFixed(1)} km this week. Start a plan or log a free run to add to your local km total.`}
            </p>
            <Link to="/relay/longrun" className="rl-btn rl-btn--block">Open Long Run →</Link>
          </section>

          <section className="rl-card rl-clubnote" aria-label="How Relay stores data">
            <b>Local club notebook</b>
            <p>
              Roster, baton passes, cheers and goals stay in this browser profile only. Teammates do not have accounts and cannot see this.
              Your training numbers come from real Trakio plan and run logs, and nothing here syncs or is sent automatically.
            </p>
          </section>
        </aside>
      </div>

      {addOpen ? (
        <CrewAddDialog
          open
          count={relay.members.length}
          onClose={() => setAddOpen(false)}
          onAdd={addMember}
        />
      ) : null}
      {goalOpen ? (
        <GoalDialog
          open
          goal={relay.goal}
          target={board.target}
          onClose={() => setGoalOpen(false)}
          onSave={saveGoal}
        />
      ) : null}
      <BuildDayDialog plan={plan} date={builder} onClose={() => setBuilder(null)} />
      <ExerciseDetailDialog exercise={detail} onClose={() => setDetail(null)} />
    </article>
  )
}
