import { useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, dayOfYear, fmt, pad2 } from '../format'
import { caseNumber } from './report'

function EyeMark() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M6 20c4-7 9-10 14-10s10 3 14 10c-4 7-9 10-14 10S10 27 6 20Z" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="20" cy="20" r="5.5" fill="currentColor" />
      <circle cx="22" cy="18" r="1.6" fill="var(--sc-ruby, #b0142f)" />
    </svg>
  )
}

export function ScoreShell() {
  const ctx = useModeShell('score')
  const { mode, section, today, displayName } = ctx
  const [menuOpen, setMenuOpen] = useState(false)
  const dossier = caseNumber(today)

  return (
    <ModeContext.Provider value={ctx}>
      <div className="sc-root">
        <a className="sc-skip" href="#sc-main">Skip to case file</a>

        <header className="sc-head">
          <div className="sc-head__strip">
            <span className="sc-head__class">Eyes only</span>
            <span className="sc-head__mid">
              {fmt(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · Night desk
            </span>
            <span className="sc-head__case">Case {dossier}</span>
          </div>

          <div className="sc-head__main">
            <Link to={mode.base} className="sc-brand" aria-label="The Score, tonight's job" onClick={() => setMenuOpen(false)}>
              <span className="sc-brand__mark"><EyeMark /></span>
              <span className="sc-brand__text">
                <b>The Score</b>
                <small>Trakio caper dossier · Vol. {pad2(dayOfYear(today))}</small>
              </span>
            </Link>

            <div className="sc-head__end">
              <span className="sc-head__agent" title="Signed in">{displayName}</span>
              {ctx.isDefault ? (
                <span className="sc-default" aria-label="The Score is your default mode">Default</span>
              ) : (
                <button type="button" className="sc-mini" onClick={() => void ctx.makeDefault()}>Make default</button>
              )}
              <ThemeButton className="sc-mini sc-mini--icon" />
              <button
                type="button"
                className="sc-mini sc-mini--exit"
                onClick={() => void ctx.exit()}
                aria-label="Exit The Score to the standard app"
              >
                Exit
              </button>
              <button
                type="button"
                className="sc-menubtn"
                aria-expanded={menuOpen}
                aria-controls="sc-nav"
                onClick={() => setMenuOpen(open => !open)}
              >
                {menuOpen ? 'Close index' : 'Case index'}
                <span aria-hidden="true">{menuOpen ? '▲' : '▼'}</span>
              </button>
            </div>
          </div>

          <nav
            id="sc-nav"
            className={cx('sc-nav', menuOpen && 'is-open')}
            aria-label="The Score sections"
          >
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('score', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('sc-nav__link', section === item && 'is-active')}
                onClick={() => setMenuOpen(false)}
              >
                <span className="sc-nav__no" aria-hidden="true">{pad2(index + 1)}</span>
                <span className="sc-nav__label">{mode.sectionLabels[item]}</span>
              </Link>
            ))}
          </nav>
        </header>

        <main id="sc-main" className="sc-main" tabIndex={-1}>
          <Outlet />
        </main>

        <footer className="sc-foot">
          <span>The Score · Trakio</span>
          <span>Case {dossier} · every exhibit is real training on file</span>
          <span>Filed by {displayName}</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
