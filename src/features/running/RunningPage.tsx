import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { MarathonDay, MarathonPlanDefinition } from '../../data/marathonPlan'
import {
  LEGACY_MARATHON_ID, RUNNING_PLANS, getRunningPlan, startOptions, type RunningPlanTemplate,
} from '../../data/runningPlans'
import { useAuth } from '../../hooks/useAuth'
import { useToday } from '../../hooks/useToday'
import { useToast } from '../../components/toastContext'
import { DOW_LABELS, daysUntil, formatDateFull, formatDayMonth } from '../../lib/dates'
import { toErrorMessage } from '../../lib/errors'
import type { FreeRun } from '../../lib/running'
import type { RunLog } from '../../lib/runLogs'
import DayCard from './DayCard'
import WeekNav from './WeekNav'
import PlanOverview from './PlanOverview'
import RunForm, { type RunFormValue } from './RunForm'
import { logSummary, runDetailPath, runHistory, totalKm, type RunEntry } from './history'
import RunStats from './RunStats'
import Icon from '../../components/Icon'
import './running.css'
import ImportRunButton from './import/ImportRunButton'
import { personalRecords } from '../../lib/running/bestEfforts'
import { hasHealthConnect } from '../../lib/native/healthConnect'
import { useStartChooser } from './useStartChooser'
import {
  logSession, removeFreeRun, removeSessionLog, restoreFreeRun, saveFreeRun, startPlan, stopPlan, toggleSession,
  useRunningState,
} from './runningStore'

// ─── Running: log any run, or follow a prebuilt plan ─────────────────────────

type Tab = 'week' | 'overview' | 'runs' | 'plans'

const PLAN_TABS: readonly (readonly [Tab, string])[] = [
  ['week', 'Week'],
  ['overview', 'All weeks'],
  ['runs', 'Runs'],
  ['plans', 'Plans'],
]
const NO_PLAN_TABS: readonly (readonly [Tab, string])[] = [
  ['runs', 'Runs'],
  ['plans', 'Plans'],
]

type FormState =
  | { kind: 'free'; run: FreeRun | null }
  | { kind: 'session'; day: MarathonDay }
  | null

const card: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 24, padding: '16px 20px', marginBottom: 12 }
const pill = (active: boolean): React.CSSProperties => ({
  minHeight: 44, padding: '10px 16px', borderRadius: 16, border: active ? '1px solid transparent' : '1px solid var(--border)',
  fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7,
  background: active ? 'var(--green)' : 'var(--surface)',
  color: active ? 'var(--on-accent)' : 'var(--text-primary)',
  textDecoration: 'none', lineHeight: 1.2,
})
const chip: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-input)', borderRadius: 8, padding: '4px 9px' }

function currentWeekNumber(plan: MarathonPlanDefinition, todayISO: string): number {
  for (let i = 0; i < plan.weeks.length; i++) {
    if (todayISO <= plan.weeks[i].days[6].date) return i + 1
  }
  return plan.weeks.length
}

export default function RunningPage() {
  const { user } = useAuth()
  const todayISO = useToday()
  const toast = useToast()
  const state = useRunningState(user?.id ?? null)
  const [searchParams, setSearchParams] = useSearchParams()
  const [form, setForm] = useState<FormState>(null)
  const [starting, setStarting] = useState<RunningPlanTemplate | null>(null)

  const plan = state.plan
  const template = state.enrollment ? getRunningPlan(state.enrollment.planId) : null
  const tabs = plan ? PLAN_TABS : NO_PLAN_TABS
  const rawTab = searchParams.get('tab')
  const tab: Tab = tabs.some(([id]) => id === rawTab) ? (rawTab as Tab) : tabs[0][0]

  const history = useMemo(
    () => runHistory(state.freeRuns, plan, state.done, state.logs, state.activities),
    [state.freeRuns, plan, state.done, state.logs, state.activities],
  )

  const patchParams = useCallback((mutate: (p: URLSearchParams) => void, replace = false) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      mutate(next)
      return next
    }, { replace })
  }, [setSearchParams])

  const setTab = useCallback((next: Tab) => { patchParams(p => { p.set('tab', next) }) }, [patchParams])

  const fail = (title: string, e: unknown) => toast({ title, description: toErrorMessage(e, 'Please try again.'), tone: 'error' })

  const onTabKeyDown = (e: React.KeyboardEvent, current: Tab) => {
    const idx = tabs.findIndex(([id]) => id === current)
    let next: number | null = null
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = tabs.length - 1
    if (next === null) return
    e.preventDefault()
    const nextTab = tabs[next][0]
    setTab(nextTab)
    document.getElementById(`running-tab-${nextTab}`)?.focus()
  }

  // ── Actions ──
  const submitFree = async (value: RunFormValue, run: FreeRun | null) => {
    const noun = value.activityType === 'walk' ? 'Walk' : 'Run'
    try {
      await saveFreeRun(value, run?.id)
      toast({ title: run ? `${noun} updated` : `${noun} logged`, tone: 'success' })
    } catch (e) {
      fail(`Could not save that ${noun.toLowerCase()}`, e)
      throw e
    }
  }

  const submitSession = async (day: MarathonDay, value: RunFormValue) => {
    try {
      await logSession(day.date, { distanceM: value.distanceM, durationS: value.durationS, notes: value.notes })
      toast({ title: 'Run logged', description: day.session.title, tone: 'success' })
    } catch (e) {
      fail('Could not save that run', e)
      throw e
    }
  }

  const deleteFree = (run: FreeRun) => {
    const noun = run.activityType === 'walk' ? 'Walk' : 'Run'
    removeFreeRun(run)
      .then(() => toast({
        title: `${noun} deleted`,
        description: formatDayMonth(run.date),
        tone: 'info',
        action: {
          label: 'Undo',
          onAction: () => {
            restoreFreeRun(run)
              .then(() => toast({ title: `${noun} restored`, tone: 'success' }))
              .catch(e => fail(`Could not restore that ${noun.toLowerCase()}`, e))
          },
        },
      }))
      .catch(e => fail(`Could not delete that ${noun.toLowerCase()}`, e))
  }

  const clearSession = (date: string) => {
    const log = state.logs.get(date)
    removeSessionLog(date)
      .then(() => toast({
        title: 'Session cleared',
        tone: 'info',
        action: {
          label: 'Undo',
          onAction: () => {
            logSession(date, log ? { distanceM: log.distanceM, durationS: log.durationS, notes: log.notes } : { distanceM: null, durationS: null, notes: null })
              .catch(e => fail('Could not restore that session', e))
          },
        },
      }))
      .catch(e => fail('Could not clear that session', e))
  }

  const toggleDay = (day: MarathonDay) => {
    if (day.session.type === 'rest' || day.session.type === 'race') return
    // Unticking a session that has run details would silently drop them; clear it with Undo instead.
    if (state.done.has(day.date) && state.logs.has(day.date)) { clearSession(day.date); return }
    toggleSession(day.date).catch(e => fail('Could not update that session', e))
  }

  const begin = async (next: RunningPlanTemplate, startDate: string) => {
    try {
      await startPlan(next.id, startDate)
      setStarting(null)
      patchParams(p => { p.set('tab', 'week'); p.delete('week') })
      toast({ title: `${next.name} started`, description: `Week 1 starts ${formatDayMonth(startDate)}.`, tone: 'success' })
    } catch (e) {
      fail('Could not start that plan', e)
    }
  }

  const stop = async () => {
    try {
      await stopPlan()
      patchParams(p => { p.set('tab', 'plans'); p.delete('week') })
      toast({ title: 'Plan stopped', description: 'Its progress is kept if you restart it from the same week.', tone: 'info' })
    } catch (e) {
      fail('Could not stop the plan', e)
    }
  }

  if (state.status === 'idle' || (state.status === 'loading' && !plan && state.freeRuns.length === 0)) {
    return <div role="status" className="run-state">Loading your running…</div>
  }

  return (
    <div className="fade-in run-page">
      {state.status === 'error' && (
        <div role="alert" className="run-error">{state.error}</div>
      )}

      {plan && template
        ? <PlanHeader plan={plan} template={template} done={state.done} onLog={() => setForm({ kind: 'free', run: null })} />
        : <NoPlanHeader history={history} onLog={() => setForm({ kind: 'free', run: null })} onBrowse={() => setTab('plans')} />}

      {/* ── Tabs ── */}
      <div role="tablist" aria-label="Running views" className="run-tabs">
        {tabs.map(([t, label]) => (
          <button
            key={t}
            id={`running-tab-${t}`}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls="running-panel"
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
            onKeyDown={e => onTabKeyDown(e, t)}
            className={`run-tab${tab === t ? ' is-active' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div id="running-panel" role="tabpanel" aria-labelledby={`running-tab-${tab}`}>
        {plan && tab === 'week' && (
          <PlanWeek
            plan={plan}
            todayISO={todayISO}
            done={state.done}
            logs={state.logs}
            onToggle={toggleDay}
            onLog={day => setForm({ kind: 'session', day })}
          />
        )}
        {plan && tab === 'overview' && (
          <PlanOverview
            weeks={plan.weeks}
            completed={state.done}
            todayISO={todayISO}
            onSelectWeek={n => patchParams(p => { p.set('tab', 'week'); p.set('week', String(n)) })}
          />
        )}
        {tab === 'runs' && <RunStats history={history} today={todayISO} plan={plan} />}
        {tab === 'runs' && (
          <RunList history={history} onEdit={run => setForm({ kind: 'free', run })} onDelete={deleteFree} onLog={() => setForm({ kind: 'free', run: null })} />
        )}
        {tab === 'plans' && (
          <PlanCatalogue
            activeId={template?.id ?? null}
            activeName={plan?.name ?? null}
            todayISO={todayISO}
            starting={starting}
            onPick={setStarting}
            onStart={(next, date) => void begin(next, date)}
            onStop={() => void stop()}
          />
        )}
      </div>

      {plan && template?.id === LEGACY_MARATHON_ID && tab === 'week' && <PaceReference />}

      {plan && (
        <p className="run-plan-foot">
          Plan start {formatDateFull(plan.startDate)}{template?.hasRace ? ` · Race ${formatDateFull(plan.raceDate)}` : ` · Ends ${formatDateFull(plan.raceDate)}`}
        </p>
      )}

      {form?.kind === 'free' && (
        <RunForm
          title={form.run ? 'Edit run' : 'Log a run'}
          titleWalk={form.run ? 'Edit walk' : 'Log a walk'}
          subtitle="Any run, with or without a plan."
          subtitleWalk="Any walk, with or without a plan."
          today={todayISO}
          initial={form.run}
          initialActivityType={form.run?.activityType ?? 'run'}
          submitLabel={form.run ? 'Save changes' : 'Log run'}
          submitLabelWalk={form.run ? 'Save changes' : 'Log walk'}
          requireMeasure
          onSubmit={value => submitFree(value, form.run)}
          onClose={() => setForm(null)}
        />
      )}
      {form?.kind === 'session' && (
        <RunForm
          title={form.day.session.title}
          subtitle={`${formatDateFull(form.day.date)}${form.day.session.km ? ` · planned ${form.day.session.km} km` : ''}`}
          fixedDate={form.day.date}
          today={todayISO}
          initial={state.logs.get(form.day.date) ?? null}
          submitLabel={state.logs.has(form.day.date) ? 'Save changes' : 'Log & complete'}
          requireMeasure={false}
          onSubmit={value => submitSession(form.day, value)}
          onClose={() => setForm(null)}
        />
      )}
    </div>
  )
}

// ─── Headers ────────────────────────────────────────────────────────────────

function PlanHeader({ plan, template, done, onLog }: {
  plan: MarathonPlanDefinition
  template: RunningPlanTemplate
  done: ReadonlySet<string>
  onLog: () => void
}) {
  const total = plan.weeks.flatMap(w => w.days).filter(d => d.session.type !== 'rest').length
  const doneCount = plan.weeks.flatMap(w => w.days).filter(d => d.session.type !== 'rest' && done.has(d.date)).length
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0
  const days = daysUntil(plan.raceDate)

  return (
    <>
      <section className="run-hero" aria-labelledby="run-plan-title">
        <div className="run-hero__main">
          <p className="run-kicker">Active plan · {template.level}</p>
          <h2 id="run-plan-title" className="run-hero__title">{plan.name}</h2>
          <div className="run-chips">
            <span className="rb-chip rb-chip--accent">{template.goal}</span>
            <span className="rb-chip">{plan.weeks.length} weeks</span>
            <span className="rb-chip">{template.level}</span>
          </div>
          <div className="run-actions">
            <Link to="/record" className="rb-btn"><Icon name="record" size={18} /> Record a run or walk</Link>
            <button type="button" onClick={onLog} className="rb-btn rb-btn--ghost"><Icon name="plus" size={18} /> Log a run or walk</button>
            <ImportRunButton style={pill(false)} />
            {hasHealthConnect() ? <Link to="/health" className="rb-btn rb-btn--ghost"><Icon name="heart" size={18} /> Google Health</Link> : null}
          </div>
        </div>
        {template.hasRace && (
          <div className="run-count" aria-label={days > 0 ? `${days} days to race day` : days === 0 ? 'Race day' : 'Race complete'}>
            <span className="run-count__num">{days > 0 ? days : days === 0 ? '0' : '—'}</span>
            <span className="run-count__label">{days > 0 ? 'days to race' : days === 0 ? 'Race day' : 'Race complete'}</span>
          </div>
        )}
      </section>

      <section className="run-progress" aria-label="Plan progress">
        <div className="run-progress__head">
          <h2 className="run-progress__title">Plan progress</h2>
          <span className="run-progress__meta">{doneCount} of {total} sessions</span>
        </div>
        <div className="run-progress__row">
          <div className="run-progress__pct">{pct}<span>%</span></div>
          <div className="run-progress__track" aria-hidden="true">
            <div className="run-progress__fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </section>
    </>
  )
}

function NoPlanHeader({ history, onLog, onBrowse }: { history: RunEntry[]; onLog: () => void; onBrowse: () => void }) {
  return (
    <section className="run-hero run-hero--plain" aria-labelledby="run-home-title">
      <div className="run-hero__main">
        <p className="run-kicker">Roadbook</p>
        <h2 id="run-home-title" className="run-hero__title">Running</h2>
        <p className="run-hero__lede">
          {history.length > 0
            ? `${history.length} run${history.length === 1 ? '' : 's'} · ${totalKm(history)} km logged. Log another or start a plan.`
            : 'Log any run, or start a prebuilt plan from 5K to marathon.'}
        </p>
        <div className="run-actions">
          <Link to="/record" className="rb-btn"><Icon name="record" size={18} /> Record a run or walk</Link>
          <button type="button" onClick={onLog} className="rb-btn rb-btn--ghost"><Icon name="plus" size={18} /> Log a run or walk</button>
          <ImportRunButton style={pill(false)} />
          {hasHealthConnect() ? <Link to="/health" className="rb-btn rb-btn--ghost"><Icon name="heart" size={18} /> Google Health</Link> : null}
          <button type="button" onClick={onBrowse} className="rb-btn rb-btn--ghost"><Icon name="plans" size={18} /> Browse plans</button>
        </div>
      </div>
      {history.length > 0 && (
        <div className="run-count" aria-label={`${totalKm(history)} kilometres logged`}>
          <span className="run-count__num">{totalKm(history)}</span>
          <span className="run-count__label">km logged</span>
        </div>
      )}
    </section>
  )
}

// ─── Week view ────────────────────────────────────────────────────────────────

function PlanWeek({ plan, todayISO, done, logs, onToggle, onLog }: {
  plan: MarathonPlanDefinition
  todayISO: string
  done: ReadonlySet<string>
  logs: ReadonlyMap<string, RunLog>
  onToggle: (day: MarathonDay) => void
  onLog: (day: MarathonDay) => void
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const currentWeek = currentWeekNumber(plan, todayISO)
  const rawWeek = searchParams.get('week')
  const parsed = rawWeek !== null && /^\d+$/.test(rawWeek) ? Number(rawWeek) : NaN
  const weekNum = Number.isInteger(parsed) && parsed >= 1 && parsed <= plan.weeks.length ? parsed : currentWeek
  const week = plan.weeks[weekNum - 1]

  const setWeekNum = (n: number) => {
    const clamped = Math.min(plan.weeks.length, Math.max(1, n))
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      if (clamped === currentWeek) next.delete('week')
      else next.set('week', String(clamped))
      return next
    })
  }

  const sessions = week.days.filter(d => d.session.type !== 'rest')
  const weekDone = sessions.filter(d => done.has(d.date)).length
  const weekPct = sessions.length > 0 ? Math.round((weekDone / sessions.length) * 100) : 0
  const labels = week.days.map(d => {
    const [y, m, day] = d.date.split('-').map(Number)
    return DOW_LABELS[(new Date(y, m - 1, day).getDay() + 6) % 7]
  })

  return (
    <>
      <WeekNav week={week} totalWeeks={plan.weeks.length} todayISO={todayISO} onPrev={() => setWeekNum(weekNum - 1)} onNext={() => setWeekNum(weekNum + 1)} />
      <div className="run-week-progress">
        <div className="run-week-progress__track" aria-hidden="true">
          <div className="run-week-progress__fill" style={{ width: `${weekPct}%` }} />
        </div>
        <span className="run-week-progress__meta">
          {weekDone}/{sessions.length} sessions
          {weekPct === 100 ? <Icon name="check" size={14} /> : null}
        </span>
      </div>
      <div className="run-week-list">
        {week.days.map((day, i) => {
          const isToday = day.date === todayISO
          return (
            <div key={day.date} className="run-week-day">
              <div className="run-day-label">
                <span className={`run-day-label__dow${isToday ? ' is-today' : ''}`}>{labels[i]}</span>
                <span className="run-day-label__date">{formatDayMonth(day.date)}</span>
                {isToday && <span className="rb-chip rb-chip--accent">Today</span>}
              </div>
              <DayCard
                day={day}
                done={done.has(day.date)}
                todayISO={todayISO}
                onToggle={() => onToggle(day)}
                log={logs.get(day.date) ?? null}
                onLog={day.date <= todayISO ? () => onLog(day) : undefined}
              />
            </div>
          )
        })}
      </div>
      {weekNum !== currentWeek && (
        <button type="button" onClick={() => setWeekNum(currentWeek)} className="rb-btn rb-btn--ghost run-jump">
          Jump to current week
        </button>
      )}
    </>
  )
}

// ─── Runs list ────────────────────────────────────────────────────────────────

function RunList({ history, onEdit, onDelete, onLog }: {
  history: RunEntry[]
  onEdit: (run: FreeRun) => void
  onDelete: (run: FreeRun) => void
  onLog: () => void
}) {
  // M13: personal-record badges from best efforts computed on this device.
  const [prs, setPrs] = useState<Map<string, string[]>>(() => new Map())
  useEffect(() => {
    let cancelled = false
    void import('../../lib/running/effortIndex')
      .then(m => m.loadEffortIndex())
      .then((index) => { if (!cancelled) setPrs(personalRecords(index)) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [history.length])
  if (history.length === 0) {
    return (
      <section className="run-empty">
        <Icon name="running" size={28} />
        <p>No runs or walks yet.</p>
        <button type="button" onClick={onLog} className="rb-btn"><Icon name="plus" size={18} /> Log your first run or walk</button>
      </section>
    )
  }
  return (
    <section className="run-ledger" aria-label="Your runs">
      <header className="run-ledger__head">
        <h2 className="run-ledger__title">Run ledger</h2>
        <span className="run-ledger__count">{history.length} · {totalKm(history)} km</span>
      </header>
      <ul className="run-ledger__list">
        {history.map(entry => {
          const summary = logSummary(entry)
          const detail = runDetailPath(entry)
          const isWalk = entry.activityType === 'walk'
          const pr = entry.activityType === 'run' && entry.activityId ? prs.get(entry.activityId) : undefined
          return (
            <li key={entry.key} className="run-ledger__row">
              <span className="run-ledger__date">{formatDayMonth(entry.date)}</span>
              <span className="run-ledger__main">
                <span className="run-ledger__name">
                  {detail ? <Link to={detail} className="run-ledger__link">{entry.title}</Link> : entry.title}
                </span>
                <span className="run-ledger__meta">
                  {summary || 'Completed'}
                  {entry.notes ? ` · ${entry.notes}` : ''}
                </span>
                {(isWalk || detail || pr || !entry.freeRun) && (
                  <span className="run-ledger__tags">
                    {isWalk && <span className="rb-chip">Walk</span>}
                    {detail && <span className="rb-chip">GPS</span>}
                    {pr && <span className="rb-chip rb-chip--accent" title={`Personal record: ${pr.join(', ')}`}>PR · {pr.join(', ')}</span>}
                    {!entry.freeRun && <span className="rb-chip">Plan</span>}
                  </span>
                )}
              </span>
              {entry.freeRun && (
                <span className="run-ledger__actions">
                  {detail
                    ? <Link to={detail} aria-label={`View run on ${formatDayMonth(entry.date)}`} className="run-icon-link"><Icon name="chevron-right" size={18} /></Link>
                    : <button type="button" aria-label={`Edit ${isWalk ? 'walk' : 'run'} on ${formatDayMonth(entry.date)}`} onClick={() => { if (entry.freeRun) onEdit(entry.freeRun) }} className="run-icon-link"><Icon name="edit" size={17} /></button>}
                  <button type="button" aria-label={`Delete ${isWalk ? 'walk' : 'run'} on ${formatDayMonth(entry.date)}`} onClick={() => { if (entry.freeRun) onDelete(entry.freeRun) }} className="run-icon-link run-icon-link--danger"><Icon name="trash" size={17} /></button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// ─── Plan catalogue ───────────────────────────────────────────────────────────

function PlanCatalogue({ activeId, activeName, todayISO, starting, onPick, onStart, onStop }: {
  activeId: string | null
  activeName: string | null
  todayISO: string
  starting: RunningPlanTemplate | null
  onPick: (plan: RunningPlanTemplate | null) => void
  onStart: (plan: RunningPlanTemplate, startDate: string) => void
  onStop: () => void
}) {
  const { thisWeek, nextWeek } = startOptions(todayISO)
  const [choosingDate, setChoosingDate] = useState(false)
  return (
    <div>
      {RUNNING_PLANS.map(plan => {
        const isActive = plan.id === activeId
        const isPicking = starting?.id === plan.id
        return (
          <article key={plan.id} className={`run-plan${isActive ? ' is-active' : ''}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <h3 className="display" style={{ margin: 0, fontSize: 18, color: 'var(--text-primary)' }}>{plan.name}</h3>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  <span style={{ ...chip, color: 'var(--on-accent)', background: 'var(--green)' }}>{plan.goal}</span>
                  <span style={chip}>{plan.weeks} weeks</span>
                  <span style={chip}>{plan.level}</span>
                  {isActive && <span style={{ ...chip, background: 'var(--amber)', color: 'var(--on-accent)' }}>Current</span>}
                </div>
              </div>
              {!isPicking && (
                <button type="button" onClick={() => { setChoosingDate(false); onPick(plan) }} aria-label={isActive ? `Restart ${plan.name}` : `Start ${plan.name}`} style={pill(!isActive)}>
                  {isActive ? 'Restart' : 'Start'}
                </button>
              )}
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55, margin: '10px 0 0' }}>{plan.description}</p>

            {isPicking && (
              <div role="group" aria-label={`Start ${plan.name}`} style={{ marginTop: 12, padding: 12, borderRadius: 18, background: 'var(--bg-input)' }}>
                <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--text-secondary)' }}>
                  {activeName ? `This replaces ${activeName}. Its progress is kept. ` : ''}Week 1 starts on:
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => onStart(plan, thisWeek)} style={pill(true)}>This week · {formatDayMonth(thisWeek)}</button>
                  <button type="button" onClick={() => onStart(plan, nextWeek)} style={{ ...pill(false), background: 'var(--surface)' }}>Next week · {formatDayMonth(nextWeek)}</button>
                  <button
                    type="button"
                    aria-expanded={choosingDate}
                    onClick={() => setChoosingDate(v => !v)}
                    style={{ ...pill(choosingDate), background: choosingDate ? 'var(--green)' : 'var(--surface)' }}
                  >
                    <Icon name="calendar" size={16} /> Choose a date
                  </button>
                  <button type="button" onClick={() => onPick(null)} style={{ ...pill(false), background: 'transparent' }}>Cancel</button>
                </div>
                {choosingDate && <StartDatePicker plan={plan} todayISO={todayISO} onStart={date => onStart(plan, date)} />}
              </div>
            )}
          </article>
        )
      })}
      {activeId && (
        <button type="button" onClick={onStop} style={{ ...pill(false), width: '100%', background: 'var(--surface)', color: 'var(--red)' }}>
          Stop current plan
        </button>
      )}
    </div>
  )
}

function StartDatePicker({ plan, todayISO, onStart }: {
  plan: RunningPlanTemplate
  todayISO: string
  onStart: (startDate: string) => void
}) {
  const chooser = useStartChooser(plan, todayISO)
  const { choice } = chooser
  const fieldId = `start-date-${plan.id}`
  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <legend className="sr-only">Choose by</legend>
        {(['start', 'race'] as const).map(mode => (
          <label key={mode} style={{ ...pill(chooser.mode === mode), display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 40, padding: '8px 14px', background: chooser.mode === mode ? 'var(--green)' : 'var(--surface)' }}>
            <input type="radio" name={`${fieldId}-mode`} checked={chooser.mode === mode} onChange={() => chooser.setMode(mode)} style={{ accentColor: 'var(--on-accent)' }} />
            {mode === 'start' ? 'Start date' : plan.hasRace ? 'Race date' : 'Finish date'}
          </label>
        ))}
      </fieldset>
      <label htmlFor={fieldId} style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
        {chooser.label}
        <input
          id={fieldId}
          type="date"
          value={chooser.value}
          min={chooser.min}
          max={chooser.max}
          onChange={event => chooser.setValue(event.target.value)}
          aria-describedby={`${fieldId}-result`}
          style={{ minHeight: 44, padding: '10px 14px', borderRadius: 14, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text-primary)', fontSize: 15, fontFamily: 'inherit' }}
        />
      </label>
      <div id={`${fieldId}-result`} aria-live="polite" style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        {choice.error
          ? <span role="alert" style={{ color: 'var(--red)', fontWeight: 700 }}>{choice.error}</span>
          : choice.startDate && choice.endDate
            ? <>Week 1 starts <b>{formatDateFull(choice.startDate)}</b> · {chooser.endLabel.toLowerCase()} <b>{formatDateFull(choice.endDate)}</b> ({plan.weeks} weeks)</>
            : null}
        {choice.note && !choice.error ? <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>{choice.note}</div> : null}
      </div>
      <button
        type="button"
        disabled={!choice.startDate}
        onClick={() => { if (choice.startDate) onStart(choice.startDate) }}
        style={{ ...pill(true), alignSelf: 'flex-start', opacity: choice.startDate ? 1 : 0.5, cursor: choice.startDate ? 'pointer' : 'not-allowed' }}
      >
        Start {plan.name}
      </button>
    </div>
  )
}

// ─── Pace reference (sub-3:30 marathon only) ─────────────────────────────────

function PaceReference() {
  return (
    <section style={{ ...card, marginTop: 20 }}>
      <h2 className="display" style={{ fontSize: 16, color: 'var(--text-primary)', marginBottom: 12, marginTop: 0 }}>Pace Reference</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 6 }}>
        {[
          { label: 'Recovery',  pace: '6:30–7:00/km', color: 'var(--green)' },
          { label: 'Easy',      pace: '5:45–6:15/km', color: 'var(--blue)' },
          { label: 'Aerobic',   pace: '5:30–5:50/km', color: 'var(--purple)' },
          { label: 'Marathon',  pace: '4:58–5:05/km', color: 'var(--red)' },
          { label: 'Threshold', pace: '4:20–4:40/km', color: 'var(--amber)' },
          { label: 'Intervals', pace: '4:00–4:15/km', color: 'var(--red)' },
        ].map(({ label, pace, color }) => (
          <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--bg-input)', borderRadius: 999 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color }}>{label}</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{pace}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
