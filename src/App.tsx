import { lazy, memo, Suspense, useEffect, useRef } from 'react'
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { useTheme } from './hooks/useTheme'
import { signOut } from './lib/auth'
import { clearAccountLocalState } from './lib/accountCleanup'
import { setActiveOfflineUser } from './lib/offline/sync'
import AuthGate     from './components/AuthGate'
import ThemeToggle  from './components/ThemeToggle'
import UserMenu     from './components/UserMenu'
import ErrorBoundary from './components/ErrorBoundary'
import ModesMenu from './components/ModesMenu'
import { ToastProvider } from './components/Toast'
import OfflineStatusBar from './components/OfflineStatusBar'
import RecordingPill from './components/RecordingPill'
import { hasSavedRecording } from './lib/offline/recordingStore'
import { syncNativeRecordingStatus } from './lib/native/runRecorder'
import { cleanUpSharedFiles } from './lib/native/shareFile'
import { startHealthSync } from './lib/native/healthConnect'
import { modeTargetForPath } from './modes/registry'
import { usePreferredMode } from './modes/preferredMode'
import type { NavItem, Theme } from './types'

import WorkoutPlanner from './pages/WorkoutPlanner'

// Secondary feature stays lazy; the default planner is loaded eagerly so the
// initial route never shows a Suspense fallback (React throttles revealing
// lazy content for ~300ms, which delayed every cold start).
const Running = lazy(() => import('./pages/Running'))
// A recorded run's detail page: its own focused route, outside the standard
// shell and the mode routes, so a run opened from any mode stays on it.
const RunDetail = lazy(() => import('./features/running/detail/RunDetailPage'))
const RecordRun = lazy(() => import('./features/running/record/RecordPage'))
// M6 field-test diagnostics (Android; hidden entry from the record screen).
const Diagnostics = lazy(() => import('./features/diagnostics/DiagnosticsPage'))
// M9/M10 Google Health (Health Connect) settings, Android.
const HealthSettings = lazy(() => import('./features/health/HealthSettingsPage'))
const RecordingHelp = lazy(() => import('./features/help/RecordingHelpPage'))
const Features = lazy(() => import('./features/features/FeaturesPage'))

/** Signing out wipes this device's data for the account, including a run still being recorded: ask first. */
async function signOutChecked(userId: string): Promise<void> {
  let recording = false
  try { recording = await hasSavedRecording(userId) } catch { /* storage unavailable: nothing to lose */ }
  if (recording && !window.confirm('A run is still being recorded on this device. Signing out deletes it. Sign out anyway?')) return
  await signOut()
}

// Each mode is its own chunk (pages + stylesheet + fonts), loaded only when opened,
// so the standard app's startup cost is unchanged.
const ArcadeMode    = lazy(() => import('./modes/arcade'))
const PaperMode     = lazy(() => import('./modes/paper'))
const AtlasMode     = lazy(() => import('./modes/atlas'))
const BlueprintMode = lazy(() => import('./modes/blueprint'))
const KineticMode   = lazy(() => import('./modes/kinetic'))
const CampMode      = lazy(() => import('./modes/camp'))
const ScoreMode     = lazy(() => import('./modes/score'))
const MatchdayMode  = lazy(() => import('./modes/matchday'))
const TminusMode    = lazy(() => import('./modes/tminus'))
const CadenceMode   = lazy(() => import('./modes/cadence'))
const AllotmentMode = lazy(() => import('./modes/allotment'))
const LoomMode      = lazy(() => import('./modes/loom'))
const MicroclimateMode = lazy(() => import('./modes/microclimate'))
const GaugeMode     = lazy(() => import('./modes/gauge'))
const FieldLabMode  = lazy(() => import('./modes/fieldlab'))
const RelayMode     = lazy(() => import('./modes/relay'))
const LongGameMode  = lazy(() => import('./modes/longgame'))

// ─── Feature registry (drives nav, routes and header title) ───────────────────

interface FeatureDef extends NavItem {
  path:  string
  title: string
}

const FEATURES: FeatureDef[] = [
  { id: 'workout',  label: 'Workout',  icon: '💪', path: '/workout',  title: 'Workout Planner' },
  { id: 'running',  label: 'Running',  icon: '🏃', path: '/running',  title: 'Running' },
  { id: 'features', label: 'Features', icon: '✨', path: '/features', title: 'Features & changelog' },
]

const AUTH_NAV: NavItem[] = FEATURES
  .filter(feature => feature.id !== 'features')
  .map(({ id, label, icon }) => ({ id, label, icon }))

function featureForPath(pathname: string): FeatureDef {
  return FEATURES.find(feature => pathname === feature.path || pathname.startsWith(`${feature.path}/`)) ?? FEATURES[0]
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
            <ModesMenu />
            <ThemeToggle theme={theme} onToggle={onToggle} />
            <UserMenu user={user} onSignOut={() => signOutChecked(user.id)} />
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
              flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              gap: 5, padding: '11px 6px', minHeight: 44, borderRadius: 999,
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

function ModeFallback() {
  return (
    <div role="status" aria-live="polite" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100dvh', color: 'var(--text-muted)', fontSize: 13 }}>
      Opening mode…
    </div>
  )
}

/** The standard app. While a mode is the saved default, its pages redirect into that mode. */
function StandardApp({ user }: { user: AuthUserShape }) {
  const { theme, toggleTheme } = useTheme()
  const { pathname, search } = useLocation()
  const preferred = usePreferredMode(user.id)
  const target = preferred ? modeTargetForPath(preferred, pathname, search) : null
  if (target) return <Navigate to={target} replace />

  return (
    <Shell nav={AUTH_NAV} theme={theme} onToggle={toggleTheme} user={user}>
      <ErrorBoundary>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/"          element={<WorkoutPlanner />} />
            <Route path="/workout/*" element={<WorkoutPlanner />} />
            <Route path="/running/*"  element={<Running />} />
            <Route path="/features/*" element={<Features />} />
            {/* The old Marathon route now lives under Running */}
            <Route path="/marathon/*" element={<Navigate to="/running" replace />} />
            {/* Catch-all → Workout Planner */}
            <Route path="*"          element={<WorkoutPlanner />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Shell>
  )
}

function ModeRoute({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<ModeFallback />}>{children}</Suspense>
    </ErrorBoundary>
  )
}

function TrainingApp({ user }: { user: AuthUserShape }) {
  // Android: the service may still be recording from before the app was closed.
  useEffect(() => { void syncNativeRecordingStatus() }, [])
  useEffect(() => { void cleanUpSharedFiles() }, [])
  // Android: send runs waiting for Health Connect and, if enabled, import new ones.
  useEffect(() => { startHealthSync() }, [])
  return (
    <ToastProvider>
      <Routes>
        <Route path="/arcade/*"    element={<ModeRoute><ArcadeMode /></ModeRoute>} />
        <Route path="/paper/*"     element={<ModeRoute><PaperMode /></ModeRoute>} />
        <Route path="/atlas/*"     element={<ModeRoute><AtlasMode /></ModeRoute>} />
        <Route path="/blueprint/*" element={<ModeRoute><BlueprintMode /></ModeRoute>} />
        <Route path="/kinetic/*"   element={<ModeRoute><KineticMode /></ModeRoute>} />
        <Route path="/camp/*"      element={<ModeRoute><CampMode /></ModeRoute>} />
        <Route path="/score/*"     element={<ModeRoute><ScoreMode /></ModeRoute>} />
        <Route path="/matchday/*"  element={<ModeRoute><MatchdayMode /></ModeRoute>} />
        <Route path="/tminus/*"    element={<ModeRoute><TminusMode /></ModeRoute>} />
        <Route path="/cadence/*"   element={<ModeRoute><CadenceMode /></ModeRoute>} />
        <Route path="/allotment/*" element={<ModeRoute><AllotmentMode /></ModeRoute>} />
        <Route path="/loom/*"      element={<ModeRoute><LoomMode /></ModeRoute>} />
        <Route path="/microclimate/*" element={<ModeRoute><MicroclimateMode /></ModeRoute>} />
        <Route path="/gauge/*"     element={<ModeRoute><GaugeMode /></ModeRoute>} />
        <Route path="/fieldlab/*"  element={<ModeRoute><FieldLabMode /></ModeRoute>} />
        <Route path="/relay/*"     element={<ModeRoute><RelayMode /></ModeRoute>} />
        <Route path="/longgame/*"  element={<ModeRoute><LongGameMode /></ModeRoute>} />
        <Route path="/runs/:activityId" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><RunDetail /></Suspense></ErrorBoundary>} />
        <Route path="/record" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><RecordRun /></Suspense></ErrorBoundary>} />
        <Route path="/help/recording" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><RecordingHelp /></Suspense></ErrorBoundary>} />
        <Route path="/health" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><HealthSettings /></Suspense></ErrorBoundary>} />
        <Route path="/diagnostics" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><Diagnostics /></Suspense></ErrorBoundary>} />
        <Route path="*"            element={<StandardApp user={user} />} />
      </Routes>
      <OfflineStatusBar />
      <RecordingPill />
    </ToastProvider>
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
  const previousUserId = useRef<string | null>(null)

  useEffect(() => {
    const nextUserId = user?.id ?? null
    const previous = previousUserId.current
    previousUserId.current = nextUserId
    if (previous && previous !== nextUserId) {
      void clearAccountLocalState(previous)
    }
    setActiveOfflineUser(nextUserId)
  }, [user?.id])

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
