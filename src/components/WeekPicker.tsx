import { useEffect, useRef, useState } from 'react'
import { formatWeekRange, localISO, mondayOf, parseISO } from '../lib/dates'
import Icon from './Icon'

// ─── Constants ────────────────────────────────────────────────────────────────

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']
const DOW    = ['Mo','Tu','We','Th','Fr','Sa','Su']

/**
 * Build a 6×7 grid of LOCAL Date objects for a given (year, month).
 * Column 0 = Monday, column 6 = Sunday. Cells outside the month are null.
 */
function buildGrid(year: number, month: number): (Date | null)[][] {
  const first    = new Date(year, month, 1)
  const last     = new Date(year, month + 1, 0)
  const startDow = (first.getDay() + 6) % 7 // Mon=0 … Sun=6

  const cells: (Date | null)[] = []
  for (let i = 0; i < startDow; i++) cells.push(null)
  for (let d = 1; d <= last.getDate(); d++) cells.push(new Date(year, month, d))
  while (cells.length % 7 !== 0) cells.push(null)

  const rows: (Date | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7))
  return rows
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface WeekPickerProps {
  value:    string            // ISO "YYYY-MM-DD" of the Monday
  onChange: (iso: string) => void
  onClose:  () => void
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function WeekPicker({ value, onChange, onClose }: WeekPickerProps) {
  const selectedMonday = mondayOf(parseISO(value))

  const [viewYear,  setViewYear]  = useState(selectedMonday.getFullYear())
  const [viewMonth, setViewMonth] = useState(selectedMonday.getMonth())
  const [hovered,   setHovered]   = useState<string | null>(null)

  const ref = useRef<HTMLDivElement>(null)

  // Move focus into the dialog so keyboard users land inside it, and hand it
  // back to the trigger when the dialog closes (unless focus moved elsewhere).
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const node = ref.current
    node?.focus()
    return () => {
      if (previous && previous.isConnected && (document.activeElement === document.body || node?.contains(document.activeElement))) {
        previous.focus()
      }
    }
  }, [])

  // Close on outside pointer or Escape.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown',   onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown',   onKey)
    }
  }, [onClose])

  const grid = buildGrid(viewYear, viewMonth)

  const prevMonth = () => {
    if (viewMonth === 0) { setViewYear(y => y - 1); setViewMonth(11) }
    else setViewMonth(m => m - 1)
  }
  const nextMonth = () => {
    if (viewMonth === 11) { setViewYear(y => y + 1); setViewMonth(0) }
    else setViewMonth(m => m + 1)
  }

  const goToday = () => {
    const t = new Date()
    const monday = mondayOf(t)
    setViewYear(monday.getFullYear())
    setViewMonth(monday.getMonth())
    onChange(localISO(monday))
    onClose()
  }

  /** Given a grid row, return the LOCAL ISO Monday for that week. */
  const rowMondayISO = (row: (Date | null)[]): string | null => {
    const first = row.find(d => d !== null)
    return first ? localISO(mondayOf(first)) : null
  }

  const selectedISO = localISO(selectedMonday)
  const todayISO    = localISO(new Date())

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Choose a week"
      tabIndex={-1}
      className="week-picker-pop"
      style={{
        position: 'absolute',
        top: 'calc(100% + 8px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 300,
        background: 'var(--bg-dropdown)',
        border: '1px solid var(--border-input)',
        borderRadius: 20,
        boxShadow: 'var(--shadow)',
        padding: '14px',
        width: 'min(340px, calc(100vw - 24px))',
        maxWidth: 'calc(100vw - 24px)',
        userSelect: 'none',
      }}
    >
      {/* ── Month / year navigation ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14 }}>
        <button
          type="button"
          onClick={prevMonth}
          aria-label="Previous month"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, color: 'var(--text-primary)', width: 44, height: 44, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
        >
          <Icon name="chevron-left" size={18} />
        </button>

        <div style={{ display: 'flex', gap: 5, flex: 1, justifyContent: 'center', minWidth: 0 }}>
          <select
            aria-label="Month"
            value={viewMonth}
            onChange={e => setViewMonth(Number(e.target.value))}
            style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', borderRadius: 999, color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, padding: '4px 6px', cursor: 'pointer', fontFamily: 'inherit', minWidth: 0, flex: '1 1 0' }}
          >
            {MONTHS.map((m, i) => <option key={i} value={i}>{m}</option>)}
          </select>
          <select
            aria-label="Year"
            value={viewYear}
            onChange={e => setViewYear(Number(e.target.value))}
            style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', borderRadius: 999, color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, padding: '4px 6px', cursor: 'pointer', fontFamily: 'inherit', minWidth: 0, flex: '0 0 84px' }}
          >
            {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 1 + i).map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={nextMonth}
          aria-label="Next month"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, color: 'var(--text-primary)', width: 44, height: 44, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
        >
          <Icon name="chevron-right" size={18} />
        </button>
      </div>

      {/* ── Day-of-week header: Mon … Sun ── */}
      <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', marginBottom: 6 }}>
        {DOW.map(d => (
          <div key={d} style={{ textAlign: 'center', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', padding: '3px 0' }}>
            {d}
          </div>
        ))}
      </div>

      {/* ── Week rows (real buttons for keyboard/touch) ── */}
      <div role="group" aria-label="Weeks in month">
        {grid.map((row, ri) => {
          const mon      = rowMondayISO(row)
          const selected = mon === selectedISO
          const hovering = mon !== null && mon === hovered

          return (
            <button
              key={ri}
              type="button"
              disabled={!mon}
              aria-label={mon ? `Week of ${formatWeekRange(mon)}` : undefined}
              aria-pressed={selected}
              onClick={() => { if (mon) { onChange(mon); onClose() } }}
              onMouseEnter={() => setHovered(mon)}
              onMouseLeave={() => setHovered(null)}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7,1fr)',
                width: '100%',
                alignItems: 'center',
                borderRadius: 999,
                cursor: mon ? 'pointer' : 'default',
                background: selected
                  ? 'color-mix(in srgb, var(--green) 18%, transparent)'
                  : hovering
                  ? 'var(--surface-hover)'
                  : 'transparent',
                border: `1.5px solid ${selected ? 'color-mix(in srgb, var(--green) 45%, transparent)' : 'transparent'}`,
                transition: 'background 0.12s',
                marginBottom: 2,
                padding: 0,
                fontFamily: 'inherit',
              }}
            >
              {row.map((date, di) => {
                const iso            = date ? localISO(date) : null
                const isToday        = iso === todayISO
                const isCurrentMonth = date !== null && date.getMonth() === viewMonth

                return (
                  <span
                    key={di}
                    aria-hidden="true"
                    style={{
                      textAlign: 'center',
                      padding: '8px 2px',
                      fontSize: 12,
                      fontWeight: isToday ? 800 : isCurrentMonth ? 500 : 400,
                      color: !date
                        ? 'transparent'
                        : isToday
                        ? 'var(--green)'
                        : selected
                        ? 'var(--text-primary)'
                        : isCurrentMonth
                        ? 'var(--text-primary)'
                        : 'var(--text-muted)',
                      position: 'relative',
                      display: 'block',
                    }}
                  >
                    {date?.getDate() ?? ''}
                    {isToday && (
                      <span style={{
                        position: 'absolute',
                        bottom: 2,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        width: 4,
                        height: 4,
                        borderRadius: '50%',
                        background: 'var(--green)',
                      }} />
                    )}
                  </span>
                )
              })}
            </button>
          )
        })}
      </div>

      {/* ── Footer ── */}
      <div style={{ display: 'flex', gap: 8, marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border-subtle)', alignItems: 'center' }}>
        <div style={{ flex: 1, fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', minWidth: 0 }}>
          Week of <strong style={{ color: 'var(--text-secondary)', marginLeft: 4 }}>{formatWeekRange(value)}</strong>
        </div>
        <button
          type="button"
          onClick={goToday}
          style={{ minHeight: 44, padding: '8px 14px', borderRadius: 999, fontSize: 12, fontWeight: 700, background: 'var(--green)', border: 'none', color: 'var(--on-accent)', cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit' }}
        >
          Today
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close week picker"
          style={{ minHeight: 44, minWidth: 44, padding: 0, display: 'grid', placeItems: 'center', borderRadius: 14, fontSize: 12, fontWeight: 600, background: 'var(--bg-input)', border: '1px solid var(--border)', color: 'var(--text-secondary)', cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit' }}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </div>
  )
}
