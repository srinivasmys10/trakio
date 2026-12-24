import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, dayOfYear, fmt } from '../format'

function LoomMark() {
  return (
    <svg className="lm-mark" viewBox="0 0 44 44" aria-hidden="true" focusable="false">
      <rect x="4" y="21" width="36" height="5" rx="1.5" fill="var(--lm-wood)" />
      <rect x="6" y="8" width="5" height="15" rx="1.5" fill="var(--lm-wood)" />
      <rect x="33" y="8" width="5" height="15" rx="1.5" fill="var(--lm-wood)" />
      <rect x="6" y="30" width="5" height="9" rx="1.5" fill="var(--lm-wood)" />
      <rect x="33" y="30" width="5" height="9" rx="1.5" fill="var(--lm-wood)" />
      <rect x="11" y="11" width="22" height="19" rx="1" fill="var(--lm-linen)" />
      {[0, 1, 2, 3].map(i => (
        <rect key={i} x="11" y={13 + i * 4.6} width="22" height="3" fill={i % 2 === 0 ? 'var(--lm-indigo)' : 'var(--lm-madder)'} opacity={i === 3 ? 0.85 : 1} />
      ))}
      <path d="M11 12v3M33 12v3M11 26v3M33 26v3" stroke="var(--lm-linen)" strokeWidth="1.2" />
      <rect x="4" y="8" width="36" height="3" rx="1" fill="var(--lm-wood-warm)" />
    </svg>
  )
}

export function LoomShell() {
  const ctx = useModeShell('loom')
  const { mode, section, today, displayName } = ctx
  const boltNo = 10 + (dayOfYear(today) % 90)

  return (
    <ModeContext.Provider value={ctx}>
      <div className="lm-root">
        <a className="lm-skip" href="#lm-main">Skip to the cloth</a>
        <header className="lm-header">
          <div className="lm-header__top">
            <Link to={mode.base} className="lm-brand" aria-label="Trakio Loom, On the Loom">
              <LoomMark />
              <span className="lm-brand__text">
                <b>Trakio <i>Loom</i></b>
                <small>Bolt № {boltNo} · {displayName}’s cloth</small>
              </span>
            </Link>
            <div className="lm-header__meta">
              <span className="lm-date">{fmt(today, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
              <div className="lm-header__actions">
                {ctx.isDefault ? (
                  <span className="lm-default">Default cloth</span>
                ) : (
                  <button type="button" className="lm-linkbtn" onClick={() => void ctx.makeDefault()}>Make default</button>
                )}
                <ThemeButton className="lm-linkbtn lm-theme" />
                <button
                  type="button"
                  className="lm-linkbtn"
                  onClick={() => void ctx.exit()}
                  aria-label="Exit Loom to the standard app"
                >
                  Exit
                </button>
              </div>
            </div>
          </div>
          <nav className="lm-nav" aria-label="Loom sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('loom', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('lm-nav__link', section === item && 'is-active')}
              >
                <span aria-hidden="true" className="lm-nav__no">0{index + 1}</span>
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
        </header>
        <main id="lm-main" className="lm-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="lm-foot">
          <span>Trakio · Loom · woven from real training</span>
          <span>Bolt № {boltNo} · {fmt(today, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
