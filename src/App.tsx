import { lazy, memo, Suspense, useEffect, useRef } from 'react'
import { Routes, Route, Navigate, useLocation, Link } from 'react-router-dom'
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
import SettingsMenu from './components/SettingsMenu'
import Icon, { type IconName } from './components/Icon'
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
const DataSettingsPage = lazy(() => import('./features/settings/DataSettingsPage'))
const ToolsPage = lazy(() => import('./features/tools/ToolsPage'))
const BodyPage = lazy(() => import('./features/body/BodyPage'))
const PlacesPage = lazy(() => import('./features/places/PlacesPage'))
const StrengthApp = lazy(() => import('./features/strength/StrengthApp'))

/** Signing out wipes this device's data for the account, including a run still being recorded: ask first. */
async function signOutChecked(userId: string): Promise<void> {
  let recording = false
  let strengthDraft = false
  try { recording = await hasSavedRecording(userId) } catch { /* storage unavailable: nothing to lose */ }
  try {
    const { hasStrengthDraft } = await import('./lib/offline/strengthDraftStore')
    strengthDraft = await hasStrengthDraft(userId)
  } catch { /* storage unavailable */ }
  if (recording && !window.confirm('A run is still being recorded on this device. Signing out deletes it. Sign out anyway?')) return
  if (strengthDraft && !window.confirm('An unfinished strength workout is saved on this device. Signing out deletes it. Sign out anyway?')) return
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

// Primary navigation: shown in the header on desktop and the dock on mobile.
const NAV_FEATURES: FeatureDef[] = [
  { id: 'workout',  label: 'Workout',  icon: 'workout',  path: '/workout',  title: 'Workout Planner' },
  { id: 'running',  label: 'Running',  icon: 'running',  path: '/running',  title: 'Running' },
]

// Features & changelog is reached from Settings, not the primary navigation.
const FEATURES_PAGE: FeatureDef = {
  id: 'features', label: 'Features', icon: 'features', path: '/features', title: 'Features & changelog',
}
const ROUTE_FEATURES: FeatureDef[] = [...NAV_FEATURES, FEATURES_PAGE]

const AUTH_NAV: NavItem[] = NAV_FEATURES.map(({ id, label, icon }) => ({ id, label, icon }))

function featureForPath(pathname: string): FeatureDef {
  return ROUTE_FEATURES.find(feature => pathname === feature.path || pathname.startsWith(`${feature.path}/`)) ?? NAV_FEATURES[0]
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
  const { pathname } = useLocation()
  const recording = pathname.startsWith('/record')
  return (
    <header className="app-header">
      <div className="app-header__inner">
        <Link to="/running" className="app-brand" aria-label="Trakio home">
          <span className="app-brand__mark" aria-hidden="true"><Icon name="route" size={20} /></span>
          <span className="app-brand__word">Trakio</span>
        </Link>
        <span className="app-header__divider" aria-hidden="true" />
        <span className="app-header__title">{active.title}</span>

        <nav className="app-nav" aria-label="Primary">
          {NAV_FEATURES.map((item) => {
            const isActive = active.id === item.id
            return (
              <Link
                key={item.id}
                to={item.path}
                className={`app-nav__item${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon name={item.icon as IconName} size={18} />
                <span>{item.label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="app-header__controls">
          <Link
            to="/record"
            className={`app-record-cta${recording ? ' is-active' : ''}`}
            aria-current={recording ? 'page' : undefined}
          >
            <Icon name="record" size={18} />
            <span>Record</span>
          </Link>
          <div className="app-header__modes"><ModesMenu /></div>
          <SettingsMenu />
          <ThemeToggle theme={theme} onToggle={onToggle} />
          <UserMenu user={user} onSignOut={() => signOutChecked(user.id)} />
        </div>
      </div>
    </header>
  )
})

interface DockProps {
  nav:    NavItem[]
  active: FeatureDef
}

const BottomNav = memo(function BottomNav({ nav, active }: DockProps) {
  const { pathname } = useLocation()
  const recording = pathname.startsWith('/record')
  const left = nav.filter(item => item.id === 'workout' || item.id === 'running')
  const right = nav.filter(item => item.id !== 'workout' && item.id !== 'running')
  const dockLink = (item: NavItem) => {
    const def = ROUTE_FEATURES.find(f => f.id === item.id)
    const isActive = active.id === item.id
    return (
      <Link
        key={item.id}
        to={def?.path ?? '/workout'}
        className={`app-dock__item${isActive ? ' is-active' : ''}`}
        aria-current={isActive ? 'page' : undefined}
      >
        <Icon name={item.icon as IconName} size={21} />
        <span>{item.label}</span>
      </Link>
    )
  }
  return (
    <nav aria-label="Primary" className="app-dock">
      {left.map(dockLink)}
      <Link
        to="/record"
        className={`app-dock__record${recording ? ' is-active' : ''}`}
        aria-current={recording ? 'page' : undefined}
        aria-label="Record a run or walk"
      >
        <span className="app-dock__record-circle" aria-hidden="true"><Icon name="record" size={24} /></span>
        <span>Record</span>
      </Link>
      {right.map(dockLink)}
      <div className="app-dock__modes"><ModesMenu variant="dock" /></div>
    </nav>
  )
})

function Shell({ nav, theme, onToggle, user, children }: ShellProps) {
  const { pathname } = useLocation()
  const active    = featureForPath(pathname)

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <Header active={active} theme={theme} onToggle={onToggle} user={user} />
      <main id="main-content" tabIndex={-1} className="app-main">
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
            <Route path="/settings/data" element={<DataSettingsPage />} />
            <Route path="/tools" element={<ToolsPage />} />
            <Route path="/body" element={<BodyPage />} />
            <Route path="/places" element={<PlacesPage />} />
            <Route path="/strength" element={<Navigate to="/workout?tab=strength" replace />} />
            <Route path="/strength/*" element={<StrengthApp />} />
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
    <div role="status" aria-live="polite" className="app-splash">
      <div aria-hidden="true" className="app-brand__mark app-brand__mark--lg"><Icon name="route" size={26} /></div>
      <div style={{ fontSize: 14, color: 'var(--text-secondary)', fontWeight: 500 }}>Loading…</div>
    </div>
  )

  if (!user) return <AuthPage />

  return <TrainingApp key={user.id} user={user} />
}
