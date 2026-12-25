import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, fmt, pad2 } from '../format'

export function LongGameShell() {
  const ctx = useModeShell('longgame')
  const { mode, section, today, displayName } = ctx

  return (
    <ModeContext.Provider value={ctx}>
      <div className="lg-root">
        <a className="lg-skip" href="#lg-main">Skip to the long view</a>
        <header className="lg-header">
          <div className="lg-ruleband">
            <span>Trakio · The Long Game</span>
            <span className="lg-ruleband__mid">A chronicle of real training, in four parts</span>
            <span>{fmt(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
          </div>
          <div className="lg-masthead">
            <Link to={mode.base} className="lg-logo" aria-label="The Long Game, Now page">
              <span className="lg-logo__vol" aria-hidden="true">Vol. I</span>
              <span className="lg-logo__title">The Long Game</span>
              <span className="lg-logo__sub">Training, seen from far enough away</span>
            </Link>
            <div className="lg-masthead__side">
              <p className="lg-reader">
                <span>Reading for</span>
                <b>{displayName}</b>
              </p>
              <div className="lg-header__end">
                <span className="lg-derived" title="Every timeline is built from your real plans, activity and run logs">
                  Live from your training
                </span>
                {ctx.isDefault ? (
                  <span className="lg-default">Default mode</span>
                ) : (
                  <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => void ctx.makeDefault()}>
                    Make default
                  </button>
                )}
                <ThemeButton className="lg-btn lg-btn--ghost lg-btn--small lg-theme" />
                <button type="button" className="lg-btn lg-btn--ghost lg-btn--small" onClick={() => void ctx.exit()} aria-label="Exit The Long Game">
                  Exit
                </button>
              </div>
            </div>
          </div>
          <nav className="lg-nav" aria-label="The Long Game sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('longgame', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('lg-nav__link', section === item && 'is-active')}
              >
                <i aria-hidden="true">{pad2(index + 1)}</i>
                <span>{mode.sectionLabels[item]}</span>
              </Link>
            ))}
          </nav>
        </header>
        <main id="lg-main" className="lg-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="lg-foot">
          <span>The Long Game · a longer view of your training</span>
          <span>Built from real plans, logs and activity — nothing staged</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
