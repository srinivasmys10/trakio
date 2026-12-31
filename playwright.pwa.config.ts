import { defineConfig, devices } from '@playwright/test'

const APP_URL = 'http://127.0.0.1:4173'

/**
 * Production-build PWA/service-worker suite. `npm run test:e2e:pwa` builds with
 * a local fake Supabase target and serves `dist/` through `vite preview`, so the
 * generated /sw.js and manifest are exercised exactly as deployed.
 */
export default defineConfig({
  testDir: './e2e/pwa',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: APP_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'pwa-chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: APP_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
