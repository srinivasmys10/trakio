import { Routes, Route, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { useTheme } from './hooks/useTheme'
import { signOut } from './lib/auth'
import AuthGate     from './components/AuthGate'
import ThemeToggle  from './components/ThemeToggle'
import UserMenu     from './components/UserMenu'
import WorkoutPlanner from './pages/WorkoutPlanner'
import MarathonPlan   from './pages/MarathonPlan'
import type { NavId, NavItem } from './types'

// ─── Nav config ───────────────────────────────────────────────────────────────

const AUTH_NAV: NavItem[] = [
  { id: 'workout',  label: 'Workout',  icon: '💪' },
  { id: 'marathon', label: 'Marathon', icon: '🏁' },
]

const NAV_TO_PATH: Record<NavId, string> = {
  workout:  '/workout',
  marathon: '/marathon',
}

const PATH_TO_NAV: Record<string, NavId> = {
  '/':         'workout',
  '/workout':  'workout',
  '/marathon': 'marathon',
}

// ─── Shared Shell ─────────────────────────────────────────────────────────────

interface ShellProps {
  nav:      NavItem[]
  theme:    'dark' | 'light'
  onToggle: () => void
  user:     { id: string; email?: string; name?: string; avatarUrl?: string; provider: string }
  children: React.ReactNode
}

function Shell({ nav, theme, onToggle, user, children }: ShellProps) {
  const navigate  = useNavigate()
  const { pathname } = useLocation()
  const activeId  = PATH_TO_NAV[pathname] ?? 'workout'

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100dvh', paddingBottom: 104 }}>
      {/* ── Header ── */}
      <header style={{
        background: 'var(--bg-header)',
        padding: 'max(12px, env(safe-area-inset-top)) 16px 10px',
        position: 'sticky', top: 0, zIndex: 100,
      }}>
        <div style={{ maxWidth: 1120, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>

            {/* ── Branding ── */}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 42, height: 42, borderRadius: '50%', flexShrink: 0,
                  background: 'var(--green)', color: 'var(--on-accent)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 19,
                }}>
                  {activeId === 'marathon' ? '🏁' : '💪'}
                </div>
                <div>
                  <div className="display" style={{ fontSize: 20, lineHeight: 1.1, color: 'var(--text-primary)' }}>
                    {activeId === 'marathon' ? 'Marathon Plan' : 'Workout Planner'}
                  </div>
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

      {/* ── Page content ── */}
      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '20px 16px 8px' }}>
        {children}
      </main>

      {/* ── Bottom nav — floating pill bar ── */}
      <nav style={{
        position: 'fixed', left: 12, right: 12,
        bottom: 'max(12px, env(safe-area-inset-bottom))',
        maxWidth: 480, margin: '0 auto',
        background: 'var(--bg-nav)', border: '1px solid var(--border)',
        borderRadius: 999, boxShadow: 'var(--shadow)',
        display: 'flex', alignItems: 'center', gap: 4, padding: 5,
        zIndex: 100, backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)',
      }}>
        {nav.map((item) => {
          const active = activeId === item.id
          return (
            <button
              key={item.id}
              onClick={() => navigate(NAV_TO_PATH[item.id])}
              style={{
                flex: active ? 1.5 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                gap: 7, padding: '11px 10px', borderRadius: 999,
                background: active ? 'var(--green)' : 'transparent',
                color: active ? 'var(--on-accent)' : 'var(--text-secondary)',
                border: 'none', cursor: 'pointer', transition: 'all 0.2s',
                fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
              }}
            >
              <span style={{ fontSize: 17, lineHeight: 1 }}>{item.icon}</span>
              {active && <span>{item.label}</span>}
            </button>
          )
        })}
      </nav>
    </div>
  )
}

// ─── Authenticated App ────────────────────────────────────────────────────────

type AuthUserShape = NonNullable<ReturnType<typeof useAuth>['user']>

function TrainingApp({ user }: { user: AuthUserShape }) {
  const { theme, toggleTheme } = useTheme()

  return (
    <Shell nav={AUTH_NAV} theme={theme} onToggle={toggleTheme} user={user}>
      <Routes>
        <Route path="/"         element={<WorkoutPlanner />} />
        <Route path="/workout"  element={<WorkoutPlanner />} />
        <Route path="/marathon" element={<MarathonPlan />} />
        {/* Catch-all → Workout Planner */}
        <Route path="*"         element={<WorkoutPlanner />} />
      </Routes>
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
      <div style={{ position: 'fixed', top: 16, right: 20, zIndex: 200 }}>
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
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100dvh', gap: 12, background: 'var(--bg)' }}>
      <div style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--green)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🏃</div>
      <div style={{ fontSize: 14, color: 'var(--text-muted)', fontWeight: 500 }}>Loading…</div>
    </div>
  )

  if (!user) return <AuthPage />

  return <TrainingApp key={user.id} user={user} />
}
