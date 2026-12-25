import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, dayOfYear, fmt } from '../format'

function IsobarMark() {
  return (
    <svg className="mc-mark" viewBox="0 0 44 44" aria-hidden="true" focusable="false">
      <rect x="1.5" y="1.5" width="41" height="41" rx="11" className="mc-mark__plate" />
      <ellipse cx="22" cy="23" rx="17" ry="11" className="mc-mark__iso" />
      <ellipse cx="22" cy="23" rx="11" ry="7" className="mc-mark__iso" />
      <ellipse cx="22" cy="23" rx="5" ry="3.2" className="mc-mark__iso is-strong" />
      <circle cx="31" cy="12" r="4.4" className="mc-mark__sun" />
      <path d="M5 30c6-5 12-1 18-3" className="mc-mark__front" fill="none" />
    </svg>
  )
}

export function MicroclimateShell() {
  const ctx = useModeShell('microclimate')
  const { mode, section, today, displayName } = ctx
  const station = String(10 + (dayOfYear(today) % 89)).padStart(3, '0')

  return (
    <ModeContext.Provider value={ctx}>
      <div className="mc-root">
        <a className="mc-skip" href="#mc-main">Skip to the forecast</a>
        <header className="mc-header">
          <div className="mc-header__top">
            <Link to={mode.base} className="mc-brand" aria-label="Trakio Microclimate, Now">
              <IsobarMark />
              <span className="mc-brand__text">
                <b>Trakio <i>Microclimate</i></b>
                <small>Station {station} · {displayName}’s sky</small>
              </span>
            </Link>
            <div className="mc-header__meta">
              <span className="mc-date">{fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
              <div className="mc-header__actions">
                {ctx.isDefault ? (
                  <span className="mc-default">Default station</span>
                ) : (
                  <button type="button" className="mc-linkbtn" onClick={() => void ctx.makeDefault()}>Make default</button>
                )}
                <ThemeButton className="mc-linkbtn mc-theme" />
                <button
                  type="button"
                  className="mc-linkbtn"
                  onClick={() => void ctx.exit()}
                  aria-label="Exit Microclimate to the standard app"
                >
                  Exit
                </button>
              </div>
            </div>
          </div>
          <nav className="mc-nav" aria-label="Microclimate sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('microclimate', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('mc-nav__link', section === item && 'is-active')}
              >
                <span aria-hidden="true" className="mc-nav__no">{String(index + 1).padStart(2, '0')}</span>
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
        </header>
        <main id="mc-main" className="mc-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="mc-foot">
          <span>Trakio · Microclimate · read from real training</span>
          <span>Station {station} · {fmt(today, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
