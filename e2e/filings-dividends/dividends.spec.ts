// spec: specs/core-flows.plan.md
// seed: e2e/filings-dividends.spec.ts

import { test, expect, type Page } from '@playwright/test'
import { MOCK_NOT_FOUND_SYMBOL, MOCK_SEARCH_TARGET } from '../../src/server/mock-data/constants'
import { loadTicker, waitForPanelsLoaded } from '../helpers'

const dividendsTable = (page: Page) => page.getByRole('table', { name: 'Dividend history' })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await waitForPanelsLoaded(page)
})

test.describe('Filings and dividends', () => {
  test('Dividends panel renders trailing total, latest dividend, and full history', async ({
    page,
  }) => {
    // 1. Locate the Dividends panel for the default symbol
    const trailing = page.getByText(/^Trailing 12mo total: .* USD$/)
    const latest = page.getByText(/^Latest: .* USD \(.*\)$/)
    await expect(trailing).toBeVisible()
    await expect(latest).toBeVisible()

    const latestText = await latest.innerText()
    const latestDate = latestText.match(/\((.*)\)/)?.[1]

    // 2. Inspect the "Dividend history" table
    await expect(dividendsTable(page).getByRole('columnheader', { name: 'Ex-date' })).toBeVisible()
    await expect(
      dividendsTable(page).getByRole('columnheader', { name: 'Amount (USD)' }),
    ).toBeVisible()

    const rows = dividendsTable(page).getByRole('row')
    const rowCount = await rows.count()
    expect(rowCount).toBeGreaterThan(1) // header + at least one data row

    const dates = await dividendsTable(page)
      .getByRole('row')
      .locator('td:first-child')
      .allInnerTexts()
    expect(dates[0]).toBe(latestDate)
    // Ordered from most recent to oldest.
    const sorted = [...dates].sort((a, b) => (a < b ? 1 : -1))
    expect(dates).toEqual(sorted)

    const amounts = await dividendsTable(page)
      .getByRole('row')
      .locator('td:nth-child(2)')
      .allInnerTexts()
    for (const amount of amounts) {
      expect(Number(amount)).not.toBeNaN()
    }
    for (const date of dates) {
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }

    // 3. Switch to a different mock symbol with different dividend data (MSFT — the other
    // company defined in the mock fixtures; an unrecognized symbol like GOOG would 404).
    await loadTicker(page, MOCK_SEARCH_TARGET.symbol)
    await expect(page.getByRole('alert')).toHaveCount(0)
    // Either updated summary lines or an appropriate empty/no-dividends state.
    const hasTrailing = await page.getByText(/^Trailing 12mo total: /).count()
    const hasEmptyState = await page.getByText(/no dividend/i).count()
    expect(hasTrailing + hasEmptyState).toBeGreaterThan(0)
  })

  test('Filings and dividends panels show reasonable empty/error states for a symbol without data', async ({
    page,
  }) => {
    // 1. Load a symbol in the mock fixtures known to have no SEC filings or no dividend history
    await loadTicker(page, MOCK_NOT_FOUND_SYMBOL)

    // The SEC filings table shows an empty-state message rather than a broken/undefined row.
    await expect(page.getByText(/was not found in SEC EDGAR/).first()).toBeVisible()

    // The Dividends panel shows an empty-state message rather than crashing or showing
    // NaN/undefined values.
    await expect(page.getByText(/NaN/)).toHaveCount(0)
    await expect(page.getByText(/undefined/)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Dividends' })).toBeVisible()
  })
})
