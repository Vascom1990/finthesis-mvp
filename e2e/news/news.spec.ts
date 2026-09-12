// spec: specs/core-flows.plan.md
// seed: e2e/news.spec.ts

import { expect, test, type Page } from '@playwright/test'
import { waitForPanelsLoaded } from '../helpers'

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
  const browse = newsPanel(page).getByRole('button', { name: 'Browse' })
  if ((await browse.getAttribute('aria-expanded')) !== 'true') await browse.click()
  await expect(newsPanel(page).getByLabel('Count')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await waitForPanelsLoaded(page)
})

test.describe('Company news', () => {
  test('Default news list paginates through available items', async ({ page }) => {
    // 1. Locate the News panel with default page size (10) selected
    await expect(headlines(page)).toHaveCount(10)
    await expect(pageStatus(page)).toHaveText(/^Page 1 of \d+$/)
    await expect(newsPanel(page).getByRole('button', { name: 'Previous' })).toBeDisabled()
    const firstHeadline = await headlines(page).first().textContent()

    // 2. Click "Next" in the News pagination controls
    await newsPanel(page).getByRole('button', { name: 'Next' }).click()
    await expect(pageStatus(page)).toHaveText(/^Page 2 of \d+$/)
    await expect(headlines(page).first()).not.toHaveText(firstHeadline ?? '')
    await expect(newsPanel(page).getByRole('button', { name: 'Previous' })).toBeEnabled()

    // 3. Click "Previous"
    await newsPanel(page).getByRole('button', { name: 'Previous' }).click()
    await expect(pageStatus(page)).toHaveText(/^Page 1 of \d+$/)
    await expect(headlines(page).first()).toHaveText(firstHeadline ?? '')

    // 4. Navigate to the last page by repeatedly clicking "Next"
    const totalPages = Number((await pageStatus(page).innerText()).match(/of (\d+)/)?.[1])
    const next = newsPanel(page).getByRole('button', { name: 'Next' })
    for (let i = 1; i < totalPages; i++) {
      await next.click()
    }
    await expect(next).toBeDisabled()
    await expect(pageStatus(page)).toHaveText(new RegExp(`^Page ${totalPages} of ${totalPages}$`))
  })

  test('Changing items-per-page updates the news list size and resets pagination', async ({
    page,
  }) => {
    // 1. In the News panel's "Items per page" group, click "5"
    const itemsPerPage = newsPanel(page).getByRole('group', { name: 'Items per page' })
    const totalAtTen = Number((await pageStatus(page).innerText()).match(/of (\d+)/)?.[1])

    await itemsPerPage.getByRole('button', { name: '5', exact: true }).click()
    await expect(itemsPerPage.getByRole('button', { name: '5', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(headlines(page)).toHaveCount(5)
    const totalAtFive = Number((await pageStatus(page).innerText()).match(/of (\d+)/)?.[1])
    expect(totalAtFive).toBeGreaterThan(totalAtTen)

    // 2. Click "20" in the "Items per page" group
    await itemsPerPage.getByRole('button', { name: '20', exact: true }).click()
    await expect(itemsPerPage.getByRole('button', { name: '20', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(itemsPerPage.getByRole('button', { name: '5', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(await headlines(page).count()).toBeLessThanOrEqual(20)
    const totalAtTwenty = Number((await pageStatus(page).innerText()).match(/of (\d+)/)?.[1])
    expect(totalAtTwenty).toBeLessThan(totalAtFive)
    await expect(pageStatus(page)).toHaveText(/^Page 1 of /)
  })

  test('Browse panel: applying a date range filters the news list', async ({ page }) => {
    // 1. Click the "Browse" toggle button in the News panel header
    await openBrowse(page)
    await expect(newsPanel(page).getByRole('button', { name: /date range/i })).toContainText(
      'Any date',
    )
    await expect(newsPanel(page).getByLabel('Count')).toBeVisible()
    await expect(newsPanel(page).getByRole('button', { name: 'Apply' })).toBeVisible()
    await expect(newsPanel(page).getByRole('button', { name: 'Reset' })).toBeVisible()
    await expect(page.getByText(/fetched live/i)).toBeVisible()

    const originalCount = await headlines(page).count()

    // 2. Open the "Date range" control and select a bounded range
    await newsPanel(page)
      .getByRole('button', { name: /date range/i })
      .click()
    const grid = page.getByRole('grid')
    await expect(grid).toBeVisible()
    const today = await grid.locator('button[data-selected-single]').count()
    // The visible month can include disabled days (future dates, per the `after: today`
    // constraint), so pick two *enabled* day buttons rather than assuming positions near
    // the end of the grid are selectable.
    const enabledDayButtons = grid.getByRole('gridcell').getByRole('button', { disabled: false })
    const count = await enabledDayButtons.count()
    await enabledDayButtons.nth(Math.max(0, count - 10)).click()
    await enabledDayButtons.nth(count - 1).click()
    await page.keyboard.press('Escape')
    await expect(newsPanel(page).getByRole('button', { name: /date range/i })).not.toContainText(
      'Any date',
    )
    void today

    // 3. Click "Apply"
    await newsPanel(page).getByRole('button', { name: 'Apply' }).click()
    await waitForPanelsLoaded(page)
    expect(await headlines(page).count()).toBeLessThanOrEqual(originalCount)

    // 4. Click "Reset"
    await newsPanel(page).getByRole('button', { name: 'Reset' }).click()
    await waitForPanelsLoaded(page)
    await expect(newsPanel(page).getByRole('button', { name: /date range/i })).toContainText(
      'Any date',
    )
    await expect(headlines(page)).toHaveCount(10)
  })

  test('Browse panel: setting a custom count limits the number of fetched items', async ({
    page,
  }) => {
    // 1. Click "Browse" to expand the panel, and type a small number into the "Count" textbox
    await openBrowse(page)
    await newsPanel(page).getByLabel('Count').fill('3')
    await expect(newsPanel(page).getByLabel('Count')).toHaveValue('3')

    // 2. Click "Apply"
    await newsPanel(page).getByRole('button', { name: 'Apply' }).click()
    await waitForPanelsLoaded(page)
    await expect(headlines(page)).toHaveCount(3)
    await expect(newsPanel(page).getByRole('button', { name: 'Next' })).toHaveCount(0)

    // 3. Enter a value exceeding the stated limit and click "Apply"
    await newsPanel(page).getByLabel('Count').fill('500')
    await newsPanel(page).getByRole('button', { name: 'Apply' }).click()
    await waitForPanelsLoaded(page)
    await expect(page.getByRole('alert')).toHaveCount(0)

    // 4. Enter a non-numeric value into the Count textbox and click "Apply"
    await newsPanel(page).getByLabel('Count').fill('abc')
    const applyButton = newsPanel(page).getByRole('button', { name: 'Apply' })
    // Either disabled or a no-op — either way, no crash / malformed request.
    const isDisabled = await applyButton.isDisabled()
    if (!isDisabled) await applyButton.click()
    await expect(page.getByRole('alert')).toHaveCount(0)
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

    // Counting disabled cells is flaky: a month that happens to start on Sunday and end on
    // Saturday (or where "today" is the month's last day) can render with zero disabled
    // cells even though nothing is wrong. Assert on the specific boundary dates instead —
    // deterministic regardless of which weekday the visible month starts or ends on.
    //
    // Compute the boundary dates in-browser (same engine/locale that renders `data-day`,
    // set by CalendarDayButton via `date.toLocaleDateString()`) so the lookup below never
    // depends on guessing the rendered aria-label text or timezone quirks.
    const HISTORY_DAYS = 365 // mirrors NewsFilters.tsx / AD-008: [today - 1yr, today]
    const dates = await page.evaluate((historyDays) => {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
      const earliest = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() - historyDays,
      )
      const dayBeforeEarliest = new Date(
        earliest.getFullYear(),
        earliest.getMonth(),
        earliest.getDate() - 1,
      )
      const monthsBack =
        (today.getFullYear() - earliest.getFullYear()) * 12 +
        (today.getMonth() - earliest.getMonth())

      return {
        sameMonthAsTomorrow:
          tomorrow.getMonth() === today.getMonth() &&
          tomorrow.getFullYear() === today.getFullYear(),
        today: today.toLocaleDateString(),
        tomorrow: tomorrow.toLocaleDateString(),
        earliest: earliest.toLocaleDateString(),
        dayBeforeEarliest: dayBeforeEarliest.toLocaleDateString(),
        monthsBack,
      }
    }, HISTORY_DAYS)

    // Today is always selectable; tomorrow — when it falls in the same, already-visible
    // month — never is. (The calendar is capped at `endMonth={today}`, so a future month
    // is never navigable to check this any other way.)
    await expect(grid.locator(`[data-day="${dates.today}"]`)).toBeEnabled()
    if (dates.sameMonthAsTomorrow) {
      await expect(grid.locator(`[data-day="${dates.tomorrow}"]`)).toBeDisabled()
    }

    // Walk back to the month containing the 1-year cutoff and check the other edge: the
    // cutoff day itself is selectable, the day right before it is not. `Previous` no-ops
    // once the calendar's `startMonth` is reached, so an exact click count is safe.
    const previous = page.getByRole('button', { name: /go to the previous month/i })
    for (let i = 0; i < dates.monthsBack; i++) {
      await previous.click()
    }

    await expect(grid.locator(`[data-day="${dates.earliest}"]`)).toBeEnabled()
    const beforeEarliest = grid.locator(`[data-day="${dates.dayBeforeEarliest}"]`)
    if (await beforeEarliest.count()) {
      await expect(beforeEarliest).toBeDisabled()
    }
  })

  test('returns to the default feed on reset after a custom count', async ({ page }) => {
    await openBrowse(page)
    await newsPanel(page).getByLabel('Count').fill('3')
    await newsPanel(page).getByRole('button', { name: 'Apply' }).click()
    await waitForPanelsLoaded(page)
    await expect(headlines(page)).toHaveCount(3)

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
})
