import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, fmt, pad2 } from '../format'

export function RelayShell() {
  const ctx = useModeShell('relay')
  const { mode, section, today, displayName } = ctx

  return (
    <ModeContext.Provider value={ctx}>
      <div className="rl-root">
        <a className="rl-skip" href="#rl-main">Skip to your local club board</a>
        <div className="rl-topline">
          <span>Trakio Athletic Club</span>
          <span className="rl-topline__mid">Personal local board · no accounts, no sync</span>
          <span>{fmt(today, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()}</span>
        </div>
        <header className="rl-header">
          <div className="rl-masthead">
            <Link to={mode.base} className="rl-logo" aria-label="Relay, Baton page">
              <span className="rl-logo__batons" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="rl-logo__word">
                <b>RELAY</b>
                <small>Local baton board</small>
              </span>
            </Link>
            <p className="rl-masthead__tag">
              <span>{displayName}</span> · train apart, move together.
            </p>
            <div className="rl-header__end">
              <span className="rl-local" title="Your crew notes are saved only in this browser profile; teammates do not have accounts">
                Local only
              </span>
              {ctx.isDefault ? (
                <span className="rl-default">Default mode</span>
              ) : (
                <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={() => void ctx.makeDefault()}>
                  Make default
                </button>
              )}
              <ThemeButton className="rl-btn rl-btn--ghost rl-btn--small rl-theme" />
              <button type="button" className="rl-btn rl-btn--ghost rl-btn--small" onClick={() => void ctx.exit()} aria-label="Exit Relay">
                Exit
              </button>
            </div>
          </div>
          <nav className="rl-nav" aria-label="Relay sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('relay', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('rl-nav__link', section === item && 'is-active')}
              >
                <i aria-hidden="true">{pad2(index + 1)}</i>
                <span>{mode.sectionLabels[item]}</span>
              </Link>
            ))}
          </nav>
        </header>
        <main id="rl-main" className="rl-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="rl-foot">
          <div>
            <b>RELAY</b>
            <span>Your personal, on-device club notebook. You track real-life crew by hand — no accounts, no sync, no leaderboards.</span>
          </div>
          <span>Trakio · {fmt(today, { year: 'numeric' })} season</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
