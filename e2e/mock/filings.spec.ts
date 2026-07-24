import { test, expect, type Page } from '@playwright/test';
import { waitForPanelsLoaded } from '../helpers';

// Runs against E2E_MOCK_DATA=true. mock-data/secEdgar.ts's MOCK_FILING_HTML is a fixed
// document scored by the real Loughran-McDonald algorithm (src/server/sentiment.ts) — its
// score is deterministic (positive: 5, negative: 2, uncertainty: 2, totalWords: 44 ->
// 0.43), so unlike e2e/live/filings.spec.ts (which can only assert scoring *resolves*),
// this suite pins the exact badge.

const filingsTable = (page: Page) => page.getByRole('table', { name: 'Recent SEC filings' });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await waitForPanelsLoaded(page);
});

test('both mock filings (10-K and 10-Q) score to the fixed Positive 0.43 badge', async ({ page }) => {
  const rows = filingsTable(page).getByRole('row');
  await expect(rows).toHaveCount(3); // header + 10-K + 10-Q

  const firstSentiment = rows.nth(1).getByRole('cell').nth(2);
  const secondSentiment = rows.nth(2).getByRole('cell').nth(2);

  await expect(firstSentiment).toHaveText('Positive 0.43', { timeout: 15_000 });
  await expect(secondSentiment).toHaveText('Positive 0.43');

  // The `title` lives on Filings.tsx's inner <span> (SentimentCell), not the <td> itself.
  await expect(firstSentiment.locator('span')).toHaveAttribute(
    'title',
    /positive: 5, negative: 2, uncertainty: 2/,
  );
});

test('the form filter narrows to the fixed 10-Q filing and back', async ({ page }) => {
  const formFilter = page.getByRole('combobox', { name: 'Filter by form type' });
  await expect(formFilter).toHaveValue('');
  await expect(filingsTable(page).getByRole('row')).toHaveCount(3);

  await formFilter.selectOption('10-Q');
  await waitForPanelsLoaded(page);
  await expect(filingsTable(page).getByRole('row')).toHaveCount(2); // header + 10-Q
  const forms = await filingsTable(page).getByRole('row').locator('td:first-child').allInnerTexts();
  expect(forms).toEqual(['10-Q']);

  await formFilter.selectOption('8-K');
  await waitForPanelsLoaded(page);
  await expect(page.getByText('No filings of this type in the recent window.')).toBeVisible();

  await formFilter.selectOption('');
  await waitForPanelsLoaded(page);
  await expect(filingsTable(page).getByRole('row')).toHaveCount(3);
});

test('the panel never falls into an error state for the mock symbol', async ({ page }) => {
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'SEC filings' })).toBeVisible();
});

test('the table carries a sentiment column and explains the score', async ({ page }) => {
  await expect(
    filingsTable(page).getByRole('columnheader', { name: 'Sentiment' }),
  ).toBeVisible();
  await expect(page.getByText(/Loughran–McDonald score from −1/)).toBeVisible();
});

// Not portable from e2e/live/filings.spec.ts: "Score all offers the filings that are
// still unscored" needs more unscored filings than useFilingSentiments.ts's AUTO_COUNT
// (5) auto-scores — the mock fixture only has 2 filings (both auto-scored), by design,
// to keep the other tests in this file able to pin an exact row count/badge.
