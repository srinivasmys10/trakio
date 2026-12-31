import { defineConfig, devices } from '@playwright/test'

const APP_URL = 'http://127.0.0.1:5174'

/**
 * Live-backend browser suite. Run via `npm run test:e2e:real`, which reads
 * local Supabase keys from `supabase status -o env` and starts Vite with those
 * values (never the hosted .env values). This suite is separate from the fast
 * mocked suite and is also executed in CI against a local Supabase stack.
 */
export default defineConfig({
  testDir: './e2e/real',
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
    { name: 'real-chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5174 --strictPort',
    url: APP_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      VITE_SUPABASE_URL: process.env.SUPABASE_TEST_URL ?? '',
      VITE_SUPABASE_ANON_KEY: process.env.SUPABASE_TEST_ANON_KEY ?? '',
    },
  },
})
