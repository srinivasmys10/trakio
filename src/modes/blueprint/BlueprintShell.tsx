import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, pad2, stamp } from '../format'

export function BlueprintShell() {
  const ctx = useModeShell('blueprint')
  const { mode, section, today, displayName } = ctx

  return (
    <ModeContext.Provider value={ctx}>
      <div className="bp-root">
        <a className="bp-skip" href="#bp-main">Skip to drawing sheet</a>
        <header className="bp-top">
          <Link to={mode.base} className="bp-brand" aria-label="Trakio Training Blueprint, assembly sheet">
            <b>TRAKIO</b>
            <span>Drafting office / Set 04</span>
          </Link>
          <nav className="bp-tabs" aria-label="Training Blueprint sheets">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('blueprint', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('bp-tab', section === item && 'is-active')}
              >
                <i>Sheet {pad2(index + 1)}</i>
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
          <div className="bp-top__end">
            <span className="bp-meta">Drawn by {displayName.toUpperCase()} · {stamp(today)}</span>
            {ctx.isDefault ? (
              <span className="bp-stampline">Default set</span>
            ) : (
              <button type="button" className="bp-btn bp-btn--line" onClick={() => void ctx.makeDefault()}>Make default</button>
            )}
            <ThemeButton className="bp-btn bp-btn--line" />
            <button type="button" className="bp-btn bp-btn--line" onClick={() => void ctx.exit()} aria-label="Exit Training Blueprint">Exit</button>
          </div>
        </header>
        <main id="bp-main" className="bp-main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </ModeContext.Provider>
  )
}
