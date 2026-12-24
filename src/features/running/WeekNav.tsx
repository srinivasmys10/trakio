import { formatDayMonth, parseISO } from '../../lib/dates'
import type { MarathonWeek } from '../../data/marathonPlan'
import { phaseColor } from './phaseColors'

interface WeekNavProps {
  week:       MarathonWeek
  totalWeeks: number
  todayISO:   string
  onPrev:     () => void
  onNext:     () => void
}

export default function WeekNav({ week, totalWeeks, todayISO, onPrev, onNext }: WeekNavProps) {
  const pc    = phaseColor(week.phase)
  const start = formatDayMonth(week.days[0].date)
  const end   = formatDayMonth(week.days[6].date)
  const year  = parseISO(week.days[6].date).getFullYear()

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <button
          type="button"
          onClick={onPrev}
          disabled={week.weekNum === 1}
          aria-label="Previous week"
          style={{ background: 'var(--surface)', border: 'none', borderRadius: '50%', width: 44, height: 44, color: 'var(--text-primary)', fontSize: 20, fontWeight: 700, flexShrink: 0, cursor: week.weekNum === 1 ? 'not-allowed' : 'pointer', opacity: week.weekNum === 1 ? 0.45 : 1 }}
        >‹</button>

        <div style={{ textAlign: 'center', flex: 1, background: 'var(--surface)', borderRadius: 999, padding: '8px 12px' }}>
          <h2 className="display" style={{ fontSize: 17, color: 'var(--text-primary)', margin: 0, fontWeight: 600 }}>
            Week {week.weekNum} <span style={{ color: 'var(--text-muted)' }}>/ {totalWeeks}</span>
          </h2>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {start} – {end} {year}
          </div>
        </div>

        <button
          type="button"
          onClick={onNext}
          disabled={week.weekNum === totalWeeks}
          aria-label="Next week"
          style={{ background: 'var(--surface)', border: 'none', borderRadius: '50%', width: 44, height: 44, color: 'var(--text-primary)', fontSize: 20, fontWeight: 700, flexShrink: 0, cursor: week.weekNum === totalWeeks ? 'not-allowed' : 'pointer', opacity: week.weekNum === totalWeeks ? 0.45 : 1 }}
        >›</button>
      </div>

      {/* Phase + focus banner */}
      <div style={{ marginTop: 10, background: 'var(--surface)', borderRadius: 24, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{
            fontSize: 10, fontWeight: 800, color: pc.color,
            background: pc.bg, border: `1px solid ${pc.border}`,
            borderRadius: 999, padding: '3px 11px', textTransform: 'uppercase', letterSpacing: '0.06em',
          }}>
            Phase {week.phaseNum}: {week.phase}
          </span>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8 }}>{week.focus}</div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div className="display" style={{ fontSize: 38, color: pc.color, lineHeight: 1 }}>{week.weeklyKm}</div>
          <div style={{ fontSize: 9, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>km / wk</div>
        </div>
      </div>
      {week.days[0].date <= todayISO && todayISO <= week.days[6].date && (
        <span className="sr-only">This is the current week.</span>
      )}
    </div>
  )
}
