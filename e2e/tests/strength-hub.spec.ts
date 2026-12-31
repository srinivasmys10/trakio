import { test, expect, type Page } from '@playwright/test'
import { BENCH_USER_ID, benchSession } from '../../scripts/bench/fixtures.mjs'

const MOCK_URL = 'http://127.0.0.1:54399'

async function signIn(page: Page): Promise<void> {
  const { storageKey, session } = benchSession(MOCK_URL)
  await page.addInitScript(({ key, value }) => {
    window.localStorage.setItem(key, JSON.stringify(value))
  }, { key: storageKey, value: session })
}

async function waitForDraft(page: Page): Promise<void> {
  await expect.poll(async () => page.evaluate((userId) => new Promise<boolean>((resolve) => {
    const request = indexedDB.open('trakio-offline', 1)
    request.onerror = () => resolve(false)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('records', 'readonly')
      const get = tx.objectStore('records').get(`strengthDrafts:${userId}::active`)
      get.onsuccess = () => resolve(Boolean(get.result))
      get.onerror = () => resolve(false)
    }
  }), BENCH_USER_ID)).toBe(true)
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d + days)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('strength workout starts from a planner day, lands on that day, and fills the heatmap', async ({ page }) => {
  await page.goto('/strength')
  await expect(page).toHaveURL(/\/workout\?tab=strength$/)
  await expect(page.getByRole('tab', { name: /Strength/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Strength actions')).toBeVisible()

  await page.getByRole('tab', { name: /Week plan/ }).click()
  await expect(page).toHaveURL(/tab=plan/)

  await page.getByRole('tab', { name: /^Tuesday/ }).click()
  await expect(page).toHaveURL(/day=Tuesday/)
  await page.locator('.day-toolbar').getByRole('link', { name: /Start workout/ }).click()
  await expect(page).toHaveURL(/\/strength\/start\?day=/)
  await expect(page.getByLabel('Workout name')).toBeVisible()

  const weekStart = new URL(page.url()).searchParams.get('day')
  expect(weekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  const targetDate = addDays(weekStart!, 1)
  const planUrl = `/workout?tab=plan&week=${weekStart}&day=Tuesday`

  await waitForDraft(page)
  await page.goto(planUrl)
  const draftCard = page.locator('.day-strength-item--draft')
  await expect(draftCard).toHaveCount(1)
  await expect(draftCard).toContainText('Workout in progress')
  await expect(draftCard.getByRole('link', { name: /Resume/ })).toBeVisible()
  await expect(draftCard.getByRole('button', { name: 'Discard' })).toBeVisible()
  await expect(page.locator('.day-rest')).toHaveCount(0)

  await draftCard.getByRole('link', { name: /Resume/ }).click()
  await expect(page).toHaveURL(/\/strength\/start\?resume=1/)
  const sessionName = `E2E Strength ${Date.now()}`
  await page.getByLabel('Workout name').fill(sessionName)
  await page.getByRole('button', { name: /Finish workout/ }).click()
  await expect(page.getByRole('heading', { name: 'Workout saved' })).toBeVisible()

  await page.getByRole('link', { name: 'Open in week plan' }).click()
  await expect(page).toHaveURL(/tab=plan/)
  await expect(page).toHaveURL(/day=Tuesday/)
  const savedCard = page.locator('.day-strength-item--done').filter({ hasText: sessionName })
  await expect(savedCard).toHaveCount(1)
  await expect(savedCard).toContainText(/4 exercises/)
  await expect(savedCard.getByRole('link', { name: sessionName, exact: true })).toHaveAttribute('href', /\/strength\/session\//)
  await expect(page.getByText('Strength done', { exact: true })).toBeVisible()
  await expect(page.locator('.day-rest')).toHaveCount(0)
  await expect(page.getByRole('tab', { name: /^Tuesday/ })).toHaveAttribute('aria-label', /strength workout logged/)

  await page.getByRole('tab', { name: /Overview/ }).click()
  const cell = page.locator(`.heat-cell[data-heat-date="${targetDate}"]`)
  await expect(cell).toHaveClass(/heat-done/)
  await expect(cell).toHaveAttribute('aria-label', /strength workout/)
  await expect(page.locator('.ov-recent-row').filter({ hasText: new RegExp(String(Number(targetDate.slice(8)))) }).first()).toContainText(/strength/)

  await page.getByRole('tab', { name: /Week plan/ }).click()
  await page.locator('.day-add-actions').getByRole('link', { name: /Start another workout/ }).click()
  await expect(page.getByLabel('Workout name')).toBeVisible()
  await waitForDraft(page)
  await page.goto(planUrl)
  const nextDraft = page.locator('.day-strength-item--draft')
  await expect(nextDraft).toHaveCount(1)
  page.once('dialog', dialog => dialog.accept())
  await nextDraft.getByRole('button', { name: 'Discard' }).click()
  await expect(page.locator('.day-strength-item--draft')).toHaveCount(0)
  await expect(page.locator('.day-strength-item--done').filter({ hasText: sessionName })).toHaveCount(1)
})
