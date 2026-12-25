import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, fmt } from '../format'

function PeakMark() {
  return (
    <svg viewBox="0 0 44 32" className="cp-mark" aria-hidden="true">
      <path d="M2 29 16 6l8 12 4-7 14 18Z" fill="currentColor" opacity="0.18" />
      <path d="M2 29 16 6l8 12 4-7 14 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="m12 13 4 3 3-4 3 4 2-2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="35" cy="7" r="3" fill="var(--cp-orange)" />
    </svg>
  )
}

const SECTION_NO: Record<(typeof MODE_SECTIONS)[number], string> = {
  today: '01', week: '02', library: '03', running: '04',
}

export function CampShell() {
  const ctx = useModeShell('camp')
  const { mode, section, today, displayName } = ctx
  return (
    <ModeContext.Provider value={ctx}>
      <div className="cp-root">
        <a className="cp-skip" href="#cp-main">Skip to the route</a>
        <header className="cp-top">
          <div className="cp-top__brand">
            <PeakMark />
            <div>
              <Link to={mode.base} className="cp-logo" aria-label="Trakio Camp Eight, today">
                CAMP <span>VIII</span>
              </Link>
              <p className="cp-top__sub">Alpine training log · {fmt(today, { weekday: 'short', day: 'numeric', month: 'short' })} · {displayName}</p>
            </div>
          </div>
          <nav className="cp-nav" aria-label="Camp Eight sections">
            {MODE_SECTIONS.map(item => (
              <Link
                key={item}
                to={modePath('camp', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('cp-nav__link', section === item && 'is-active')}
              >
                <span>{SECTION_NO[item]}</span>
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
          <div className="cp-top__end">
            {ctx.isDefault ? (
              <span className="cp-default">Default camp</span>
            ) : (
              <button type="button" className="cp-btn cp-btn--quiet" onClick={() => void ctx.makeDefault()}>Make default</button>
            )}
            <ThemeButton className="cp-icon-btn" />
            <button type="button" className="cp-btn cp-btn--quiet" onClick={() => void ctx.exit()} aria-label="Exit Camp Eight">Exit</button>
          </div>
        </header>
        <div className="cp-contour" aria-hidden="true" />
        <main id="cp-main" className="cp-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="cp-foot">
          <span>TRAKIO · CAMP VIII</span>
          <span>ELEVATION FROM REAL SETS · {displayName.toUpperCase()}</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
