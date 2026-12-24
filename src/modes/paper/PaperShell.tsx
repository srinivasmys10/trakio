import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, dayOfYear, fmt } from '../format'

export function PaperShell() {
  const ctx = useModeShell('paper')
  const { mode, section, today, displayName } = ctx
  const folio = dayOfYear(today)

  return (
    <ModeContext.Provider value={ctx}>
      <div className="pl-root">
        <a className="pl-skip" href="#pl-main">Skip to the page</a>
        <header className="pl-mast">
          <div className="pl-mast__rule">
            <span>{fmt(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
            <span>No. {folio}</span>
          </div>
          <Link to={mode.base} className="pl-mast__title" aria-label="Trakio Paper Ledger, today">
            Trakio<span aria-hidden="true">.</span>
          </Link>
          <p className="pl-mast__sub">A register of strength &amp; running, kept by {displayName}</p>
          <nav className="pl-nav" aria-label="Paper Ledger sections">
            {MODE_SECTIONS.map(item => (
              <Link
                key={item}
                to={modePath('paper', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('pl-nav__link', section === item && 'is-active')}
              >
                {mode.sectionLabels[item]}
              </Link>
            ))}
          </nav>
          <div className="pl-mast__actions">
            {ctx.isDefault ? (
              <span className="pl-mast__note">Default mode</span>
            ) : (
              <button type="button" className="pl-link" onClick={() => void ctx.makeDefault()}>Make default</button>
            )}
            <ThemeButton className="pl-link" />
            <button type="button" className="pl-link" onClick={() => void ctx.exit()} aria-label="Exit Paper Ledger">
              Exit to standard app
            </button>
          </div>
        </header>
        <main id="pl-main" className="pl-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="pl-foot">
          <span>— {folio} —</span>
          <span>Trakio · Paper Ledger · set in Newsreader &amp; Archivo</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
