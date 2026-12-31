import { test, expect } from '@playwright/test'

test('production build precaches the app shell and launches offline', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  await expect(page.getByRole('button', { name: /Sign in/i }).first()).toBeVisible()

  const ready = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    return Boolean(registration.active)
  })
  expect(ready).toBe(true)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)

  const cached = await page.evaluate(async () => {
    const names = await caches.keys()
    const shell = names.find(name => name.startsWith('trakio-shell-'))
    if (!shell) return { shell: false, urls: [] as string[] }
    const cache = await caches.open(shell)
    const requests = await cache.keys()
    return { shell: true, urls: requests.map(request => new URL(request.url).pathname) }
  })
  expect(cached.shell).toBe(true)
  expect(cached.urls).toContain('/index.html')
  expect(cached.urls).toContain('/manifest.webmanifest')
  expect(cached.urls).toContain('/icon-192.png')
  expect(cached.urls).toContain('/icon-512.png')

  await context.setOffline(true)
  await page.goto('/workout')
  await expect(page.getByRole('button', { name: /Sign in/i }).first()).toBeVisible()
  await expect(page.getByText('Continue with Google')).toBeVisible()
})
