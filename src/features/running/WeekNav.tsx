import { formatDayMonth, parseISO } from '../../lib/dates'
import type { MarathonWeek } from '../../data/marathonPlan'
import { phaseColor } from './phaseColors'
import Icon from '../../components/Icon'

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
    <section className="run-weeknav" aria-label={`Week ${week.weekNum} of ${totalWeeks}`}>
      <div className="run-weeknav__row">
        <button
          type="button"
          className="run-weeknav__btn"
          onClick={onPrev}
          disabled={week.weekNum === 1}
          aria-label="Previous week"
        ><Icon name="chevron-left" size={20} /></button>

        <div className="run-weeknav__center">
          <h2 className="run-weeknav__title">
            Week {week.weekNum} <span>/ {totalWeeks}</span>
          </h2>
          <p className="run-weeknav__range">{start} – {end} {year}</p>
        </div>

        <button
          type="button"
          className="run-weeknav__btn"
          onClick={onNext}
          disabled={week.weekNum === totalWeeks}
          aria-label="Next week"
        ><Icon name="chevron-right" size={20} /></button>
      </div>

      <div className="run-phase">
        <div className="run-phase__body">
          <span
            className="run-phase__chip"
            style={{ color: pc.color, background: pc.bg, borderColor: pc.border }}
          >
            Phase {week.phaseNum} · {week.phase}
          </span>
          <p className="run-phase__focus">{week.focus}</p>
        </div>
        <div className="run-phase__km">
          <span className="run-phase__num" style={{ color: pc.color }}>{week.weeklyKm}</span>
          <span className="run-phase__unit">km this week</span>
        </div>
      </div>
      {week.days[0].date <= todayISO && todayISO <= week.days[6].date && (
        <span className="sr-only">This is the current week.</span>
      )}
    </section>
  )
}
