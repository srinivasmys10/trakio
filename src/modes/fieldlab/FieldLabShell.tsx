import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, fmt, pad2 } from '../format'

export function FieldLabShell() {
  const ctx = useModeShell('fieldlab')
  const { mode, section, today, displayName } = ctx

  return (
    <ModeContext.Provider value={ctx}>
      <div className="fl-root">
        <a className="fl-skip" href="#fl-main">Skip to lab notes</a>
        <header className="fl-header">
          <div className="fl-header__brand">
            <Link to={mode.base} className="fl-logo" aria-label="Trakio Field Lab, experiment page">
              <span className="fl-logo__mark" aria-hidden="true">
                <i />
                <i />
              </span>
              <span className="fl-logo__text">
                <b>FIELD LAB</b>
                <small>Self-experimentation notebook</small>
              </span>
            </Link>
            <p className="fl-specimen" translate="no">
              <span>SPECIMEN</span>
              <b>{displayName}</b>
              <i>n = 1</i>
            </p>
          </div>
          <nav className="fl-nav" aria-label="Field Lab sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('fieldlab', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('fl-nav__link', section === item && 'is-active')}
              >
                <i aria-hidden="true">{pad2(index + 1)}</i>
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
          <div className="fl-header__end">
            <span className="fl-local" title="Experiment notebook data is saved to your account and cached on this device">
              Saved to account
            </span>
            {ctx.isDefault ? (
              <span className="fl-default">Default mode</span>
            ) : (
              <button type="button" className="fl-btn fl-btn--ghost" onClick={() => void ctx.makeDefault()}>
                Make default
              </button>
            )}
            <ThemeButton className="fl-btn fl-btn--ghost fl-theme" />
            <button
              type="button"
              className="fl-btn fl-btn--ghost"
              onClick={() => void ctx.exit()}
              aria-label="Exit Field Lab"
            >
              Exit
            </button>
          </div>
        </header>
        <div className="fl-strip" aria-hidden="true">
          <span>NOTEBOOK 07</span>
          <span>GRAPH 5 mm</span>
          <span>{fmt(today, { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()}</span>
          <span>LOCAL-FIRST · N = 1</span>
        </div>
        <main id="fl-main" className="fl-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="fl-foot">
          <span>Trakio · Field Lab</span>
          <span>Test it on yourself. Keep what works.</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
