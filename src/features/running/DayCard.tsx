import { useId, useState } from 'react'
import { SESSION_META, type MarathonDay } from '../../data/marathonPlan'
import type { RunLog } from '../../lib/runLogs'
import { logSummary } from './history'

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

  return (
    <article style={{
      background: 'var(--surface)',
      boxShadow: done
        ? 'inset 0 0 0 1.5px color-mix(in srgb, var(--green) 55%, transparent)'
        : isToday
        ? 'inset 0 0 0 2px var(--text-primary)'
        : 'none',
      borderRadius: 24, marginBottom: 10, overflow: 'hidden',
      transition: 'box-shadow 0.2s',
    }}>
      {/* Card header */}
      <div style={{ padding: '8px 12px', display: 'flex', alignItems: 'flex-start', gap: 6 }}>
        {canToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={done ? `Mark ${day.session.title} incomplete` : `Mark ${day.session.title} complete`}
            aria-pressed={done}
            style={{ flexShrink: 0, marginTop: 8, width: 44, height: 44, background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
          >
            <span aria-hidden="true" style={{
              width: 30, height: 30, borderRadius: '50%',
              border: `2px solid ${done ? 'var(--green)' : 'var(--checkbox-off)'}`,
              background: done ? 'var(--green)' : 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'background 0.18s, border-color 0.18s',
            }}>
              {done && <span className="check-mark" aria-hidden="true" style={{ color: 'var(--on-accent)' }} />}
            </span>
          </button>
        )}
        {!canToggle && (
          <span aria-hidden="true" style={{ marginTop: 14, width: 32, textAlign: 'center', fontSize: 20, flexShrink: 0 }}>
            {day.session.type === 'race' ? '🏁' : '😴'}
          </span>
        )}

        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          aria-expanded={open}
          aria-controls={detailId}
          style={{
            flex: 1, minWidth: 0, minHeight: 44, padding: '8px 6px',
            display: 'flex', alignItems: 'flex-start', gap: 10,
            background: 'none', border: 'none', color: 'inherit', cursor: 'pointer',
            textAlign: 'left', fontFamily: 'inherit',
          }}
        >
          {/* Info */}
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 15, fontWeight: 700, color: done ? 'var(--text-muted)' : 'var(--text-primary)', textDecoration: done ? 'line-through' : 'none' }}>
                {day.session.title}
              </span>
              {isToday && (
                <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--on-accent)', background: 'var(--green)', borderRadius: 999, padding: '3px 9px', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                  TODAY
                </span>
              )}
            </span>
            <span style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{
                fontSize: 10, fontWeight: 800, color: m.color,
                background: `color-mix(in srgb, ${m.color} 16%, transparent)`,
                border: `1px solid color-mix(in srgb, ${m.color} 38%, transparent)`,
                borderRadius: 999, padding: '3px 11px', textTransform: 'uppercase', letterSpacing: '0.05em',
              }}>
                <span aria-hidden="true" className="emoji">{m.icon}</span> {m.label}
              </span>
              {day.session.km && (
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', background: 'var(--bg-input)', borderRadius: 999, padding: '3px 11px' }}>{day.session.km} km</span>
              )}
              {day.session.pace && (
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', background: 'var(--bg-input)', borderRadius: 999, padding: '3px 11px' }}>@ {day.session.pace}</span>
              )}
              {day.session.duration && (
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', background: 'var(--bg-input)', borderRadius: 999, padding: '3px 11px' }}>{day.session.duration}</span>
              )}
            </span>
          </span>

          {log && logSummary(log) && (
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--green)', flexShrink: 0, marginTop: 10, fontFamily: 'var(--font-mono)' }}>
              {logSummary(log)}
            </span>
          )}

          {/* Expand chevron */}
          <span aria-hidden="true" style={{ color: 'var(--text-muted)', fontSize: 11, lineHeight: 1, flexShrink: 0, marginTop: 10 }}>
            {open ? '▲' : '▼'}
          </span>
        </button>
      </div>

      {/* Expanded detail */}
      {open && (
        <div id={detailId} style={{ borderTop: '1px solid var(--border)', padding: '14px 18px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            {day.session.description}
          </p>

          {log?.notes && (
            <p style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.5, margin: 0, padding: '8px 12px', background: 'var(--bg-input)', borderRadius: 14 }}>
              📝 {log.notes}
            </p>
          )}

          {onLog && day.session.type !== 'rest' && (
            <button
              type="button"
              onClick={onLog}
              style={{ alignSelf: 'flex-start', minHeight: 40, padding: '9px 16px', borderRadius: 999, border: 'none', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              {log ? '✏️ Edit run details' : '⏱️ Log distance & time'}
            </button>
          )}

          {day.session.structure && day.session.structure.length > 0 && (
            <div>
              <h4 style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>Workout Structure</h4>
              {day.session.structure.map((step, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 4, alignItems: 'flex-start' }}>
                  <div style={{ flexShrink: 0, width: 22, height: 22, borderRadius: '50%', background: m.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--on-accent)' }}>{i + 1}</span>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>{step}</span>
                </div>
              ))}
            </div>
          )}

          {day.session.exercises && day.session.exercises.length > 0 && (
            <div>
              <h4 style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>Strength / Mobility</h4>
              {day.session.exercises.map((ex, i) => (
                <div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 3, paddingLeft: 10, borderLeft: `2px solid ${m.color}` }}>
                  {ex}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  )
}
