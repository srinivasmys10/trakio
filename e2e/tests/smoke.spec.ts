import { test, expect, type Page } from '@playwright/test'
import { benchSession } from '../../scripts/bench/fixtures.mjs'

const MOCK_URL = 'http://127.0.0.1:54399'

async function signIn(page: Page): Promise<void> {
  const { storageKey, session } = benchSession(MOCK_URL)
  await page.addInitScript(({ key, value }) => {
    window.localStorage.setItem(key, JSON.stringify(value))
  }, { key: storageKey, value: session })
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('signed-in shell loads the workout planner and settings dialog', async ({ page }) => {
  await page.goto('/workout')
  await expect(page.getByRole('link', { name: /Trakio home/i })).toBeVisible()
  await expect(page.getByRole('banner')).toContainText('Workout')

  await page.getByRole('button', { name: /Settings/i }).click()
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeVisible()
  await page.getByRole('button', { name: 'Delete account' }).click()

  const dialog = page.getByRole('alertdialog', { name: 'Delete account?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Delete account permanently' })).toBeDisabled()
  await dialog.getByLabel(/Type DELETE to confirm/i).fill('DELETE')
  await expect(dialog.getByRole('button', { name: 'Delete account permanently' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
})

test('feature requests page paginates older requests', async ({ page }) => {
  await page.goto('/features')
  await expect(page.getByRole('heading', { name: 'Feature requests', exact: true })).toBeVisible()
  await expect(page.locator('.ft-request')).toHaveCount(20)
  await expect(page.locator('.ft-request').first()).toContainText('Feature request 1')

  await page.getByRole('button', { name: 'Load older requests' }).click()
  await expect(page.locator('.ft-request')).toHaveCount(25)
  await expect(page.getByRole('button', { name: 'Load older requests' })).toHaveCount(0)
})

test('signed-out visitors see the auth gate', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/workout')
  await expect(page.getByRole('button', { name: /Sign in/i })).toBeVisible()
  await expect(page.getByText('Continue with Google')).toBeVisible()
  await context.close()
})
