import { useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, dayOfYear, fmt, pad2 } from '../format'

function MissionMark() {
  return (
    <svg className="tm-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <ellipse cx="24" cy="24" rx="9" ry="19" fill="none" stroke="currentColor" strokeWidth="1.8" transform="rotate(28 24 24)" />
      <circle cx="24" cy="24" r="5" fill="currentColor" />
      <path d="M24 8v5M24 35v5M8 24h5M35 24h5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="36.5" cy="13" r="2.2" fill="var(--tm-orange)" />
    </svg>
  )
}

export function TminusShell() {
  const ctx = useModeShell('tminus')
  const { mode, section, today, displayName } = ctx
  const [menuOpen, setMenuOpen] = useState(false)
  const flightNo = `TM-${dayOfYear(today)}-${pad2((dayOfYear(today) % 23) + 1)}`

  return (
    <ModeContext.Provider value={ctx}>
      <div className="tm-root">
        <a className="tm-skip" href="#tm-main">Skip to flight manual</a>

        <div className="tm-datastrip">
          <span className="tm-datastrip__mission">Trakio Flight Directorate · Mission Control</span>
          <span className="tm-datastrip__clock">{fmt(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
          <span className="tm-datastrip__no">Flight {flightNo}</span>
        </div>

        <header className="tm-head">
          <div className="tm-head__main">
            <Link to={mode.base} className="tm-brand" aria-label="T-Minus, Go / No-Go" onClick={() => setMenuOpen(false)}>
              <MissionMark />
              <span className="tm-brand__text">
                <span className="tm-brand__kicker">Trakio flight manual · Rev. {pad2(dayOfYear(today))}</span>
                <strong>T-Minus</strong>
              </span>
            </Link>

            <div className="tm-head__end">
              <span className="tm-head__crew">Flight crew: {displayName}</span>
              {ctx.isDefault ? (
                <span className="tm-default" aria-label="T-Minus is your default mode"><i aria-hidden="true" /> Default mission</span>
              ) : (
                <button type="button" className="tm-chip" onClick={() => void ctx.makeDefault()}>Make default</button>
              )}
              <ThemeButton className="tm-chip" />
              <button type="button" className="tm-chip tm-chip--exit" onClick={() => void ctx.exit()} aria-label="Exit T-Minus">
                Exit
              </button>
              <button
                type="button"
                className="tm-menubtn"
                aria-expanded={menuOpen}
                aria-controls="tm-nav"
                onClick={() => setMenuOpen(open => !open)}
              >
                {menuOpen ? 'Stow panel' : 'Section panel'}
                <span aria-hidden="true">{menuOpen ? '▴' : '▾'}</span>
              </button>
            </div>
          </div>

          <nav id="tm-nav" className={cx('tm-nav', menuOpen && 'is-open')} aria-label="T-Minus sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('tminus', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('tm-tab', section === item && 'is-active')}
                onClick={() => setMenuOpen(false)}
              >
                <span className="tm-tab__lamp" aria-hidden="true" />
                <span className="tm-tab__no" aria-hidden="true">{pad2(index + 1)}</span>
                <span>{mode.sectionLabels[item]}</span>
              </Link>
            ))}
            <span className="tm-nav__status" aria-hidden="true"><i /> Systems nominal</span>
          </nav>
        </header>

        <main id="tm-main" className="tm-main" tabIndex={-1}>
          <Outlet />
        </main>

        <footer className="tm-foot">
          <span>T-Minus · Trakio Flight Directorate · {flightNo}</span>
          <span>Checklists and telemetry from real training data on file</span>
          <span>Prepared for {displayName}</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
