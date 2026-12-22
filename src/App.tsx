import { lazy, memo, Suspense } from 'react'
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { useTheme } from './hooks/useTheme'
import { signOut } from './lib/auth'
import AuthGate     from './components/AuthGate'
import ThemeToggle  from './components/ThemeToggle'
import UserMenu     from './components/UserMenu'
import ErrorBoundary from './components/ErrorBoundary'
import type { NavItem, Theme } from './types'

import WorkoutPlanner from './pages/WorkoutPlanner'

// Secondary feature stays lazy; the default planner is loaded eagerly so the
// initial route never shows a Suspense fallback (React throttles revealing
// lazy content for ~300ms, which delayed every cold start).
const MarathonPlan = lazy(() => import('./pages/MarathonPlan'))

// ─── Feature registry (drives nav, routes and header title) ───────────────────

interface FeatureDef extends NavItem {
  path:  string
  title: string
}

const FEATURES: FeatureDef[] = [
  { id: 'workout',  label: 'Workout',  icon: '💪', path: '/workout',  title: 'Workout Planner' },
  { id: 'marathon', label: 'Marathon', icon: '🏁', path: '/marathon', title: 'Marathon Plan' },
]

const AUTH_NAV: NavItem[] = FEATURES.map(({ id, label, icon }) => ({ id, label, icon }))

function featureForPath(pathname: string): FeatureDef {
  if (pathname === '/marathon' || pathname.startsWith('/marathon/')) return FEATURES[1]
  return FEATURES[0]
}

// ─── Shared Shell ─────────────────────────────────────────────────────────────

interface ShellProps {
  nav:      NavItem[]
  theme:    Theme
  onToggle: () => void
  user:     { id: string; email?: string; name?: string; avatarUrl?: string; provider: string }
  children: React.ReactNode
}

interface HeaderProps {
  active:   FeatureDef
  theme:    Theme
  onToggle: () => void
  user:     ShellProps['user']
}

const Header = memo(function Header({ active, theme, onToggle, user }: HeaderProps) {
  return (
    <header style={{
      background: 'var(--bg-header)',
      padding: 'max(12px, env(safe-area-inset-top)) 16px 10px',
      position: 'sticky', top: 0, zIndex: 100,
      borderBottom: '1px solid var(--border)',
    }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>

          {/* ── Branding ── */}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div aria-hidden="true" className="emoji" style={{
                width: 42, height: 42, borderRadius: '50%', flexShrink: 0,
                background: 'var(--green)', color: 'var(--on-accent)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 19,
              }}>
                {active.icon}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h1 className="display" style={{
                  fontSize: 20, lineHeight: 1.1, color: 'var(--text-primary)',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {active.title}
                </h1>
              </div>
            </div>
          </div>

          {/* ── Right: controls ── */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <ThemeToggle theme={theme} onToggle={onToggle} />
            <UserMenu user={user} onSignOut={signOut} />
          </div>
        </div>
      </div>
    </header>
  )
})

interface BottomNavProps {
  nav:    NavItem[]
  active: FeatureDef
}

const BottomNav = memo(function BottomNav({ nav, active }: BottomNavProps) {
  const navigate = useNavigate()
  return (
    <nav aria-label="Primary" style={{
      position: 'fixed', left: 12, right: 12,
      bottom: 'max(12px, env(safe-area-inset-bottom))',
      maxWidth: 480, margin: '0 auto',
      background: 'var(--bg-nav)', border: '1px solid var(--border)',
      borderRadius: 999, boxShadow: 'var(--shadow)',
      display: 'flex', alignItems: 'center', gap: 4, padding: 5,
      zIndex: 100, backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)',
    }}>
      {nav.map((item) => {
        const isActive = active.id === item.id
        const def = FEATURES.find(f => f.id === item.id)
        return (
          <button
            key={item.id}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            onClick={() => navigate(def?.path ?? '/workout')}
            style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
              gap: 7, padding: '11px 10px', minHeight: 44, borderRadius: 999,
              background: isActive ? 'var(--green)' : 'transparent',
              color: isActive ? 'var(--on-accent)' : 'var(--text-secondary)',
              border: 'none', cursor: 'pointer', transition: 'background 0.2s, color 0.2s',
              fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
            }}
          >
            <span aria-hidden="true" className="emoji" style={{ fontSize: 17, lineHeight: 1 }}>{item.icon}</span>
            <span>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
})

function Shell({ nav, theme, onToggle, user, children }: ShellProps) {
  const { pathname } = useLocation()
  const active    = featureForPath(pathname)

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100dvh', paddingBottom: 104 }}>
      <a href="#main-content" className="skip-link">Skip to content</a>
      <Header active={active} theme={theme} onToggle={onToggle} user={user} />
      <main id="main-content" tabIndex={-1} style={{ maxWidth: 1120, margin: '0 auto', padding: '20px 16px 8px' }}>
        {children}
      </main>
      <BottomNav nav={nav} active={active} />
    </div>
  )
}

// ─── Authenticated App ────────────────────────────────────────────────────────

type AuthUserShape = NonNullable<ReturnType<typeof useAuth>['user']>

function PageFallback() {
  return (
    <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)', fontSize: 13 }}>
      Loading…
    </div>
  )
}

function TrainingApp({ user }: { user: AuthUserShape }) {
  const { theme, toggleTheme } = useTheme()

  return (
    <Shell nav={AUTH_NAV} theme={theme} onToggle={toggleTheme} user={user}>
      <ErrorBoundary>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/"          element={<WorkoutPlanner />} />
            <Route path="/workout/*" element={<WorkoutPlanner />} />
            <Route path="/marathon/:planId?" element={<MarathonPlan />} />
            {/* Catch-all → Workout Planner */}
            <Route path="*"          element={<WorkoutPlanner />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Shell>
  )
}

// ─── Auth page (sign-in / sign-up) ────────────────────────────────────────────

function AuthPage() {
  const { theme, toggleTheme } = useTheme()

  // Wrap AuthGate so theme toggle is still visible
  return (
    <div style={{ position: 'relative' }}>
      {/* Floating theme toggle top-right */}
      <div style={{
        position: 'fixed',
        top: 'max(16px, env(safe-area-inset-top))',
        right: 'max(20px, env(safe-area-inset-right))',
        zIndex: 200,
      }}>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </div>
      <AuthGate />
    </div>
  )
}

// ─── Root ─────────────────────────────────────────────────────────────────────

export default function App() {
  const { user, loading: authLoading } = useAuth()

  // Show auth loading splash
  if (authLoading) return (
    <div role="status" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100dvh', gap: 12, background: 'var(--bg)' }}>
      <div aria-hidden="true" style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--green)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🏃</div>
      <div style={{ fontSize: 14, color: 'var(--text-secondary)', fontWeight: 500 }}>Loading…</div>
    </div>
  )

  if (!user) return <AuthPage />

  return <TrainingApp key={user.id} user={user} />
}
