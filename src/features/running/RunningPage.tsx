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

const card: React.CSSProperties = { background: 'var(--surface)', borderRadius: 24, padding: '16px 20px', marginBottom: 12 }
const pill = (active: boolean): React.CSSProperties => ({
  minHeight: 44, padding: '10px 18px', borderRadius: 999, border: 'none', fontSize: 13, fontWeight: 700,
  cursor: 'pointer', fontFamily: 'inherit',
  background: active ? 'var(--green)' : 'var(--bg-input)',
  color: active ? 'var(--on-accent)' : 'var(--text-primary)',
})
const chip: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', background: 'var(--bg-input)', borderRadius: 999, padding: '3px 11px' }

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
    return <div role="status" style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)', fontSize: 13 }}>Loading your running…</div>
  }

  return (
    <div className="fade-in" style={{ maxWidth: 680, margin: '0 auto' }}>
      {state.status === 'error' && (
        <div role="alert" style={{ ...card, color: 'var(--red)', fontSize: 13, fontWeight: 600 }}>{state.error}</div>
      )}

      {plan && template
        ? <PlanHeader plan={plan} template={template} done={state.done} onLog={() => setForm({ kind: 'free', run: null })} />
        : <NoPlanHeader history={history} onLog={() => setForm({ kind: 'free', run: null })} onBrowse={() => setTab('plans')} />}

      {/* ── Tabs ── */}
      <div role="tablist" aria-label="Running views" style={{ display: 'flex', gap: 6, marginBottom: 18 }}>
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
            style={{
              flex: 1, minHeight: 44, padding: '12px 0', borderRadius: 999, fontSize: 13, fontWeight: 700,
              cursor: 'pointer', border: 'none', fontFamily: 'inherit', transition: 'background 0.2s, color 0.2s',
              background: tab === t ? 'var(--green)' : 'var(--surface)',
              color: tab === t ? 'var(--on-accent)' : 'var(--text-secondary)',
            }}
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
        <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.6 }}>
          Plan start: {formatDateFull(plan.startDate)}{template?.hasRace ? ` · Race: ${formatDateFull(plan.raceDate)}` : ` · Ends: ${formatDateFull(plan.raceDate)}`}
        </div>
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

// ─── Headers ──────────────────────────────────────────────────────────────────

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
      <div style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <h2 className="display" style={{ fontSize: 22, color: 'var(--text-primary)', lineHeight: 1.1, margin: 0 }}>
            {template.hasRace ? '🏁' : '🏃'} {plan.name}
          </h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            <span style={{ ...chip, color: 'var(--on-accent)', background: 'var(--green)' }}>{template.goal}</span>
            <span style={chip}>{template.level}</span>
            <span style={chip}>{plan.weeks.length} weeks</span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            <Link to="/record" style={{ ...pill(true), display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>⏺ Record a run or walk</Link>
            <button type="button" onClick={onLog} style={pill(false)}>➕ Log a run or walk</button>
            <ImportRunButton style={pill(false)} />
            {hasHealthConnect() ? <Link to="/health" style={{ ...pill(false), display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>❤️ Google Health</Link> : null}
          </div>
        </div>
        {template.hasRace && (
          <div style={{ textAlign: 'center', flexShrink: 0 }}>
            <div aria-hidden="true" className="display" style={{ fontSize: 52, color: 'var(--amber)', lineHeight: 1 }}>
              {days > 0 ? days : '🏅'}
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 2 }}>
              {days > 0 ? 'days to go' : days === 0 ? 'Race day!' : 'Race complete!'}
            </div>
          </div>
        )}
      </div>

      <section aria-label="Plan progress" style={{ ...card, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 }}>
          <div>
            <h2 className="display" style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, fontWeight: 500 }}>Plan progress</h2>
            <div className="display" style={{ fontSize: 40, lineHeight: 1.05, color: 'var(--green)' }}>{pct}<span style={{ fontSize: 22 }}>%</span></div>
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>{doneCount}/{total} sessions</span>
        </div>
        <div aria-hidden="true" style={{ height: 12, background: 'var(--bg-track)', borderRadius: 999, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${pct}%`, borderRadius: 999, background: 'var(--green)', transition: 'width 0.5s ease' }} />
        </div>
      </section>
    </>
  )
}

function NoPlanHeader({ history, onLog, onBrowse }: { history: RunEntry[]; onLog: () => void; onBrowse: () => void }) {
  return (
    <div style={card}>
      <h2 className="display" style={{ fontSize: 22, color: 'var(--text-primary)', lineHeight: 1.1, margin: 0 }}>🏃 Running</h2>
      <p style={{ margin: '6px 0 12px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
        {history.length > 0
          ? `${history.length} run${history.length === 1 ? '' : 's'} · ${totalKm(history)} km logged. Log another or start a plan.`
          : 'Log any run, or start a prebuilt plan from 5K to marathon.'}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Link to="/record" style={{ ...pill(true), display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>⏺ Record a run or walk</Link>
        <button type="button" onClick={onLog} style={pill(false)}>➕ Log a run or walk</button>
        <ImportRunButton style={pill(false)} />
        {hasHealthConnect() ? <Link to="/health" style={{ ...pill(false), display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>❤️ Google Health</Link> : null}
        <button type="button" onClick={onBrowse} style={pill(false)}>📋 Browse plans</button>
      </div>
    </div>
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <div aria-hidden="true" style={{ flex: 1, height: 10, background: 'var(--bg-track)', borderRadius: 999, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${weekPct}%`, background: 'var(--green)', borderRadius: 999, transition: 'width 0.3s' }} />
        </div>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
          {weekDone}/{sessions.length} sessions {weekPct === 100 && <span className="check-mark" aria-hidden="true" />}
        </span>
      </div>
      {week.days.map((day, i) => {
        const isToday = day.date === todayISO
        return (
          <div key={day.date}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: `${i > 0 ? 8 : 0}px 4px 8px` }}>
              <span className="display" style={{ fontSize: 18, color: isToday ? 'var(--green)' : 'var(--text-primary)' }}>{labels[i]}</span>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{formatDayMonth(day.date)}</span>
              {isToday && (
                <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--on-accent)', background: 'var(--green)', borderRadius: 999, padding: '3px 9px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Today</span>
              )}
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
      {weekNum !== currentWeek && (
        <button type="button" onClick={() => setWeekNum(currentWeek)} style={{ ...pill(false), width: '100%', marginTop: 10, background: 'var(--surface)' }}>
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
      <div style={{ ...card, textAlign: 'center' }}>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 12px' }}>No runs or walks yet.</p>
        <button type="button" onClick={onLog} style={pill(true)}>➕ Log your first run or walk</button>
      </div>
    )
  }
  return (
    <section aria-label="Your runs" style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <h2 className="display" style={{ fontSize: 16, margin: 0 }}>Your runs</h2>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{history.length} · {totalKm(history)} km</span>
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {history.map(entry => {
          const summary = logSummary(entry)
          const detail = runDetailPath(entry)
          const isWalk = entry.activityType === 'walk'
          return (
            <li key={entry.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: '1px solid var(--border)' }}>
              <span style={{ width: 56, flexShrink: 0, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{formatDayMonth(entry.date)}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {detail ? <Link to={detail} style={{ color: 'inherit', textDecoration: 'none' }}>{entry.title}</Link> : entry.title}{' '}
                  {isWalk && <span style={{ ...chip, fontSize: 9, padding: '2px 8px', textTransform: 'uppercase' }}>Walk</span>}
                  {detail && <span style={{ ...chip, fontSize: 9, padding: '2px 8px', textTransform: 'uppercase' }}>GPS</span>}
                  {entry.activityType === 'run' && entry.activityId && prs.get(entry.activityId) ? (
                    <span title={`Personal record: ${prs.get(entry.activityId)?.join(', ')}`} style={{ ...chip, fontSize: 9, padding: '2px 8px', color: 'var(--on-accent)', background: 'var(--green)' }}>
                      PR · {prs.get(entry.activityId)?.join(', ')}
                    </span>
                  ) : null}
                  {!entry.freeRun && <span style={{ ...chip, fontSize: 9, padding: '2px 8px', textTransform: 'uppercase' }}>Plan</span>}
                </span>
                <span style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {summary || 'Completed'}{entry.notes ? ` · ${entry.notes}` : ''}
                </span>
              </span>
              {entry.freeRun && (
                <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  {detail
                    ? <Link to={detail} aria-label={`View run on ${formatDayMonth(entry.date)}`} style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--bg-input)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', fontSize: 18 }}>›</Link>
                    : <button type="button" aria-label={`Edit ${entry.activityType === 'walk' ? 'walk' : 'run'} on ${formatDayMonth(entry.date)}`} onClick={() => { if (entry.freeRun) onEdit(entry.freeRun) }} style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: 'var(--bg-input)', cursor: 'pointer' }}>✏️</button>}
                  <button type="button" aria-label={`Delete ${isWalk ? 'walk' : 'run'} on ${formatDayMonth(entry.date)}`} onClick={() => { if (entry.freeRun) onDelete(entry.freeRun) }} style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: 'var(--bg-input)', cursor: 'pointer' }}>🗑️</button>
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
          <article key={plan.id} style={{ ...card, boxShadow: isActive ? 'inset 0 0 0 2px var(--green)' : 'none' }}>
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
                    📅 Choose a date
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
      <label htmlFor={fieldId} style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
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
