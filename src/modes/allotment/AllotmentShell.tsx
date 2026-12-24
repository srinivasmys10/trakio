import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, dayOfYear, fmt } from '../format'

function SproutMark() {
  return (
    <svg className="al-mark" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <ellipse cx="20" cy="34" rx="15" ry="4" fill="var(--al-soil)" />
      <path d="M20 33 V16" stroke="var(--al-sage-deep)" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path d="M20 20 C12 20 8 14 8 8 C15 8 20 12 20 20Z" fill="var(--al-sage)" />
      <path d="M20 16 C28 16 32 10 32 4 C25 4 20 8 20 16Z" fill="var(--al-sage-deep)" />
      <circle cx="20" cy="9" r="3.4" fill="var(--al-gold)" />
    </svg>
  )
}

export function AllotmentShell() {
  const ctx = useModeShell('allotment')
  const { mode, section, today, displayName } = ctx
  const bedNo = dayOfYear(today) % 7 + 1

  return (
    <ModeContext.Provider value={ctx}>
      <div className="al-root">
        <a className="al-skip" href="#al-main">Skip to the garden</a>
        <header className="al-header">
          <div className="al-header__top">
            <Link to={mode.base} className="al-brand" aria-label="Trakio Allotment, today's bed">
              <SproutMark />
              <span className="al-brand__text">
                <b>Trakio <i>Allotment</i></b>
                <small>Plot 7 · Bed {bedNo} · {displayName}’s garden</small>
              </span>
            </Link>
            <div className="al-header__meta">
              <span className="al-date">{fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
              <div className="al-header__actions">
                {ctx.isDefault ? (
                  <span className="al-default">Default garden</span>
                ) : (
                  <button type="button" className="al-linkbtn" onClick={() => void ctx.makeDefault()}>Make default</button>
                )}
                <ThemeButton className="al-linkbtn al-theme" />
                <button type="button" className="al-linkbtn" onClick={() => void ctx.exit()} aria-label="Exit Allotment to the standard app">
                  Exit
                </button>
              </div>
            </div>
          </div>
          <nav className="al-nav" aria-label="Allotment sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('allotment', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('al-nav__link', section === item && 'is-active')}
              >
                <span aria-hidden="true" className="al-nav__no">{String(index + 1).padStart(2, '0')}</span>
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
        </header>
        <main id="al-main" className="al-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="al-foot">
          <span>Trakio · Allotment · grown from real training</span>
          <span>Plot 7 · {fmt(today, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
