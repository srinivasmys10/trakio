import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, dayOfYear, fmt } from '../format'

export function KineticShell() {
  const ctx = useModeShell('kinetic')
  const { mode, section, today, displayName } = ctx

  return (
    <ModeContext.Provider value={ctx}>
      <div className="kp-root">
        <a className="kp-skip" href="#kp-main">Skip to content</a>
        <header className="kp-top">
          <Link to={mode.base} className="kp-logo" aria-label="Trakio Kinetic Pop, today">
            TRAKIO<sup>®</sup>
          </Link>
          <p className="kp-issue">
            Issue {dayOfYear(today)} · {fmt(today, { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase()} · {displayName.toUpperCase()}
          </p>
          <nav className="kp-nav" aria-label="Kinetic Pop sections">
            {MODE_SECTIONS.map(item => (
              <Link
                key={item}
                to={modePath('kinetic', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('kp-nav__link', section === item && 'is-active')}
              >
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
          <div className="kp-top__end">
            {ctx.isDefault ? (
              <span className="kp-sticker">Default!</span>
            ) : (
              <button type="button" className="kp-btn kp-btn--small" onClick={() => void ctx.makeDefault()}>Make default</button>
            )}
            <ThemeButton className="kp-btn kp-btn--small kp-btn--paper" />
            <button type="button" className="kp-btn kp-btn--small kp-btn--ink" onClick={() => void ctx.exit()} aria-label="Exit Kinetic Pop">Exit</button>
          </div>
        </header>
        <main id="kp-main" className="kp-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="kp-foot">TRAKIO · KINETIC POP · PRINTED ON YOUR REAL TRAINING</footer>
      </div>
    </ModeContext.Provider>
  )
}
