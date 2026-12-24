import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../../components/toastContext'
import { useMode } from '../ModeContext'
import { DOW_SHORT, cx, fmt, plural } from '../format'
import { GoalBar, GoalDialog, JerseyAvatar } from './RelayShared'
import { useRelayBoard } from './relayData'
import {
  buildSharedTemplate,
  kmPerDoneDay,
  memberWeekDone,
  memberWeekKm,
  sharedTemplateText,
  type CrewMember,
  type RelayGoal,
} from './storage'

function MemberCells({
  member,
  dates,
  today,
  onToggle,
}: {
  member: CrewMember
  dates: readonly string[]
  today: string
  onToggle: (member: CrewMember, date: string) => void
}) {
  return (
    <>
      {dates.map(date => {
        const done = member.doneDates.includes(date)
        const future = date > today
        const isToday = date === today
        return (
          <td key={date} className={cx('rl-board__cell', isToday && 'is-today', done && 'is-done')}>
            <button
              type="button"
              className={cx('rl-daybtn', done && 'is-on', future && 'is-future')}
              aria-pressed={done}
              disabled={future}
              onClick={() => onToggle(member, date)}
              aria-label={`${member.name}, ${fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}: ${
                future ? 'future day' : done ? 'done — tap to mark not done' : 'not done — tap to mark done'
              }`}
            >
              <span aria-hidden="true">{future ? '·' : done ? '✓' : ''}</span>
            </button>
          </td>
        )
      })}
    </>
  )
}

export function RelayWeekPage() {
  const { today, userId } = useMode()
  const toast = useToast()
  const board = useRelayBoard(today, userId)
  const { relay, updateRelay, plan, runs, weekStart, dates, activityByDate, myDoneDates } = board
  const runsDoneDates = useMemo(
    () => new Set(runs.history.filter(entry => dates.includes(entry.date)).map(entry => entry.date)),
    [runs.history, dates],
  )
  const [goalOpen, setGoalOpen] = useState(false)

  const todayIndex = dates.indexOf(today)
  const liveTemplate = useMemo(
    () => buildSharedTemplate(today, weekStart, dates, plan, activityByDate, runsDoneDates),
    [today, weekStart, dates, plan, activityByDate, runsDoneDates],
  )
  const shared = relay.sharedTemplate

  const toggleMemberDate = (member: CrewMember, date: string) => {
    if (date > today) return
    updateRelay(prev => ({
      ...prev,
      members: prev.members.map(item => {
        if (item.id !== member.id) return item
        const has = item.doneDates.includes(date)
        return {
          ...item,
          doneDates: has
            ? item.doneDates.filter(value => value !== date)
            : [...item.doneDates, date].sort(),
        }
      }),
    }))
  }

  const copyMyWeek = () => {
    updateRelay(prev => ({ ...prev, sharedTemplate: liveTemplate }))
    toast({
      title: 'Your week is saved on this local board',
      description: 'Stored on this device only — it is not uploaded or sent to teammates.',
      tone: 'success',
    })
  }

  const copyText = () => {
    if (!shared) return
    const text = sharedTemplateText(shared)
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      toast({
        title: 'Clipboard is not available here',
        description: 'Your saved week stays visible on the local board below.',
        tone: 'info',
      })
      return
    }
    void navigator.clipboard.writeText(text)
      .then(() => toast({ title: 'Week copied as text', description: 'Paste it into your own chat by hand — nothing was sent automatically.', tone: 'success' }))
      .catch(() => toast({
        title: 'Could not copy to the clipboard',
        description: 'Your browser blocked clipboard access. The saved copy is still on this device.',
        tone: 'error',
      }))
  }

  const clearShared = () => {
    updateRelay(prev => ({ ...prev, sharedTemplate: null }))
    toast({ title: 'Shareable copy removed', description: 'Removed from this local board.', tone: 'info' })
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

  const crewDone = board.crewSessions
  const totalDone = crewDone + myDoneDates.size
  const unit = relay.goal === 'km' ? 'km' : 'sessions'

  return (
    <article className="rl-page" aria-labelledby="rl-board-title">
      <header className="rl-hero">
        <div className="rl-hero__copy">
          <p className="rl-kicker">Local Crew Board · week of {fmt(weekStart, { day: 'numeric', month: 'long' })}</p>
          <h1 id="rl-board-title" className="rl-display">
            The week,
            <br />
            <em>leg by leg.</em>
          </h1>
          <p className="rl-lede">
            Seven days, one local target. Your row fills itself from real activity and plan completions; your crew’s rows are
            notes you toggle by hand on this device. Teammates never sign in, nothing syncs, and there is no pretend leaderboard.
          </p>
        </div>
        <dl className="rl-scoreboard">
          <div><dt>Done together</dt><dd>{totalDone}<small>legs</small></dd></div>
          <div><dt>Goal</dt><dd>{relay.goal === 'km' ? board.target.toFixed(0) : board.target}<small>{unit}</small></dd></div>
          <div><dt>Days in</dt><dd>{todayIndex >= 0 ? todayIndex + 1 : 7}<small>/ 7</small></dd></div>
        </dl>
      </header>

      <section className="rl-card rl-boardgoal" aria-labelledby="rl-board-progress-title">
        <div className="rl-card__head">
          <div>
            <p className="rl-kicker rl-kicker--ink">Local relay progress</p>
            <h2 id="rl-board-progress-title" className="rl-h2">
              {(relay.goal === 'km' ? board.combined.toFixed(1) : Math.round(board.combined))} of{' '}
              {relay.goal === 'km' ? board.target.toFixed(1) : board.target} {unit} this week
            </h2>
          </div>
          <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={() => setGoalOpen(true)}>
            Edit goal
          </button>
        </div>
        <GoalBar goal={relay.goal} myValue={board.myValue} crewValue={board.crewValue} target={board.target} celebrate />
        <p className="rl-note">
          You: {board.myWeekSessions} active {plural(board.myWeekSessions, 'day')} &amp; {board.myWeekKm.toFixed(1)} km logged.
          Local crew notes: {crewDone} done {plural(crewDone, 'day')} &amp; about {board.crewKm.toFixed(1)} km at their per-session share.
        </p>
      </section>

      <section aria-labelledby="rl-grid-title">
        <div className="rl-sectionhead">
          <div>
            <p className="rl-kicker rl-kicker--ink">Monday to Sunday</p>
            <h2 id="rl-grid-title" className="rl-h2">Your local crew grid</h2>
          </div>
          <Link to="/relay" className="rl-btn rl-btn--ghost rl-btn--small">+ Add crew on Baton</Link>
        </div>
        {plan.week.isError ? (
          <div className="rl-card rl-error" role="alert">
            <p>{plan.week.error}</p>
            <button type="button" className="rl-btn rl-btn--small" onClick={() => void plan.week.refetch()}>Try again</button>
          </div>
        ) : null}
        <div className="rl-card rl-boardwrap">
          <div className="rl-board__scroll">
            <table className="rl-board">
              <caption className="rl-sr">
                Local crew board for the week of {fmt(weekStart, { day: 'numeric', month: 'long', year: 'numeric' })}. Your row comes from real activity; member cells are notes you toggle done by hand up to today.
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="rl-board__who">Leg</th>
                  {dates.map((date, index) => (
                    <th
                      key={date}
                      scope="col"
                      className={cx('rl-board__day', date === today && 'is-today', index > todayIndex && 'is-future')}
                    >
                      <span>{DOW_SHORT[index]}</span>
                      <b>{fmt(date, { day: 'numeric' })}</b>
                      {date === today ? <i>Today</i> : null}
                    </th>
                  ))}
                  <th scope="col" className="rl-board__total">Week</th>
                </tr>
              </thead>
              <tbody>
                <tr className="rl-board__me">
                  <th scope="row" className="rl-board__who">
                    <span className="rl-meavatar" aria-hidden="true">YOU</span>
                    <span>
                      <b>You</b>
                      <small>Real activity + plan</small>
                    </span>
                  </th>
                  {dates.map(date => {
                    const done = myDoneDates.has(date)
                    const slots = plan.dayFor(date).slots.length
                    const activeCount = activityByDate.get(date) ?? 0
                    return (
                      <td key={date} className={cx('rl-board__cell', date === today && 'is-today', done && 'is-done')}>
                        <span
                          className={cx('rl-daymark', done && 'is-on', !done && date > today && 'is-future')}
                          role="img"
                          aria-label={`You, ${fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}: ${
                            date > today ? 'upcoming' : done ? 'active' : 'no activity yet'
                          }`}
                          title={
                            date > today
                              ? 'Upcoming'
                              : done
                                ? `${plural(activeCount, 'logged activity', 'logged activities')}${slots ? ` · ${plural(slots, 'planned exercise')}` : ''}`
                                : plan.week.isPending ? 'Loading your plan…' : 'No activity yet'
                          }
                        >
                          {done ? '✓' : date > today ? '·' : ''}
                        </span>
                      </td>
                    )
                  })}
                  <td className="rl-board__total">
                    <b>{myDoneDates.size}</b>
                    <small>days</small>
                  </td>
                </tr>
                {relay.members.map(member => {
                  const done = memberWeekDone(member, dates)
                  const km = memberWeekKm(member, dates)
                  const holdsBaton = relay.joined && relay.batonHolder === member.id
                  return (
                    <tr key={member.id} className={cx(holdsBaton && 'has-baton')}>
                      <th scope="row" className="rl-board__who">
                        <JerseyAvatar member={member} size="sm" />
                        <span>
                          <b>
                            {member.name}
                            {holdsBaton ? <em className="rl-batontag">baton</em> : null}
                          </b>
                          <small>
                            {plural(member.sessionsTarget, 'session')} / wk · ~{kmPerDoneDay(member).toFixed(1)} km per done day
                          </small>
                        </span>
                      </th>
                      <MemberCells member={member} dates={dates} today={today} onToggle={toggleMemberDate} />
                      <td className="rl-board__total">
                        <b>{done}</b>
                        <small>{relay.goal === 'km' ? `${km.toFixed(1)} km est.` : `/ ${member.sessionsTarget}`}</small>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {relay.members.length === 0 ? (
            <p className="rl-note rl-board__hint">
              Only you on the board so far. <Link to="/relay" className="rl-link">Add crew on the Baton page</Link> to fill the other lanes.
            </p>
          ) : (
            <p className="rl-note rl-board__hint">
              Toggle cells up to today for each teammate. Estimated km uses the member’s weekly km divided evenly across their committed sessions.
            </p>
          )}
        </div>
      </section>

      <section className="rl-template" aria-labelledby="rl-template-title">
        <div className="rl-sectionhead">
          <div>
            <p className="rl-kicker rl-kicker--ink">Share it by hand</p>
            <h2 id="rl-template-title" className="rl-h2">Copy my week to share by hand</h2>
          </div>
          <button type="button" className="rl-btn rl-btn--orange" onClick={copyMyWeek}>
            {shared && shared.weekStart === weekStart ? 'Refresh copy' : 'Save a shareable copy'}
          </button>
        </div>
        <div className="rl-template__grid">
          <article className="rl-card rl-preview" aria-labelledby="rl-live-title">
            <p className="rl-kicker rl-kicker--ink">This week, from your real data</p>
            <h3 id="rl-live-title" className="rl-h3">{liveTemplate.title}</h3>
            <ol className="rl-templatedays">
              {liveTemplate.days.map((day, index) => (
                <li key={day.date} className={cx('rl-templateday', day.done && 'is-done', day.date === today && 'is-today')}>
                  <span>{DOW_SHORT[index]} <small>{fmt(day.date, { day: 'numeric' })}</small></span>
                  <b>{day.label}</b>
                  <i>{day.done ? 'done' : day.date > today ? 'upcoming' : 'open'}</i>
                </li>
              ))}
            </ol>
            <p className="rl-note rl-note--tiny">
              Built from your planned exercises, completed days, real activity and logged runs for this week.
            </p>
          </article>

          <article className="rl-card rl-shared" aria-labelledby="rl-shared-title">
            {shared ? (
              <>
                <div className="rl-shared__head">
                  <div>
                    <p className="rl-kicker rl-kicker--orange">Saved on this local board</p>
                    <h3 id="rl-shared-title" className="rl-h3">{shared.title}</h3>
                    <p className="rl-note rl-note--tiny">
                      {shared.weekStart === weekStart ? 'Copied from this week' : `Captured from week of ${fmt(shared.weekStart, { day: 'numeric', month: 'short' })}`}
                      {' '}· local copy only, visible only in this browser profile.
                    </p>
                  </div>
                  <span className="rl-stamp">{relay.members.length + 1} in crew</span>
                </div>
                <ol className="rl-templatedays">
                  {shared.days.map((day, index) => (
                    <li key={day.date} className={cx('rl-templateday', day.done && 'is-done')}>
                      <span>{DOW_SHORT[index] ?? 'Day'} <small>{fmt(day.date, { day: 'numeric' })}</small></span>
                      <b>{day.label}</b>
                      <i>{day.done ? 'done' : 'open'}</i>
                    </li>
                  ))}
                </ol>
                <div className="rl-actions">
                  <button type="button" className="rl-btn rl-btn--small" onClick={copyText}>Copy as text</button>
                  <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={clearShared}>Remove local copy</button>
                </div>
              </>
            ) : (
              <>
                <p className="rl-kicker rl-kicker--ink">No shareable copy yet</p>
                <h3 id="rl-shared-title" className="rl-h3">A week worth passing on</h3>
                <p className="rl-note">
                  Tap “Save a shareable copy” and your real week lands here as a local keepsake card. There is no server and
                  teammates cannot see it — it never leaves this browser unless you use “Copy as text” and send it yourself.
                </p>
              </>
            )}
          </article>
        </div>
      </section>

      <p className="rl-note rl-note--tiny rl-footnote">
        Local Crew Board notes are stored per profile in this browser only; teammates never see them. Plan and activity hooks read real Trakio data.{' '}
        <Link to="/relay/picks" className="rl-link">See what the club is picking →</Link>
      </p>

      {goalOpen ? (
        <GoalDialog
          open
          goal={relay.goal}
          target={board.target}
          onClose={() => setGoalOpen(false)}
          onSave={saveGoal}
        />
      ) : null}
    </article>
  )
}
