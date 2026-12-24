import { Link, Outlet } from 'react-router-dom'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { ThemeButton } from '../ui'
import { cx, dayOfYear, fmt, pad2 } from '../format'

function Crest() {
  return (
    <svg className="mt-crest" viewBox="0 0 44 48" aria-hidden="true" focusable="false">
      <path d="M22 3 40 9v16c0 10-7 16-18 20C11 41 4 35 4 25V9L22 3Z" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="M22 12v16M14 20h16" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="22" cy="32" r="2.6" fill="currentColor" />
    </svg>
  )
}

export function MatchdayShell() {
  const ctx = useModeShell('matchday')
  const { mode, section, today, displayName } = ctx
  const issue = dayOfYear(today)

  return (
    <ModeContext.Provider value={ctx}>
      <div className="mt-root">
        <a className="mt-skip" href="#mt-main">Skip to the programme</a>

        {/* Broadcast score bug */}
        <div className="mt-bug" aria-label="Matchday broadcast bar">
          <span className="mt-bug__live"><i aria-hidden="true" /> Live</span>
          <span className="mt-bug__fixture">
            <b>{displayName.split(' ')[0]}</b>
            <span aria-hidden="true">vs</span>
            <b>The Plan</b>
          </span>
          <span className="mt-bug__clock">{fmt(today, { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase()} · {pad2(issue)}</span>
        </div>

        <header className="mt-head">
          <div className="mt-head__mast">
            <Link to={mode.base} className="mt-brand" aria-label="Matchday, today's programme">
              <Crest />
              <span className="mt-brand__text">
                <span className="mt-brand__kicker">Trakio Matchday Programme</span>
                <strong>Matchday</strong>
              </span>
            </Link>

            <div className="mt-head__end">
              <span className="mt-head__who">In the dugout: {displayName}</span>
              {ctx.isDefault ? (
                <span className="mt-default" aria-label="Matchday is your default mode">Default XI</span>
              ) : (
                <button type="button" className="mt-chip" onClick={() => void ctx.makeDefault()}>Make default</button>
              )}
              <ThemeButton className="mt-chip" />
              <button type="button" className="mt-chip mt-chip--exit" onClick={() => void ctx.exit()} aria-label="Exit Matchday">
                Exit
              </button>
            </div>
          </div>

          <nav className="mt-nav" aria-label="Matchday sections">
            {MODE_SECTIONS.map((item, index) => (
              <Link
                key={item}
                to={modePath('matchday', item)}
                aria-current={section === item ? 'page' : undefined}
                className={cx('mt-tab', section === item && 'is-active')}
              >
                <span className="mt-tab__no" aria-hidden="true">{pad2(index + 1)}</span>
                {mode.sectionLabels[item]}
              </Link>
            ))}
            <span className="mt-nav__issue" aria-hidden="true">Issue {pad2(issue)} · Kick-off {fmt(today, { weekday: 'long' })}</span>
          </nav>
        </header>

        <main id="mt-main" className="mt-main" tabIndex={-1}>
          <Outlet />
        </main>

        <footer className="mt-foot">
          <span>Matchday · Trakio · programme no. {pad2(issue)}</span>
          <span>Every fixture is real training on file</span>
          <span>Teamsheet by {displayName}</span>
        </footer>
      </div>
    </ModeContext.Provider>
  )
}
