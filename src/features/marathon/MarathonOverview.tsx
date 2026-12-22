import { useMemo } from 'react'
import type { MarathonWeek } from '../../data/marathonPlan'
import { phaseColor } from './phaseColors'

interface MarathonOverviewProps {
  weeks:        MarathonWeek[]
  completed:    ReadonlySet<string>
  todayISO:     string
  onSelectWeek: (n: number) => void
}

export default function MarathonOverview({ weeks, completed, todayISO, onSelectWeek }: MarathonOverviewProps) {
  const phases = useMemo(() => {
    const map = new Map<string, MarathonWeek[]>()
    for (const week of weeks) {
      const list = map.get(week.phase) ?? []
      list.push(week)
      map.set(week.phase, list)
    }
    return [...map.entries()]
  }, [weeks])

  return (
    <div>
      {phases.map(([phase, phaseWeeks]) => {
        const pc = phaseColor(phase)
        return (
          <section key={phase} style={{ marginBottom: 20 }} aria-label={`Phase ${phaseWeeks[0].phaseNum}: ${phase}`}>
            <h3 className="display" style={{ fontSize: 16, color: pc.color, marginBottom: 10, marginTop: 0 }}>
              Phase {phaseWeeks[0].phaseNum}: {phase}
            </h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {phaseWeeks.map(week => {
                const sessionDays = week.days.filter(d => d.session.type !== 'rest')
                const totalDays   = sessionDays.length
                const doneDays    = sessionDays.filter(d => completed.has(d.date)).length
                const allDone     = doneDays === totalDays && totalDays > 0
                const isCurrent   = week.days[0].date <= todayISO && todayISO <= week.days[6].date

                return (
                  <button
                    key={week.weekNum}
                    type="button"
                    onClick={() => onSelectWeek(week.weekNum)}
                    aria-current={isCurrent ? 'true' : undefined}
                    aria-label={`Week ${week.weekNum}, ${phase}: ${doneDays} of ${totalDays} sessions done, ${week.weeklyKm} km`}
                    style={{
                      padding: '10px 12px', borderRadius: 20, cursor: 'pointer', fontFamily: 'inherit',
                      border: 'none',
                      background: isCurrent ? 'var(--text-primary)' : allDone ? 'var(--green)' : 'var(--surface)',
                      minWidth: 58, minHeight: 58, textAlign: 'center',
                    }}
                  >
                    <div aria-hidden="true" style={{ fontSize: 12, fontWeight: 800, color: isCurrent || allDone ? 'var(--on-accent)' : 'var(--text-primary)' }}>
                      {allDone ? <span className="check-mark" aria-hidden="true" /> : `W${week.weekNum}`}
                    </div>
                    <div aria-hidden="true" style={{ fontSize: 9, color: isCurrent || allDone ? 'color-mix(in srgb, var(--on-accent) 75%, transparent)' : 'var(--text-muted)', marginTop: 2 }}>
                      {week.weeklyKm} km
                    </div>
                    {totalDays > 0 && (
                      <div aria-hidden="true" style={{ marginTop: 5, height: 5, background: isCurrent || allDone ? 'color-mix(in srgb, var(--on-accent) 22%, transparent)' : 'var(--bg-track)', borderRadius: 999, overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${(doneDays / totalDays) * 100}%`, background: isCurrent ? 'var(--on-accent)' : allDone ? 'var(--on-accent)' : 'var(--green)', borderRadius: 999 }} />
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
