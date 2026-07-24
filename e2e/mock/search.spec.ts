import { test, expect } from '@playwright/test';
import { loadTicker, tickerInput, waitForPanelsLoaded } from '../helpers';

// Runs against E2E_MOCK_DATA=true. Unlike e2e/live/search.spec.ts (which can only assert
// "a suggestion appears" because Yahoo's live ranking shifts), the mock fixture has
// exactly two companies — AAPL and MSFT — so suggestion content is fully deterministic.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await waitForPanelsLoaded(page);
});

test('typing a mocked company name opens a suggestion list with the exact match', async ({ page }) => {
  await tickerInput(page).fill('micro');

  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible();
  await expect(listbox.getByRole('option')).toHaveCount(1);
  await expect(listbox.getByText('MSFT')).toBeVisible();
  await expect(listbox.getByText('Microsoft Corporation')).toBeVisible();
});

test('submitting a different mocked ticker reloads every panel with its own data', async ({ page }) => {
  await loadTicker(page, 'msft');

  await expect(page.getByText(/^Stock: MSFT —/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Microsoft Corporation' })).toBeVisible();
  // mock-data/yahooFinance.ts's BASE_PRICE.MSFT = 415.2.
  await expect(page.getByText('415.20')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a symbol absent from every mock provider degrades every panel to its empty/error state', async ({
  page,
}) => {
  await loadTicker(page, 'ZZZZ');

  // Price/overview: fetchLatestPrice/fetchOverview resolve to null for an unrecognized
  // ticker -> the route 404s -> Overview shows an alert, not a crash.
  await expect(page.getByRole('alert').first()).toBeVisible();
  // Statements/filings: lookupCik resolves to null (not in the mock ticker->CIK map) ->
  // "unsupported symbol" is a clean 404, distinct from a transport failure. Both panels
  // render the same substring in their own alert, so scope to `.first()`.
  await expect(page.getByText(/was not found in SEC EDGAR/).first()).toBeVisible();
});
