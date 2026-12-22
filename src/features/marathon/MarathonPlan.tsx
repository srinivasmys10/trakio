import { useCallback, useMemo } from 'react'
import type { MarathonPlanDefinition } from '../../data/marathonPlan'
import { useParams, useSearchParams } from 'react-router-dom'
import {
  getMarathonPlan, DEFAULT_MARATHON_PLAN_ID, type MarathonDay,
} from '../../data/marathonPlan'
import { useMarathonProgress } from '../../hooks/useMarathonProgress'
import { useToday } from '../../hooks/useToday'
import {
  DOW_LABELS, daysUntil, formatDateFull, formatDayMonth,
} from '../../lib/dates'
import DayCard from './DayCard'
import WeekNav from './WeekNav'
import MarathonOverview from './MarathonOverview'

type Tab = 'week' | 'overview'

const TABS: readonly (readonly [Tab, string])[] = [
  ['week',     'Week View'],
  ['overview', 'All Weeks'],
]

function currentWeekNumber(weeks: { days: MarathonDay[] }[], todayISO: string): number {
  for (let i = 0; i < weeks.length; i++) {
    if (todayISO <= weeks[i].days[6].date) return i + 1
  }
  return weeks.length
}

export default function MarathonPlan() {
  const { planId: rawPlanId } = useParams<{ planId?: string }>()
  const plan = getMarathonPlan(rawPlanId ?? DEFAULT_MARATHON_PLAN_ID)
  // Keyed so progress state is initialised from the resolved plan's storage key.
  return <MarathonPlanView key={plan.id} plan={plan} />
}

function MarathonPlanView({ plan }: { plan: MarathonPlanDefinition }) {
  const todayISO = useToday()
  const [searchParams, setSearchParams] = useSearchParams()

  const validDates = useMemo(() => {
    const set = new Set<string>()
    for (const week of plan.weeks) for (const d of week.days) set.add(d.date)
    return set
  }, [plan])

  const { completed, toggle } = useMarathonProgress(plan.id, validDates)

  const currentWeek = currentWeekNumber(plan.weeks, todayISO)

  const rawTab = searchParams.get('tab')
  const tab: Tab = rawTab === 'overview' ? 'overview' : 'week'

  const rawWeek = searchParams.get('week')
  const parsedWeek = rawWeek !== null && /^\d+$/.test(rawWeek) ? Number(rawWeek) : NaN
  const weekNum = Number.isInteger(parsedWeek) && parsedWeek >= 1 && parsedWeek <= plan.weeks.length
    ? parsedWeek
    : currentWeek
  const week = plan.weeks[weekNum - 1]

  const patchParams = useCallback((mutate: (p: URLSearchParams) => void, replace = false) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      mutate(next)
      return next
    }, { replace })
  }, [setSearchParams])

  const setTab = useCallback((nextTab: Tab) => {
    patchParams(p => { p.set('tab', nextTab) })
  }, [patchParams])

  const setWeekNum = useCallback((n: number) => {
    const clamped = Math.min(plan.weeks.length, Math.max(1, n))
    patchParams(p => {
      if (clamped === currentWeek) p.delete('week')
      else p.set('week', String(clamped))
    })
  }, [patchParams, plan.weeks.length, currentWeek])

  const onTabKeyDown = (e: React.KeyboardEvent, current: Tab) => {
    const idx = TABS.findIndex(([id]) => id === current)
    let next: number | null = null
    if (e.key === 'ArrowRight') next = (idx + 1) % TABS.length
    else if (e.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = TABS.length - 1
    if (next === null) return
    e.preventDefault()
    const nextTab = TABS[next][0]
    setTab(nextTab)
    document.getElementById(`marathon-tab-${nextTab}`)?.focus()
  }

  // Progress stats
  const totalSessions = plan.weeks.flatMap(w => w.days).filter(d => d.session.type !== 'rest').length
  const doneSessions  = [...completed].length
  const pct           = totalSessions > 0 ? Math.round((doneSessions / totalSessions) * 100) : 0
  const daysToRace    = daysUntil(plan.raceDate)
  const raceLabel     = daysToRace > 0
    ? `${daysToRace} day${daysToRace !== 1 ? 's' : ''} to go`
    : daysToRace === 0 ? '🏁 Race day!' : 'Race complete!'

  const weekSessions = week.days.filter(d => d.session.type !== 'rest')
  const weekDone     = weekSessions.filter(d => completed.has(d.date)).length
  const weekPct      = weekSessions.length > 0 ? Math.round((weekDone / weekSessions.length) * 100) : 0

  const toggleDay = (day: MarathonDay) => {
    if (day.session.type === 'rest' || day.session.type === 'race') return
    toggle(day.date)
  }

  const weekLabels = week.days.map((d) => {
    const [y, m, day] = d.date.split('-').map(Number)
    const dt = new Date(y, m - 1, day)
    return DOW_LABELS[(dt.getDay() + 6) % 7]
  })

  return (
    <div className="fade-in" style={{ maxWidth: 680, margin: '0 auto' }}>
      {/* ── Race header ── */}
      <div style={{ background: 'var(--surface)', borderRadius: 24, padding: '18px 20px', marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <h2 className="display" style={{ fontSize: 22, color: 'var(--text-primary)', lineHeight: 1.1, margin: 0 }}>
            🏁 {plan.name}
          </h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--on-accent)', background: 'var(--green)', borderRadius: 999, padding: '3px 11px' }}>Sub-3:30</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', background: 'var(--bg-input)', borderRadius: 999, padding: '3px 11px' }}>5:00/km</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', background: 'var(--bg-input)', borderRadius: 999, padding: '3px 11px' }}>{plan.weeks.length} weeks</span>
          </div>
        </div>
        <div style={{ textAlign: 'center', flexShrink: 0 }}>
          <div aria-hidden="true" className="display" style={{ fontSize: 52, color: 'var(--amber)', lineHeight: 1 }}>
            {daysToRace > 0 ? daysToRace : '🏅'}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 2 }}>
            {daysToRace > 0 ? 'days to go' : raceLabel}
          </div>
        </div>
      </div>

      {/* ── Overall progress ── */}
      <section aria-label="Overall progress" style={{ marginBottom: 16, background: 'var(--surface)', borderRadius: 24, padding: '16px 20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 }}>
          <div>
            <h2 className="display" style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, fontWeight: 500 }}>Overall progress</h2>
            <div className="display" style={{ fontSize: 40, lineHeight: 1.05, color: 'var(--green)' }}>{pct}<span style={{ fontSize: 22 }}>%</span></div>
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>{doneSessions}/{totalSessions} sessions</span>
        </div>
        <div aria-hidden="true" style={{ height: 12, background: 'var(--bg-track)', borderRadius: 999, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${pct}%`, borderRadius: 999, background: 'var(--green)', transition: 'width 0.5s ease' }} />
        </div>
      </section>

      {/* ── Tabs ── */}
      <div role="tablist" aria-label="Marathon plan views" style={{ display: 'flex', gap: 6, marginBottom: 18 }}>
        {TABS.map(([t, label]) => (
          <button
            key={t}
            id={`marathon-tab-${t}`}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls="marathon-panel"
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
            onKeyDown={e => onTabKeyDown(e, t)}
            style={{
              flex: 1, minHeight: 44, padding: '12px 0', borderRadius: 999, fontSize: 13, fontWeight: 700,
              cursor: 'pointer', border: 'none', fontFamily: 'inherit',
              transition: 'background 0.2s, color 0.2s',
              background: tab === t ? 'var(--green)' : 'var(--surface)',
              color: tab === t ? 'var(--on-accent)' : 'var(--text-secondary)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div id="marathon-panel" role="tabpanel" aria-labelledby={`marathon-tab-${tab}`}>
        {/* ── Week view ── */}
        {tab === 'week' && (
          <>
            <WeekNav
              week={week}
              totalWeeks={plan.weeks.length}
              todayISO={todayISO}
              onPrev={() => setWeekNum(weekNum - 1)}
              onNext={() => setWeekNum(weekNum + 1)}
            />

            {/* Week progress */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <div aria-hidden="true" style={{ flex: 1, height: 10, background: 'var(--bg-track)', borderRadius: 999, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${weekPct}%`, background: 'var(--green)', borderRadius: 999, transition: 'width 0.3s' }} />
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                {weekDone}/{weekSessions.length} sessions {weekPct === 100 && <span className="check-mark" aria-hidden="true" />}
              </span>
            </div>

            {/* Days */}
            {week.days.map((day, i) => {
              const isToday = day.date === todayISO
              return (
                <div key={day.date}>
                  {/* Day label */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: `${i > 0 ? 8 : 0}px 4px 8px` }}>
                    <span className="display" style={{ fontSize: 18, color: isToday ? 'var(--green)' : 'var(--text-primary)' }}>
                      {weekLabels[i]}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {formatDayMonth(day.date)}
                    </span>
                    {isToday && (
                      <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--on-accent)', background: 'var(--green)', borderRadius: 999, padding: '3px 9px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Today</span>
                    )}
                  </div>
                  <DayCard
                    day={day}
                    done={completed.has(day.date)}
                    todayISO={todayISO}
                    onToggle={() => toggleDay(day)}
                  />
                </div>
              )
            })}

            {/* Go to today button */}
            {weekNum !== currentWeek && (
              <button
                type="button"
                onClick={() => setWeekNum(currentWeek)}
                style={{ width: '100%', marginTop: 10, padding: '13px 0', borderRadius: 999, fontSize: 13, fontWeight: 700, border: 'none', background: 'var(--surface)', color: 'var(--text-primary)', cursor: 'pointer', minHeight: 44, fontFamily: 'inherit' }}
              >
                Jump to current week
              </button>
            )}
          </>
        )}

        {/* ── Overview ── */}
        {tab === 'overview' && (
          <MarathonOverview
            weeks={plan.weeks}
            completed={completed}
            todayISO={todayISO}
            onSelectWeek={n => { setWeekNum(n); setTab('week') }}
          />
        )}
      </div>

      {/* ── Pace reference ── */}
      <section style={{ marginTop: 20, background: 'var(--surface)', borderRadius: 24, padding: '16px 18px' }}>
        <h2 className="display" style={{ fontSize: 16, color: 'var(--text-primary)', marginBottom: 12, marginTop: 0 }}>
          Pace Reference
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 6 }}>
          {[
            { label: 'Recovery',   pace: '6:30–7:00/km', color: 'var(--green)' },
            { label: 'Easy',       pace: '5:45–6:15/km', color: 'var(--blue)'  },
            { label: 'Aerobic',    pace: '5:30–5:50/km', color: 'var(--purple)'},
            { label: 'Marathon',   pace: '4:58–5:05/km', color: 'var(--red)'   },
            { label: 'Threshold',  pace: '4:20–4:40/km', color: 'var(--amber)' },
            { label: 'Intervals',  pace: '4:00–4:15/km', color: 'var(--red)'   },
          ].map(({ label, pace, color }) => (
            <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--bg-input)', borderRadius: 999 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color }}>{label}</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{pace}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ── Race info ── */}
      <div style={{ marginTop: 12, fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.6 }}>
        Plan start: {formatDateFull(plan.startDate)} · Race: {formatDateFull(plan.raceDate)}<br />
        Progress stored locally on this device
      </div>
    </div>
  )
}
