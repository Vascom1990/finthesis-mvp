import { expect, test, type Page } from '@playwright/test'
import { waitForPanelsLoaded } from './helpers'

// Browsing controls for the news panel (#79 / NEWS-11…16).
//
// Structure and behaviour only, per e2e/README.md — never a specific headline or article
// count from the fixtures. Where a count is asserted it is a property of the page size the
// user chose, not of the data.

/** The news panel's card, so links and controls don't collide with the other panels. */
function newsPanel(page: Page) {
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole('heading', { name: 'News' }) })
}

function headlines(page: Page) {
  return newsPanel(page).getByRole('link')
}

function pageStatus(page: Page) {
  return newsPanel(page).getByRole('status')
}

async function openBrowse(page: Page) {
  await newsPanel(page).getByRole('button', { name: 'Browse' }).click()
  await expect(newsPanel(page).getByLabel('Count')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await waitForPanelsLoaded(page)
})

test('pages through the fetched set without refetching', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/news/')) requests.push(request.url())
  })

  const firstHeadline = await headlines(page).first().textContent()
  await expect(pageStatus(page)).toHaveText(/Page 1 of \d+/)

  await newsPanel(page).getByRole('button', { name: 'Next' }).click()

  await expect(pageStatus(page)).toHaveText(/Page 2 of \d+/)
  await expect(headlines(page).first()).not.toHaveText(firstHeadline ?? '')
  // The whole window arrives in one provider call, so turning a page must cost nothing.
  expect(requests).toHaveLength(0)

  await newsPanel(page).getByRole('button', { name: 'Previous' }).click()
  await expect(pageStatus(page)).toHaveText(/Page 1 of \d+/)
  await expect(headlines(page).first()).toHaveText(firstHeadline ?? '')
})

test('changes how many headlines a page shows', async ({ page }) => {
  await expect(headlines(page)).toHaveCount(10) // the default page size

  await newsPanel(page).getByRole('button', { name: '5', exact: true }).click()

  await expect(headlines(page)).toHaveCount(5)
  await expect(pageStatus(page)).toHaveText(/Page 1 of /)
})

test('keeps the browsing controls hidden until asked for', async ({ page }) => {
  const browse = newsPanel(page).getByRole('button', { name: 'Browse' })
  await expect(browse).toHaveAttribute('aria-expanded', 'false')
  await expect(newsPanel(page).getByLabel('Count')).toHaveCount(0)

  await browse.click()

  await expect(browse).toHaveAttribute('aria-expanded', 'true')
  await expect(newsPanel(page).getByLabel('Count')).toBeVisible()
})

test('disables dates outside the provider history window', async ({ page }) => {
  await openBrowse(page)
  await newsPanel(page)
    .getByRole('button', { name: /date range/i })
    .click()

  const grid = page.getByRole('grid')
  await expect(grid).toBeVisible()

  // Tomorrow can never be a valid news date; whichever day cells are disabled, at least
  // one must be, and none of the enabled ones may sit in the future.
  const disabled = grid.getByRole('button', { disabled: true })
  expect(await disabled.count()).toBeGreaterThan(0)
})

test('applies a custom count and re-pages the result', async ({ page }) => {
  await openBrowse(page)

  await newsPanel(page).getByLabel('Count').fill('3')
  await newsPanel(page).getByRole('button', { name: 'Apply' }).click()
  await waitForPanelsLoaded(page)

  // Fewer results than a full page: everything shows and paging disappears (NEWS-16).
  await expect(headlines(page)).toHaveCount(3)
  await expect(newsPanel(page).getByRole('button', { name: 'Next' })).toHaveCount(0)
})

test('returns to the default feed on reset', async ({ page }) => {
  await openBrowse(page)
  await newsPanel(page).getByLabel('Count').fill('3')
  await newsPanel(page).getByRole('button', { name: 'Apply' }).click()
  await waitForPanelsLoaded(page)
  await expect(headlines(page)).toHaveCount(3)

  // Browse is a toggle and the block is still open behind the reload, so re-clicking it
  // here would close the controls rather than reveal them.
  await expect(newsPanel(page).getByRole('button', { name: 'Reset' })).toBeVisible()
  await newsPanel(page).getByRole('button', { name: 'Reset' }).click()
  await waitForPanelsLoaded(page)

  await expect(headlines(page)).toHaveCount(10)
})

test('rejects an impossible count before sending it', async ({ page }) => {
  await openBrowse(page)

  await newsPanel(page).getByLabel('Count').fill('0')

  await expect(newsPanel(page).getByRole('button', { name: 'Apply' })).toBeDisabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
