import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../../components/toastContext'
import { useMode } from '../ModeContext'
import { entryLine, logLine, type RunPlan } from '../data'
import { FreeRunDialog, ModeModal, RunLogDialog, StartPlanDialog } from '../ui'
import type { FreeRun } from '../../lib/running'
import { DOW_SHORT, cx, fmt, plural } from '../format'
import { sessionTargets, type ModeRunSession } from '../marathon'
import { GoalBar, GoalDialog } from './RelayShared'
import { useRelayBoard } from './relayData'
import { kmPerDoneDay, memberWeekKm, type RelayGoal } from './storage'

function SessionRow({
  session,
  runs,
  onLog,
}: {
  session: ModeRunSession
  runs: RunPlan
  onLog: (session: ModeRunSession) => void
}) {
  const done = runs.isDone(session.date)
  return (
    <li className={cx('rl-runrow', done && 'is-done', session.isRest && 'is-rest')}>
      <span className="rl-runrow__day">
        <b>{DOW_SHORT[session.dayOfWeek - 1]}</b>
        <small>{fmt(session.date, { day: 'numeric', month: 'short' })}</small>
      </span>
      <span className="rl-runrow__main">
        <b>{session.title}</b>
        <small>{session.isRest ? 'Rest and recover' : done ? logLine(runs, session.date) || 'Done' : sessionTargets(session)}</small>
      </span>
      {session.isRest ? (
        <span className="rl-runrow__rest">Rest</span>
      ) : (
        <button
          type="button"
          className="rl-btn rl-btn--small"
          onClick={() => onLog(session)}
          aria-label={`${done ? 'Edit run log' : 'Log run'} for ${session.title}`}
        >
          {done ? 'Edit log' : 'Log run'}
        </button>
      )}
    </li>
  )
}

export function RelayLongRunPage() {
  const { today, userId } = useMode()
  const toast = useToast()
  const board = useRelayBoard(today, userId)
  const { relay, updateRelay, runs, weekStart, dates } = board
  const [logSession, setLogSession] = useState<ModeRunSession | null>(null)
  const [freeOpen, setFreeOpen] = useState(false)
  const [editingFree, setEditingFree] = useState<FreeRun | null>(null)
  const [startingPlan, setStartingPlan] = useState<string | null>(null)
  const [goalOpen, setGoalOpen] = useState(false)
  const [stopOpen, setStopOpen] = useState(false)

  const weekInfo = runs.active ? runs.weekInfo(runs.currentWeek) : null
  const weekSessions = runs.active ? runs.sessionsForWeek(runs.currentWeek) : []
  const plannedWeekKm = weekInfo?.weeklyKm ?? 0
  const kmTarget = relay.targets.km
  const myKm = board.myWeekKm
  const crewKm = board.crewKm
  const combinedKm = Math.round((myKm + crewKm) * 10) / 10

  const entries = useMemo(() => runs.history.slice(0, 10), [runs.history])

  const findSession = (date: string): ModeRunSession | null =>
    runs.sessions.find(session => session.date === date) ?? null

  const editHistoryEntry = (entry: (typeof runs.history)[number]) => {
    if (entry.freeRun) {
      setEditingFree(entry.freeRun)
      return
    }
    const session = findSession(entry.date)
    if (session) setLogSession(session)
    else toast({ title: 'No session to edit', description: 'This run came from a plan that is no longer active.', tone: 'info' })
  }

  const deleteHistoryEntry = (entry: (typeof runs.history)[number]) => {
    if (entry.freeRun) void runs.deleteFreeRun(entry.freeRun)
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

  const makeGoalKm = () => {
    updateRelay(prev => ({ ...prev, goal: 'km' }))
    toast({ title: 'Local board is counting kilometres', description: 'This device’s weekly board now tracks km for you and your recorded crew.', tone: 'success' })
  }

  const confirmStop = () => {
    setStopOpen(false)
    void runs.stop()
  }

  const raceState = (() => {
    if (runs.loading) return { title: 'Finding the start line…', big: '…', caption: 'Reading your running plan.' }
    if (runs.raceDate && runs.daysToRace !== null) {
      const d = runs.daysToRace
      if (d > 0) {
        return {
          title: 'Race day countdown',
          big: String(d),
          caption: `${plural(d, 'day')} to ${runs.planName} race day · ${fmt(runs.raceDate, { weekday: 'long', day: 'numeric', month: 'long' })}`,
        }
      }
      if (d === 0) return { title: 'Race day', big: '0', caption: `Today is race day for ${runs.planName}. Go get it.` }
      return {
        title: 'Race day has passed',
        big: String(Math.abs(d)),
        caption: `${plural(Math.abs(d), 'day')} since race day · ${fmt(runs.raceDate, { weekday: 'long', day: 'numeric', month: 'long' })}`,
      }
    }
    if (runs.active) {
      return {
        title: 'On the road',
        big: `${runs.pct}%`,
        caption: `${runs.planName} is ${runs.done} of ${runs.total} sessions in. ${weekInfo ? `This week: ${weekInfo.focus}.` : ''}`,
      }
    }
    return {
      title: 'No race on the calendar',
      big: '—',
      caption: 'Start a running plan below and race day will count down here.',
    }
  })()

  return (
    <article className="rl-page" aria-labelledby="rl-longrun-title">
      <header className="rl-hero">
        <div className="rl-hero__copy">
          <p className="rl-kicker">Long Run · your local club’s road</p>
          <h1 id="rl-longrun-title" className="rl-display">
            One long road,
            <br />
            <em>noted locally.</em>
          </h1>
          <p className="rl-lede">
            Your real running plan sets the race-day countdown. Your logged week and the crew done-days you toggle by hand push
            this local kilometre target. Teammates never sign in and nothing syncs; your own km always comes from real run logs.
          </p>
        </div>
        <dl className="rl-scoreboard">
          <div><dt>Your week</dt><dd>{myKm.toFixed(1)}<small>km</small></dd></div>
          <div><dt>Crew (manual est.)</dt><dd>{crewKm.toFixed(1)}<small>km</small></dd></div>
          <div><dt>Run logs</dt><dd>{runs.history.length}</dd></div>
        </dl>
      </header>

      {runs.error ? (
        <div className="rl-card rl-error" role="alert">
          <p>{runs.error}</p>
          <button type="button" className="rl-btn rl-btn--small" onClick={() => void runs.refetch()}>Try again</button>
        </div>
      ) : null}

      <div className="rl-longrun__top">
        <section className="rl-card rl-race" aria-labelledby="rl-race-title">
          <p className="rl-kicker rl-kicker--ink">{raceState.title}</p>
          <div className="rl-race__big">
            <b>{raceState.big}</b>
            {runs.active && runs.raceDate && runs.daysToRace !== null && runs.daysToRace > 0 ? <span>days</span> : null}
          </div>
          <h2 id="rl-race-title" className="rl-h2 rl-h2--sm">{runs.active ? runs.planName : 'Plan a route to race day'}</h2>
          <p className="rl-note">{raceState.caption}</p>
          {runs.active ? (
            <>
              <div
                className="rl-race__bar"
                role="progressbar"
                aria-label="Running plan completion"
                aria-valuemin={0}
                aria-valuemax={runs.total || 1}
                aria-valuenow={runs.done}
              >
                <i style={{ width: `${Math.max(runs.pct, 1)}%` }} />
              </div>
              <div className="rl-race__meta">
                <span><b>{runs.currentWeek}</b> / {runs.totalWeeks} week</span>
                <span>{weekInfo ? `${weekInfo.phase} · ${weekInfo.focus}` : runs.template?.goal ?? ''}</span>
              </div>
              <div className="rl-actions">
                <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={() => setStopOpen(true)}>
                  Stop plan
                </button>
                <button type="button" className="rl-btn rl-btn--small" onClick={() => setFreeOpen(true)}>
                  Log a free run
                </button>
              </div>
            </>
          ) : (
            <div className="rl-actions">
              <button type="button" className="rl-btn rl-btn--small" onClick={() => setFreeOpen(true)}>
                Log a free run
              </button>
              {runs.catalogue[0] ? (
                <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={() => setStartingPlan(runs.catalogue[0].id)}>
                  Start a plan
                </button>
              ) : null}
            </div>
          )}
        </section>

        <section className="rl-card rl-kmgoal" aria-labelledby="rl-kmgoal-title">
          <div className="rl-card__head">
            <div>
              <p className="rl-kicker rl-kicker--ink">Local crew kilometre target</p>
              <h2 id="rl-kmgoal-title" className="rl-h2">
                {combinedKm.toFixed(1)} <span className="rl-h2__of">/ {kmTarget.toFixed(1)} km</span>
              </h2>
            </div>
            <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={() => setGoalOpen(true)}>
              Edit km goal
            </button>
          </div>
          <GoalBar goal="km" myValue={myKm} crewValue={crewKm} target={kmTarget} celebrate />
          <div className="rl-kmgoal__split">
            <div>
              <span className="rl-label">Your week</span>
              <b>{myKm.toFixed(1)} km</b>
              <small>logged runs since {fmt(weekStart, { day: 'numeric', month: 'short' })}</small>
            </div>
            <div>
              <span className="rl-label">Plan this week</span>
              <b>{runs.active ? `${plannedWeekKm.toFixed(1)} km` : '—'}</b>
              <small>{runs.active ? `${runs.weekInfo(runs.currentWeek)?.phase ?? 'Plan'} · week ${runs.currentWeek}` : 'No active plan'}</small>
            </div>
            <div>
              <span className="rl-label">Crew estimate (manual)</span>
              <b>{crewKm.toFixed(1)} km</b>
              <small>spread across {plural(relay.members.length, 'member')}’ done-days</small>
            </div>
          </div>
          <p className="rl-note rl-note--tiny">
            Crew km is a local estimate from the done-days you toggle by hand, using each member’s weekly km commitment spread across their session target. Your km comes only from real run logs this week; nothing is fetched from teammates.
          </p>
          {relay.goal !== 'km' ? (
            <div className="rl-kmgoal__switch">
              <span className="rl-note rl-note--tiny">Your local Crew Board is currently counting sessions.</span>
              <button type="button" className="rl-link" onClick={makeGoalKm}>Switch the board to km</button>
            </div>
          ) : null}
        </section>
      </div>

      <div className="rl-layout">
        <div className="rl-col-main">
          <section aria-labelledby="rl-weekrun-title">
            <div className="rl-sectionhead">
              <div>
                <p className="rl-kicker rl-kicker--ink">Your training week</p>
                <h2 id="rl-weekrun-title" className="rl-h2">This week’s plan</h2>
              </div>
              <button type="button" className="rl-btn rl-btn--small" onClick={() => setFreeOpen(true)}>+ Log a free run</button>
            </div>
            {runs.loading && !runs.active ? (
              <div className="rl-card" role="status"><p className="rl-note">Loading your running plan…</p></div>
            ) : !runs.active ? (
              <div className="rl-card rl-empty">
                <p className="rl-empty__title">No running plan active.</p>
                <p className="rl-note">
                  Pick a plan from the catalogue below to get a race-day countdown and a week by week log — or keep it casual
                  with free runs, which still add to your local board’s own km.
                </p>
                <button type="button" className="rl-btn rl-btn--orange" onClick={() => setFreeOpen(true)}>Log a free run</button>
              </div>
            ) : (
              <div className="rl-card rl-runplan">
                <div className="rl-runplan__head">
                  <div>
                    <p className="rl-kicker rl-kicker--ink">
                      Week {runs.currentWeek} of {runs.totalWeeks} · {weekInfo?.phase ?? 'Plan'}
                    </p>
                    <h3 className="rl-h3">{runs.planName}</h3>
                  </div>
                  <span className="rl-counter">{runs.done}/{runs.total}</span>
                </div>
                {weekSessions.length === 0 ? (
                  <p className="rl-note">No sessions scheduled in this week of the plan.</p>
                ) : (
                  <ul className="rl-runrows">
                    {weekSessions.map(session => (
                      <SessionRow key={session.date} session={session} runs={runs} onLog={setLogSession} />
                    ))}
                  </ul>
                )}
                <p className="rl-note rl-note--tiny">
                  Logging a run updates your real Trakio running history, plan progress and your own km total on this local board.
                </p>
              </div>
            )}
          </section>

          <section aria-labelledby="rl-relayrun-title">
            <div className="rl-sectionhead">
              <div>
                <p className="rl-kicker rl-kicker--ink">Crew on your local board</p>
                <h2 id="rl-relayrun-title" className="rl-h2">Who’s run this week</h2>
              </div>
              <Link to="/relay" className="rl-link">Manage roster →</Link>
            </div>
            {relay.members.length === 0 ? (
              <div className="rl-card rl-empty">
                <p className="rl-note">No crew noted yet. Add teammates on the Baton page and mark their done-days by hand — their km is only a local estimate.</p>
              </div>
            ) : (
              <ul className="rl-crewkm">
                {relay.members.map(member => {
                  const km = memberWeekKm(member, dates)
                  const done = member.doneDates.filter(date => dates.includes(date)).length
                  return (
                    <li key={member.id} className="rl-crewkm__row">
                      <span className={cx('rl-dot', `rl-dot--j${((member.color % 6) + 6) % 6}`)} aria-hidden="true" />
                      <div className="rl-crewkm__id">
                        <b>{member.name}</b>
                        <small>{plural(done, 'done day')} × ~{kmPerDoneDay(member).toFixed(1)} km</small>
                      </div>
                      <b className="rl-crewkm__num">{km.toFixed(1)} km</b>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="rl-relayhistory-title">
            <div className="rl-sectionhead">
              <div>
                <p className="rl-kicker rl-kicker--ink">Evidence log</p>
                <h2 id="rl-relayhistory-title" className="rl-h2">Recent runs</h2>
              </div>
              <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={() => setFreeOpen(true)}>
                Log free run
              </button>
            </div>
            {runs.history.length === 0 ? (
              <div className="rl-card rl-empty">
                <p className="rl-note">No runs logged yet. Log a run and it joins your real history and your own km on this local board.</p>
              </div>
            ) : (
              <ul className="rl-runhistory">
                {entries.map(entry => (
                  <li key={entry.key} className="rl-runhistory__row">
                    <span className="rl-runhistory__date">{fmt(entry.date, { day: 'numeric', month: 'short' })}</span>
                    <span className="rl-runhistory__main">
                      <b>{entry.title}</b>
                      <small>{entryLine(entry)}</small>
                    </span>
                    <span className="rl-runhistory__actions">
                      <button
                        type="button"
                        className="rl-btn rl-btn--ghost rl-btn--small"
                        onClick={() => editHistoryEntry(entry)}
                        aria-label={`Edit ${entry.title} on ${entry.date}`}
                      >
                        Edit
                      </button>
                      {entry.freeRun ? (
                        <button
                          type="button"
                          className="rl-btn rl-btn--ghost rl-btn--small"
                          onClick={() => deleteHistoryEntry(entry)}
                          aria-label={`Delete free run on ${entry.date}`}
                        >
                          Delete
                        </button>
                      ) : (
                        <span className="rl-pill">Plan</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {runs.history.length > 10 ? (
              <p className="rl-note rl-note--tiny">Showing the 10 most recent of {plural(runs.history.length, 'run')}.</p>
            ) : null}
          </section>
        </div>

        <aside className="rl-col-side">
          <section className="rl-card" aria-labelledby="rl-catalogue-title">
            <div className="rl-cardhead">
              <div>
                <p className="rl-kicker rl-kicker--ink">Start line</p>
                <h2 id="rl-catalogue-title" className="rl-h2 rl-h2--sm">Running plans</h2>
              </div>
            </div>
            {runs.catalogue.length === 0 ? (
              <p className="rl-note">The plan catalogue is unavailable right now.</p>
            ) : (
              <ul className="rl-catalogue">
                {runs.catalogue.map(plan => {
                  const isActive = runs.template?.id === plan.id
                  return (
                    <li key={plan.id} className={cx('rl-catrow', isActive && 'is-active')}>
                      <div className="rl-catrow__main">
                        <b>{plan.name}</b>
                        <small>{plan.goal} · {plural(plan.weeks, 'week')} · {plan.level}</small>
                        <p className="rl-note rl-note--tiny">{plan.description}</p>
                      </div>
                      <button
                        type="button"
                        className={cx('rl-btn rl-btn--small', isActive && 'rl-btn--ghost')}
                        onClick={() => setStartingPlan(plan.id)}
                        aria-label={isActive ? `Restart ${plan.name}` : `Start ${plan.name}`}
                      >
                        {isActive ? 'Restart' : 'Start'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <p className="rl-note rl-note--tiny">
              Starting another plan replaces the active one. Stopping keeps your progress if you pick it up again.
            </p>
          </section>

          <section className="rl-card rl-clubnote" aria-label="How Long Run counts kilometres">
            <b>What counts on the road</b>
            <p>
              Your km: real run logs for the current Monday–Sunday week. Crew km: a manual estimate from the done-days you toggle on this device, clearly labelled as an estimate. No runs, crew names, goals or toggles are uploaded or synced anywhere.
            </p>
          </section>
        </aside>
      </div>

      <RunLogDialog runs={runs} session={logSession} eyebrow="Relay Long Run" onClose={() => setLogSession(null)} />
      <FreeRunDialog
        runs={runs}
        open={freeOpen || editingFree !== null}
        run={editingFree}
        onClose={() => { setFreeOpen(false); setEditingFree(null) }}
      />
      <StartPlanDialog runs={runs} planId={startingPlan} onClose={() => setStartingPlan(null)} />
      {goalOpen ? (
        <GoalDialog
          open
          goal="km"
          target={kmTarget}
          onClose={() => setGoalOpen(false)}
          onSave={saveGoal}
        />
      ) : null}
      <ModeModal
        open={stopOpen}
        onOpenChange={(next) => { if (!next) setStopOpen(false) }}
        eyebrow="Stop running plan"
        title={runs.active ? `Stop ${runs.planName}?` : 'Stop running plan'}
        description="No more sessions will be scheduled. Your progress is kept if you start the same plan again, and your run history stays intact."
        size="sm"
        footer={(
          <>
            <button type="button" className="md-btn md-btn--ghost" onClick={() => setStopOpen(false)}>Keep running</button>
            <button type="button" className="md-btn md-btn--danger" onClick={confirmStop} data-testid="rl-stop-confirm">
              Stop plan
            </button>
          </>
        )}
      >
        <p className="rl-note">
          This only stops the plan — your local board, recorded crew and km target are untouched.
        </p>
      </ModeModal>
    </article>
  )
}
