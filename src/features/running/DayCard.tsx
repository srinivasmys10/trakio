import { useId, useState } from 'react'
import { SESSION_META, type MarathonDay } from '../../data/marathonPlan'
import type { RunLog } from '../../lib/runLogs'
import { logSummary } from './history'
import Icon from '../../components/Icon'

interface DayCardProps {
  day:      MarathonDay
  done:     boolean
  todayISO: string
  onToggle: () => void
  /** Distance / time / notes logged for this session, if any. */
  log?:     RunLog | null
  /** Opens the log form for this session. */
  onLog?:   () => void
}

export default function DayCard({ day, done, todayISO, onToggle, log, onLog }: DayCardProps) {
  const [open, setOpen] = useState(false)
  const detailId = useId()
  const m = SESSION_META[day.session.type]
  const isToday = day.date === todayISO
  const canToggle = day.session.type !== 'race' && day.session.type !== 'rest'
  const summary = log ? logSummary(log) : ''

  return (
    <article className={`run-day${done ? ' is-done' : ''}${isToday ? ' is-today' : ''}`}>
      <div className="run-day__row">
        {canToggle && (
          <button
            type="button"
            className="run-day__check"
            onClick={onToggle}
            aria-label={done ? `Mark ${day.session.title} incomplete` : `Mark ${day.session.title} complete`}
            aria-pressed={done}
          >
            <span className={`run-day__check-circle${done ? ' is-on' : ''}`} aria-hidden="true">
              {done && <Icon name="check" size={16} />}
            </span>
          </button>
        )}
        {!canToggle && (
          <span className="run-day__rest" aria-hidden="true">
            <Icon name={day.session.type === 'race' ? 'flag' : 'moon'} size={18} />
          </span>
        )}

        <button
          type="button"
          className="run-day__main"
          onClick={() => setOpen(v => !v)}
          aria-expanded={open}
          aria-controls={detailId}
        >
          <span className="run-day__text">
            <span className="run-day__title-row">
              <span className="run-day__title">{day.session.title}</span>
              {isToday && <span className="rb-chip rb-chip--accent">Today</span>}
            </span>
            <span className="run-day__meta">
              <span
                className="run-day__type"
                style={{ color: m.color, background: `color-mix(in srgb, ${m.color} 14%, transparent)`, borderColor: `color-mix(in srgb, ${m.color} 32%, transparent)` }}
              >
                {m.label}
              </span>
              {day.session.km && <span className="run-day__tag">{day.session.km} km</span>}
              {day.session.pace && <span className="run-day__tag">@ {day.session.pace}</span>}
              {day.session.duration && <span className="run-day__tag">{day.session.duration}</span>}
            </span>
          </span>
          {summary && <span className="run-day__log">{summary}</span>}
          <span className="run-day__chevron" aria-hidden="true">
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
          </span>
        </button>
      </div>

      {open && (
        <div id={detailId} className="run-day__body">
          <p className="run-day__desc">{day.session.description}</p>

          {log?.notes && <p className="run-day__note">{log.notes}</p>}

          {onLog && day.session.type !== 'rest' && (
            <button type="button" onClick={onLog} className="rb-btn rb-btn--ghost run-day__action">
              <Icon name={log ? 'edit' : 'clock'} size={16} />
              {log ? 'Edit run details' : 'Log distance & time'}
            </button>
          )}

          {day.session.structure && day.session.structure.length > 0 && (
            <div>
              <h4 className="run-day__h4">Workout structure</h4>
              {day.session.structure.map((step, i) => (
                <div key={i} className="run-day__step">
                  <span className="run-day__step-num" style={{ background: m.color }}>{i + 1}</span>
                  <span>{step}</span>
                </div>
              ))}
            </div>
          )}

          {day.session.exercises && day.session.exercises.length > 0 && (
            <div>
              <h4 className="run-day__h4">Strength / mobility</h4>
              {day.session.exercises.map((ex, i) => (
                <div key={i} className="run-day__exercise" style={{ borderLeftColor: m.color }}>{ex}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  )
}
