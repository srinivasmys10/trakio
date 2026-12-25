import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.trakio.app',
  appName: 'Trakio',
  webDir: 'dist',
  server: {
    // Match the browser's secure-context origin as closely as possible in the
    // Android WebView; iOS uses Capacitor's own app-bound scheme.
    androidScheme: 'https',
  },
  plugins: {
    App: {
      // Edge gestures are enabled at runtime only after the JS listener is
      // attached, so early Android back presses still use Capacitor's default
      // handler instead of being dropped during startup.
      enableEdgeGestureHandler: false,
    },
    SystemBars: {
      // The web app already opts into viewport-fit=cover and uses CSS
      // env(safe-area-inset-*), so let the WebView own the inset values.
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
    },
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      launchFadeOutDuration: 150,
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    Keyboard: {
      resize: 'body',
      autoBackdropColor: 'auto',
    },
  },
}

export default config
