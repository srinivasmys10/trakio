import { useEffect, useRef, useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import type { LevelInfo } from '../../lib/arcade'
import { ModeContext, useModeShell } from '../ModeContext'
import { MODE_SECTIONS, modePath } from '../registry'
import { cx, fmt, pad2 } from '../format'
import { ExitIcon, FlameIcon, StarIcon } from '../icons'
import { ArcadeFace, ArcadeModal } from './parts'
import { onSummaryChange, useArcadeSummary } from './summary'
import { ArcadeContext } from './context'

function BrandMark() {
  return (
    <svg viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden="true">
      <path d="M4 4h24v24H4z" fill="#ffe14a" />
      <path d="M8 8h16v4H8zM8 12h4v8H8zM20 12h4v8h-4zM12 20h8v4h-8zM12 12h8v4h-8z" fill="#0b0d24" />
      <path d="M12 12h8v4h-8z" fill="#36e7ff" />
    </svg>
  )
}

function Rays() {
  return (
    <svg className="aq-levelup__rays" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="60" r="24" fill="#ffe14a" />
      <g stroke="#ffe14a" strokeWidth="7" strokeLinecap="square">
        <path d="M60 4v16M60 100v16M4 60h16M100 60h16M20 20l11 11M89 89l11 11M100 20 89 31M31 89 20 100" />
      </g>
      <circle cx="60" cy="60" r="12" fill="#07091c" />
    </svg>
  )
}

export function ArcadeShell() {
  const ctx = useModeShell('arcade')
  const { mode, section, today, displayName, userId, onChange } = ctx
  const arcade = useArcadeSummary(userId, today)
  const { summary, refresh } = arcade

  const [playerOpen, setPlayerOpen] = useState(false)
  const [levelUp, setLevelUp] = useState<LevelInfo | null>(null)
  const [float, setFloat] = useState({ text: '', tone: 0, show: false })
  const floatTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Real training changes in any arcade page → resync the ledger.
  useEffect(() => onChange(() => { void refresh() }), [onChange, refresh])

  // XP pop-up and level-up celebration, driven by real ledger changes.
  useEffect(() => {
    const unsubscribe = onSummaryChange((next, previous) => {
      if (next.xp > previous.xp) {
        const delta = next.xp - previous.xp
        if (floatTimer.current) clearTimeout(floatTimer.current)
        setFloat({ text: `+${delta} XP`, tone: delta >= 80 ? 1 : delta >= 50 ? 2 : 0, show: true })
        floatTimer.current = setTimeout(() => setFloat(current => ({ ...current, show: false })), 2000)
      }
      if (next.level.level > previous.level.level) setLevelUp(next.level)
    })
    return () => {
      unsubscribe()
      if (floatTimer.current) clearTimeout(floatTimer.current)
    }
  }, [])

  const firstName = displayName.trim().split(/\s+/)[0] || 'Player'
  const level = summary?.level

  return (
    <ModeContext.Provider value={ctx}>
      <ArcadeContext.Provider value={{ summary, openPlayer: () => setPlayerOpen(true) }}>
        <div className="arcade-root">
          <a className="aq-skip" href="#aq-main">Skip to quest log</a>
          <div className="aq-scan" aria-hidden="true" />

          <header className="aq-hud">
            <Link to={mode.base} className="aq-brand">
              <span className="aq-brand__mark"><BrandMark /></span>
              <span className="aq-brand__text"><b>TRAKIO</b><small>ARCADE</small></span>
            </Link>

            <nav className="aq-hud-nav" aria-label="Arcade sections">
              {MODE_SECTIONS.map((item, index) => (
                <Link
                  key={item}
                  to={modePath('arcade', item)}
                  aria-current={section === item ? 'page' : undefined}
                  className={cx('aq-hud-nav__link', section === item && 'is-active')}
                >
                  <i>{pad2(index + 1)}</i>
                  <span>{mode.sectionLabels[item]}</span>
                </Link>
              ))}
            </nav>

            <div className="aq-hud-player">
              <span className="aq-chip aq-chip--streak" title={`${summary?.streak.current ?? 0} day streak`} data-testid="arcade-streak">
                <FlameIcon />
                <b>{summary?.streak.current ?? 0}</b>
                <span className="aq-sr-only"> day streak</span>
              </span>
              <span className="aq-chip aq-chip--xp" title="Total XP earned" data-testid="arcade-xp">
                <StarIcon />
                <b>{summary ? summary.xp.toLocaleString() : '—'}</b>
                <span className="aq-sr-only"> XP</span>
              </span>
              <button type="button" className="aq-hud-icon" onClick={() => void ctx.exit()} aria-label="Exit arcade mode" title="Exit arcade mode">
                <ExitIcon />
              </button>
              <button type="button" className="aq-player-card" onClick={() => setPlayerOpen(true)}>
                <span className="aq-avatar"><ArcadeFace /></span>
                <span className="aq-player-card__meta">
                  <b>{firstName.toUpperCase()}</b>
                  <small data-testid="arcade-level">LV {level?.level ?? '—'}</small>
                </span>
                <span className="aq-sr-only"> Open player card for {displayName}{level ? `, level ${level.level}` : ''}</span>
              </button>
            </div>
          </header>

          <main id="aq-main" className="aq-main" tabIndex={-1}>
            {arcade.error ? (
              <div className="aq-alert" role="alert">
                <b>Arcade progress unavailable.</b> Your real workouts still save —{' '}
                <button type="button" onClick={() => void refresh()} className="aq-link-btn">try loading XP again</button>.
              </div>
            ) : null}
            <Outlet />
          </main>

          <div className={cx('aq-xp-float', float.show && 'is-show', float.tone === 1 && 'is-pink', float.tone === 2 && 'is-cyan')} role="status" aria-live="polite">
            {float.text}
          </div>

          <ArcadeModal
            open={playerOpen}
            onOpenChange={setPlayerOpen}
            eyebrow="Player one"
            title="Player card"
            description="Built from your real Trakio training. Every XP point came from a logged workout or run."
          >
            {summary ? (
              <div className="aq-player-grid">
                <div className="aq-player-card-box">
                  <span className="aq-avatar aq-avatar--lg"><ArcadeFace /></span>
                  <b>{displayName}</b>
                  <small>LV {summary.level.level} · {summary.level.title}</small>
                  <div className="aq-level-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, summary.level.pct)}%` }} /></div>
                  <p className="aq-player-card-box__xp">{summary.level.xpIntoLevel} / {summary.level.xpForNext} XP to level {summary.level.level + 1}</p>
                </div>
                <div className="aq-player-info">
                  <h3>Record</h3>
                  <div className="aq-stat-rows">
                    <div className="aq-stat-row"><span>Exercises</span><b>{summary.totals.exercises}</b></div>
                    <div className="aq-stat-row"><span>Full days</span><b>{summary.totals.days}</b></div>
                    <div className="aq-stat-row"><span>Runs</span><b>{summary.totals.runs}</b></div>
                    <div className="aq-stat-row"><span>Long runs</span><b>{summary.totals.longRuns}</b></div>
                    <div className="aq-stat-row"><span>Phases cleared</span><b>{summary.totals.phases}</b></div>
                    <div className="aq-stat-row"><span>Best streak</span><b>{summary.streak.longest}</b></div>
                  </div>
                  <h3>Badges</h3>
                  <div className="aq-badges">
                    {summary.badges.map(badge => (
                      <span key={badge.id} className={cx('aq-badge', `aq-badge--${badge.tone}`, !badge.earned && 'is-locked')} title={badge.description}>
                        {badge.earned ? badge.label : `🔒 ${badge.description}`}
                      </span>
                    ))}
                  </div>
                  {summary.recent.length > 0 ? (
                    <>
                      <h3>Recent loot</h3>
                      <ul className="aq-loot-list">
                        {summary.recent.slice(0, 5).map(event => (
                          <li key={event.refKey}>
                            <span>{event.label} · {fmt(event.earnedOn, { month: 'short', day: 'numeric' })}</span>
                            <b>+{event.xp} XP</b>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="aq-muted-note">Clear your first quest to start earning XP.</p>
                  )}
                </div>
              </div>
            ) : (
              <p className="aq-muted-note">Loading your player card…</p>
            )}
            <div className="aq-modal-actions">
              <button type="button" className="aq-btn aq-btn--ghost" onClick={() => setPlayerOpen(false)}>Close</button>
              {ctx.isDefault ? null : (
                <button type="button" className="aq-btn aq-btn--ghost" onClick={() => void ctx.makeDefault()}>Make Arcade my default</button>
              )}
              <button type="button" className="aq-btn" onClick={() => void ctx.exit()}>Exit to standard app</button>
            </div>
          </ArcadeModal>

          <ArcadeModal open={levelUp !== null} onOpenChange={(open) => { if (!open) setLevelUp(null) }} title="Level up!" description="A real milestone from real training." size="sm">
            {levelUp ? (
              <div className="aq-levelup">
                <Rays />
                <p className="aq-kicker aq-kicker--yellow">Level {levelUp.level} reached</p>
                <h2>{levelUp.title}</h2>
                <p>You have earned <b>{levelUp.nextLevelAt.toLocaleString()}+ XP</b>. Keep clearing quests and logging boss runs to climb.</p>
                <div className="aq-modal-actions aq-modal-actions--center">
                  <button type="button" className="aq-btn" onClick={() => setLevelUp(null)}>Keep questing</button>
                </div>
              </div>
            ) : null}
          </ArcadeModal>
        </div>
      </ArcadeContext.Provider>
    </ModeContext.Provider>
  )
}
