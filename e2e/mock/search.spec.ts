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

test('arrow keys move the active option and Enter selects it', async ({ page }) => {
  const input = tickerInput(page);
  await input.fill('micro');
  const firstOption = page.getByRole('listbox').getByRole('option').first();
  await expect(firstOption).toBeVisible();

  // Deterministic in mock mode ('micro' matches exactly MSFT), but read it off the DOM
  // anyway rather than hard-coding it, so this stays a test of "Enter picks the
  // highlighted option" rather than of the fixture's content.
  const symbol = (await firstOption.locator('span').first().innerText()).trim();

  await input.press('ArrowDown');
  // aria-activedescendant is how a screen reader follows the highlight; it must point at
  // a real option element.
  const activeId = await input.getAttribute('aria-activedescendant');
  expect(activeId).toBe('ticker-option-0');
  await expect(page.locator(`#${activeId}`)).toHaveAttribute('aria-selected', 'true');

  await input.press('Enter');

  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(input).toHaveValue(symbol);
  await expect(page.getByText(new RegExp(`^Stock: ${symbol} —`))).toBeVisible();
});

test('Escape closes the dropdown without changing the loaded symbol', async ({ page }) => {
  const input = tickerInput(page);
  await input.fill('micro');
  await expect(page.getByRole('listbox')).toBeVisible();

  await input.press('Escape');

  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible();
});

test('an empty ticker is rejected in the client without a request', async ({ page }) => {
  let requested = false;
  page.on('request', request => {
    if (request.url().includes('/api/')) requested = true;
  });

  await tickerInput(page).fill('   ');
  await tickerInput(page).press('Escape');
  await page.getByRole('button', { name: 'Load' }).click();

  await expect(page.getByText(/Please enter a ticker symbol/)).toBeVisible();
  expect(requested).toBe(false);
});

test('the search control is disabled while a load is in flight', async ({ page }) => {
  // Hold the history response open so the in-flight state is observable.
  await page.route('**/api/history/**', async route => {
    await new Promise(resolve => setTimeout(resolve, 3000));
    await route.continue();
  });

  await tickerInput(page).fill('MSFT');
  await tickerInput(page).press('Escape');
  await page.getByRole('button', { name: 'Load' }).click();

  await expect(page.getByRole('button', { name: 'Loading…' })).toBeDisabled();
  await expect(tickerInput(page)).toBeDisabled();
});
