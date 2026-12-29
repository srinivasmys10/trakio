import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App'
import { getStoredSessionUser } from './lib/auth'
import { startOfflineSync } from './lib/offline/sync'
import { prefetchInitialData } from './lib/prefetch'
import { SNAPSHOT_MOUNT_BUDGET_MS, isShowingSnapshot, startScreenSnapshots } from './lib/screenSnapshot'
import { startNativeRuntime, hideNativeSplash } from './lib/native/runtime'
import { isNativeApp, shouldRegisterServiceWorker } from './lib/native/platform'
import { registerNativeBackHandler } from './lib/native/navigation'
import NativeBackHandler from './components/NativeBackHandler'
import { initTelemetry } from './lib/telemetry'

initTelemetry()

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found')

// Theme chrome, app-resume sync and native connectivity listeners. No-op in
// browsers; the native shell bundles the app so no service worker is needed.
const nativeRuntime = startNativeRuntime()
// Register before React mounts so early Android back/predictive-back and iOS
// edge-swipe events are never dropped. Navigation falls back to browser
// history until NativeBackHandler hands over the React Router navigate call.
void registerNativeBackHandler().catch(() => { /* keep native defaults */ })

const storedUser = getStoredSessionUser()

if (shouldRegisterServiceWorker()) {
  const register = () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* app still works without it */ })
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

// A saved copy of the planner may already be on screen (index.html paints it
// before this module loads). React's first render replaces it.
const showingSnapshot = isShowingSnapshot(root)

let mounted = false
function mount() {
  if (mounted) return
  mounted = true
  createRoot(root!).render(
    <StrictMode>
      <BrowserRouter>
        <NativeBackHandler />
        <App />
      </BrowserRouter>
    </StrictMode>,
  )
  startScreenSnapshots()
  hideNativeSplash()
}

// Wait for the self-hosted variable fonts used on first paint (and the
// initial data prefetch) under a short budget. Rendering once the fonts are
// decoded avoids a second full-page layout/relayout when they swap in.
const fontsReady = () => {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined
  if (!fonts) return Promise.resolve()
  return Promise.all([
    fonts.load('400 16px "DM Sans"'),
    fonts.load('700 16px "DM Sans"'),
    fonts.load('600 16px "Oswald"'),
    fonts.load('400 16px "DM Mono"'),
    fonts.load('500 16px "DM Mono"'),
  ]).then(() => fonts.ready).then(() => undefined)
}

function bootstrap() {
  // Start replaying queued offline changes before React mounts. On native this
  // runs after the Network plugin's first status so cache reads and sync use
  // real connectivity rather than a possibly stale WebView navigator.onLine.
  startOfflineSync(storedUser?.id ?? null)

  // Kick off the initial data requests in parallel with the first render; they
  // populate the hooks' module caches and de-duplicate with the hooks' own
  // requests. Wait only briefly for them (enough for a fast connection to fill
  // the caches before first paint) so slow networks still render immediately.
  const prefetch = storedUser ? prefetchInitialData() : Promise.resolve()
  // With the snapshot showing there is no blank screen to avoid, so wait longer
  // for the data: mounting early would swap the copy for a loading state.
  const timeout = new Promise<void>(resolve => { setTimeout(resolve, showingSnapshot ? SNAPSHOT_MOUNT_BUDGET_MS : 120) })
  void Promise.race([
    Promise.all([fontsReady().catch(() => undefined), prefetch]),
    timeout,
  ]).then(mount, mount)
}

if (isNativeApp()) {
  void nativeRuntime.ready.then(bootstrap, bootstrap)
} else {
  bootstrap()
}
