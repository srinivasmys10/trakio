import { test, expect, type Page } from '@playwright/test'
import { benchSession } from '../../scripts/bench/fixtures.mjs'

const MOCK_URL = 'http://127.0.0.1:54399'

async function signIn(page: Page): Promise<void> {
  const { storageKey, session } = benchSession(MOCK_URL)
  await page.addInitScript(({ key, value }) => {
    window.localStorage.setItem(key, JSON.stringify(value))
  }, { key: storageKey, value: session })
}

test('auth gate fits a small viewport and stays usable', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /Sign in/i }).first()).toBeVisible()
  await expect(page.getByText('Continue with Google')).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await page.getByRole('tab', { name: 'Create Account' }).click()
  await expect(page.getByLabel('Username (optional)')).toBeVisible()
})

test('signed-in shell is navigable on a mobile viewport', async ({ page }) => {
  await signIn(page)
  await page.goto('/workout')
  await expect(page.getByRole('link', { name: /Trakio home/i })).toBeVisible()
  await expect(page.getByRole('button', { name: 'User menu' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'User menu' })).toBeInViewport()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)

  await page.getByRole('button', { name: 'User menu' }).click()
  await expect(page.getByRole('menuitem', { name: /Sign out/i })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Sign out/i })).toBeInViewport()
})
