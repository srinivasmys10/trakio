import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, fmt } from '../format'

function GaugeMark() {
  return (
    <svg viewBox="0 0 44 36" className="gg-mark" aria-hidden="true">
      <path d="M5 29a17 17 0 0 1 34 0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M9.5 24.5 12 26M15 17.5l2.2 1.6M22 14v3M29 17.5l-2.2 1.6M34.5 24.5 32 26" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M22 28 31 15" stroke="var(--gg-signal)" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="22" cy="28" r="3.4" fill="var(--gg-signal)" />
    </svg>
  )
}

const SECTION_TAG: Record<(typeof MODE_SECTIONS)[number], string> = {
  today: 'A',
  week: 'B',
  library: 'C',
  running: 'D',
}

export function GaugeShell() {
  const ctx = useModeShell('gauge')
  const { mode, section, today, displayName } = ctx
  return (
    <ModeContext.Provider value={ctx}>
      <div className="gg-root">
        <a className="gg-skip" href="#gg-main">Skip to the reading</a>
        <header className="gg-top">
          <div className="gg-top__plate">
            <Link to={mode.base} className="gg-brand" aria-label="Trakio Gauge, readiness">
              <GaugeMark />
              <span className="gg-brand__word">Gauge</span>
            </Link>
            <div className="gg-top__meta">
              <span className="gg-top__tag">Recovery instrument</span>
              <span>{fmt(today, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              <span>{displayName}</span>
            </div>
          </div>
          <div className="gg-top__strip">
            <nav className="gg-nav" aria-label="Gauge sections">
              {MODE_SECTIONS.map(item => (
                <Link
                  key={item}
                  to={modePath('gauge', item)}
                  aria-current={section === item ? 'page' : undefined}
                  className={cx('gg-nav__link', section === item && 'is-active')}
                >
                  <span className="gg-nav__tag" aria-hidden="true">{SECTION_TAG[item]}</span>
                  {mode.sectionLabels[item]}
                </Link>
              ))}
            </nav>
            <div className="gg-top__end">
              {ctx.isDefault ? (
                <span className="gg-default">Default · on</span>
              ) : (
                <button type="button" className="gg-btn gg-btn--quiet" onClick={() => void ctx.makeDefault()}>Make default</button>
              )}
              <ThemeButton className="gg-icon-btn" />
              <button type="button" className="gg-btn gg-btn--quiet" onClick={() => void ctx.exit()} aria-label="Exit Gauge">Exit</button>
            </div>
          </div>
        </header>
        <div className="gg-tickbar" aria-hidden="true">
          {Array.from({ length: 48 }, (_, index) => <i key={index} />)}
        </div>
        <main id="gg-main" className="gg-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="gg-foot">
          <span>TRAKIO · GAUGE</span>
          <span>RECOVERY IS THE FIRST SET · CHECK-INS SAVED TO YOUR ACCOUNT</span>
          <span>{displayName.toUpperCase()}</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
