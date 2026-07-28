import { test, expect, type Page } from '@playwright/test'
import { waitForPanelsLoaded } from './helpers'

// Runs against MOCK_PROVIDERS=true (see e2e/README.md). Sentiment scoring is the one panel
// feature that keeps fetching *after* the page has settled: the filings arrive first, then
// each narrative filing is scored in its own request. jsdom can prove the reducer's states;
// only a browser proves the badges actually land in the table without the panel collapsing
// or erroring. Exact-value coverage (a specific score/badge) lives in
// src/features/filings/Filings.test.tsx instead — see e2e/README.md.

const filingsTable = (page: Page) => page.getByRole('table', { name: 'Recent SEC filings' })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await waitForPanelsLoaded(page)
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

test('the form filter narrows to fewer rows and back', async ({ page }) => {
  // Filings.tsx's `forms` filter is server-side (a refetch, not a client-side slice), so
  // it's the one control on this panel that a component test genuinely cannot prove.
  //
  // waitForPanelsLoaded() waits for "Loading …" text to disappear, but Filings.tsx keeps
  // showing the previous (stale, dimmed) table during a same-symbol filter refetch rather
  // than collapsing to that loading text — so that text never appears here at all. Wait
  // on the table's own aria-busy instead, which *does* track the in-flight refetch.
  const formFilter = page.getByRole('combobox', { name: 'Filter by form type' })
  const waitForFreshFilings = () => expect(page.locator('[aria-busy="true"]')).toHaveCount(0)

  await expect(formFilter).toHaveValue('')
  const originalRowCount = await filingsTable(page).getByRole('row').count()

  await formFilter.selectOption('10-K')
  await waitForFreshFilings()
  await expect(formFilter).toHaveValue('10-K')

  const rows = await filingsTable(page).getByRole('row').all()
  if (rows.length > 1) {
    const forms = await filingsTable(page)
      .getByRole('row')
      .locator('td:first-child')
      .allInnerTexts()
    for (const form of forms) expect(form).toBe('10-K')
  } else {
    // The mock fixture always has 10-Ks in its recent window, but guard the alternative
    // rather than asserting blind: an empty result must say so.
    await expect(page.getByText('No filings of this type in the recent window.')).toBeVisible()
  }

  await formFilter.selectOption('8-K')
  await waitForFreshFilings()
  await expect(formFilter).toHaveValue('8-K')

  await formFilter.selectOption('')
  await waitForFreshFilings()
  await expect(formFilter).toHaveValue('')
  expect(await filingsTable(page).getByRole('row').count()).toBe(originalRowCount)
})
