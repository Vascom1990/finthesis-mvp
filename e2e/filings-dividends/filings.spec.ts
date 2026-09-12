// spec: specs/core-flows.plan.md
// seed: e2e/filings-dividends.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { waitForPanelsLoaded } from '../helpers'

const filingsTable = (page: Page) => page.getByRole('table', { name: 'Recent SEC filings' })
const formFilter = (page: Page) => page.getByRole('combobox', { name: 'Filter by form type' })
const waitForFreshFilings = (page: Page) =>
  expect(page.locator('[aria-busy="true"]')).toHaveCount(0)

/**
 * The first-column form values of the filings table, waited on with retry.
 *
 * `allInnerTexts()` snapshots the DOM once with no retry, so reading it right after a
 * form-filter refetch is a race: `waitForFreshFilings` clears as soon as the *previous*
 * filter's aria-busy toggles off, which can be a render tick before the new rows commit.
 * `expect.poll` keeps re-reading until it stops throwing, absorbing that gap.
 */
const filingForms = (page: Page) =>
  expect.poll(() => filingsTable(page).getByRole('row').locator('td:first-child').allInnerTexts())

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await waitForPanelsLoaded(page)
})

test.describe('Filings and dividends', () => {
  test('SEC filings panel renders and supports form-type filtering', async ({ page }) => {
    // 1. Locate the SEC filings panel with "All filings" selected by default
    await expect(formFilter(page)).toHaveValue('')
    await filingForms(page).toContain('10-K')
    await filingForms(page).toContain('10-Q')

    const firstRow = filingsTable(page).getByRole('row').nth(1)
    await expect(firstRow.getByRole('cell').nth(0)).toBeVisible()
    await expect(firstRow.getByRole('cell').nth(1)).toBeVisible()
    await expect(firstRow.getByRole('cell').nth(2)).toBeVisible()
    const docLink = firstRow.getByRole('link', { name: /opens in a new tab/ })
    await expect(docLink).toHaveAttribute('target', '_blank')
    await expect(docLink).toHaveAttribute('href', /sec\.gov/)

    // 2. Select "10-K (annual)" from the "Filter by form type" select
    await formFilter(page).selectOption('10-K')
    await waitForFreshFilings(page)
    await expect(formFilter(page)).toHaveValue('10-K')
    await filingForms(page).not.toHaveLength(0)
    for (const form of await filingsTable(page)
      .getByRole('row')
      .locator('td:first-child')
      .allInnerTexts())
      expect(form).toBe('10-K')

    // 3. Select "10-Q (quarterly)"
    await formFilter(page).selectOption('10-Q')
    await waitForFreshFilings(page)
    await expect(formFilter(page)).toHaveValue('10-Q')
    await filingForms(page).not.toHaveLength(0)
    for (const form of await filingsTable(page)
      .getByRole('row')
      .locator('td:first-child')
      .allInnerTexts())
      expect(form).toBe('10-Q')

    // 4. Select "8-K (events)"
    await formFilter(page).selectOption('8-K')
    await waitForFreshFilings(page)
    await expect(formFilter(page)).toHaveValue('8-K')
    const rows8K = await filingsTable(page).getByRole('row').all()
    if (rows8K.length > 1) {
      for (const form of await filingsTable(page)
        .getByRole('row')
        .locator('td:first-child')
        .allInnerTexts())
        expect(form).toBe('8-K')
    } else {
      await expect(page.getByText('No filings of this type in the recent window.')).toBeVisible()
    }

    // 5. Select "Key reports"
    await formFilter(page).selectOption({ label: 'Key reports' })
    await waitForFreshFilings(page)
    await filingForms(page).not.toHaveLength(0)
    for (const form of await filingsTable(page)
      .getByRole('row')
      .locator('td:first-child')
      .allInnerTexts())
      expect(['10-K', '10-Q']).toContain(form)

    // 6. Re-select "All filings"
    await formFilter(page).selectOption('')
    await waitForFreshFilings(page)
    await expect(formFilter(page)).toHaveValue('')
    await filingForms(page).toContain('10-K')
    await filingForms(page).toContain('10-Q')
  })

  test('SEC filings sentiment tooltip and status indicator behave correctly', async ({ page }) => {
    // 1. Locate the SEC filings panel's live status indicator next to the form-type filter
    await expect(page.getByRole('alert')).toHaveCount(0)

    // 2. Hover over a Sentiment badge in a filings table row
    const cell = filingsTable(page).getByRole('row').nth(1).getByRole('cell').nth(2)
    await expect(cell).not.toHaveText('…', { timeout: 30_000 })
    const badgeTitle = await cell.locator('[title]').first().getAttribute('title')
    expect(badgeTitle).toMatch(/positive|negative|uncertainty/i)

    // 3. Click a "View ↗" document link
    const docLink = filingsTable(page)
      .getByRole('link', { name: /opens in a new tab/ })
      .first()
    await expect(docLink).toHaveAttribute('target', '_blank')
    const rel = await docLink.getAttribute('rel')
    expect(rel ?? '').toMatch(/noopener|noreferrer/)
  })

  test('the table carries a sentiment column and explains the score', async ({ page }) => {
    await expect(filingsTable(page).getByRole('columnheader', { name: 'Sentiment' })).toBeVisible()
    await expect(page.getByText(/Loughran–McDonald score from −1/)).toBeVisible()
  })

  test('a filing settles out of its loading state without falling into an error state', async ({
    page,
  }) => {
    // The first row's sentiment cell. Its final value depends on the filing's text, so
    // assert that scoring *resolves* — to a badge, n/a, or — never on a particular score.
    const cell = filingsTable(page).getByRole('row').nth(1).getByRole('cell').nth(2)

    await expect(cell).not.toHaveText('…', { timeout: 30_000 })
    await expect(cell).toHaveText(/^(Positive|Negative|Neutral) -?\d+\.\d{2}$|^n\/a$|^—$/)

    // A failed sentiment request must degrade a single cell, not the whole panel.
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'SEC filings' })).toBeVisible()
  })
})
