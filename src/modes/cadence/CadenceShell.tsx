import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, fmt } from '../format'

function ScoreMark() {
  return (
    <svg viewBox="0 0 46 34" className="cd-mark" aria-hidden="true">
      <path d="M2 7h42M2 14h42M2 21h42M2 28h42" stroke="currentColor" strokeWidth="1" opacity="0.42" />
      <ellipse cx="18" cy="22" rx="7" ry="5" fill="currentColor" transform="rotate(-16 18 22)" />
      <path d="M24.5 20V5" stroke="currentColor" strokeWidth="2" />
      <circle cx="36" cy="10" r="4" fill="none" stroke="var(--cd-accent)" strokeWidth="2" />
    </svg>
  )
}

export function CadenceShell() {
  const ctx = useModeShell('cadence')
  const { mode, section, today, displayName } = ctx
  return (
    <ModeContext.Provider value={ctx}>
      <div className="cd-root">
        <a className="cd-skip" href="#cd-main">Skip to the score</a>
        <header className="cd-top">
          <div className="cd-top__mast">
            <Link to={mode.base} className="cd-brand" aria-label="Trakio Cadence, today">
              <ScoreMark />
              <span>CADENCE</span>
            </Link>
            <div className="cd-top__issue">
              <span>Vol. {today.slice(5, 7)} · No. {today.slice(8, 10)}</span>
              <span>{fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
              <span>Score for {displayName}</span>
            </div>
          </div>
          <div className="cd-top__rail">
            <nav className="cd-nav" aria-label="Cadence sections">
              {MODE_SECTIONS.map((item, index) => (
                <Link
                  key={item}
                  to={modePath('cadence', item)}
                  aria-current={section === item ? 'page' : undefined}
                  className={cx('cd-nav__link', section === item && 'is-active')}
                >
                  <span className="cd-nav__no" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                  {mode.sectionLabels[item]}
                </Link>
              ))}
            </nav>
            <div className="cd-top__end">
              {ctx.isDefault ? (
                <span className="cd-default">Default · ♪</span>
              ) : (
                <button type="button" className="cd-btn cd-btn--quiet" onClick={() => void ctx.makeDefault()}>Make default</button>
              )}
              <ThemeButton className="cd-icon-btn" />
              <button type="button" className="cd-btn cd-btn--quiet" onClick={() => void ctx.exit()} aria-label="Exit Cadence">Exit</button>
            </div>
          </div>
        </header>
        <div className="cd-rule" aria-hidden="true"><span /><i /><span /></div>
        <main id="cd-main" className="cd-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="cd-foot">
          <span>TRAKIO / CADENCE</span>
          <span>SOLID NOTE = DONE · OUTLINE = PENDING · ALL DATA YOURS</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
