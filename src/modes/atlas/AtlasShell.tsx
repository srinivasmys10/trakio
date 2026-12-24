import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, fmt, pad2 } from '../format'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return `${parts[0]?.[0] ?? 'T'}${parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : ''}`.toUpperCase()
}

export function AtlasShell() {
  const ctx = useModeShell('atlas')
  const { mode, section, today, displayName } = ctx
  const stamp = `${fmt(today, { weekday: 'short' }).toUpperCase()} · ${today.slice(8, 10)}.${today.slice(5, 7)}.${today.slice(2, 4)}`

  return (
    <ModeContext.Provider value={ctx}>
      <div className="ba-root">
        <a className="ba-skip" href="#ba-main">Skip to content</a>
        <header className="ba-top">
          <Link to={mode.base} className="ba-brand" aria-label="Trakio Body Atlas, today">
            <b>TRAKIO</b>
            <span>/ Body Atlas</span>
          </Link>
          <nav className="ba-nav" aria-label="Body Atlas sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('atlas', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('ba-nav__link', section === item && 'is-active')}
              >
                <i>{pad2(index + 1)}</i>
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
          <div className="ba-top__end">
            <span className="ba-stamp">{stamp}</span>
            {ctx.isDefault ? (
              <span className="ba-tag">Default</span>
            ) : (
              <button type="button" className="ba-ghost" onClick={() => void ctx.makeDefault()}>Make default</button>
            )}
            <ThemeButton className="ba-ghost" />
            <button type="button" className="ba-ghost" onClick={() => void ctx.exit()} aria-label="Exit Body Atlas">Exit</button>
            <span className="ba-avatar" title={displayName} aria-hidden="true">{initials(displayName)}</span>
          </div>
        </header>
        <main id="ba-main" className="ba-main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </ModeContext.Provider>
  )
}
