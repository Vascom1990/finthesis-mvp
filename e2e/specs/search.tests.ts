import { test, expect } from '@playwright/test';
import { MOCK_NOT_FOUND_SYMBOL } from '../../src/server/mock-data/constants';
import { escapeRegExp, loadTicker, tickerInput, waitForPanelsLoaded } from '../helpers';

// Shared by e2e/mock/search.spec.ts and e2e/live/search.spec.ts — see e2e/README.md's
// "Shared spec files" section. The autocomplete is hand-rolled rather than a Radix/cmdk
// combobox, so its keyboard and focus behaviour is ours to get right — and it is
// debounced against a live endpoint, which a fake-timer unit test can only approximate.
// Exact-value coverage (a specific suggestion's symbol/name, a specific reloaded price)
// lives in src/features/search/TickerSearch.test.tsx and
// src/features/overview/Overview.test.tsx instead — see e2e/README.md.
//
// `mock` is passed explicitly by each shim, same as filings.tests.ts — see the comment
// there for why (worker-process env unreliability), and to keep both shared spec files'
// suite-conditional parameter the same shape.
export function searchTests({ mock }: { mock: boolean }) {
  // The mock fixture's constant is absent from every mock provider on purpose (see
  // e2e/README.md), so it can't drift out of sync here. Live providers can't guarantee a
  // symbol is absent the same way, so a defensively-invalid one is used instead.
  const notFoundSymbol = mock ? MOCK_NOT_FOUND_SYMBOL : 'ZZZZINVALID';

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);
  });

  test('typing opens a suggestion list', async ({ page }) => {
    await tickerInput(page).fill('MSF');

    const listbox = page.getByRole('listbox');
    await expect(listbox).toBeVisible();
    await expect(listbox.getByRole('option').first()).toBeVisible();
    await expect(listbox.getByText('MSFT').first()).toBeVisible();
    await expect(tickerInput(page)).toHaveAttribute('aria-expanded', 'true');
  });

  test('a symbol absent from every provider degrades every panel to its empty/error state', async ({
    page,
  }) => {
    await loadTicker(page, notFoundSymbol);

    // Price/overview: fetchLatestPrice/fetchOverview resolve to null for an unrecognized
    // ticker -> the route 404s -> Overview shows an alert, not a crash.
    await expect(page.getByRole('alert').first()).toBeVisible();
    // Statements/filings: lookupCik resolves to null -> "unsupported symbol" is a clean
    // 404, distinct from a transport failure. Both panels render the same substring in
    // their own alert, so scope to `.first()`.
    await expect(page.getByText(/was not found in SEC EDGAR/).first()).toBeVisible();
  });

  test('arrow keys move the active option and Enter selects it', async ({ page }) => {
    const input = tickerInput(page);
    await input.fill('MSF');
    const firstOption = page.getByRole('listbox').getByRole('option').first();
    await expect(firstOption).toBeVisible();

    // Read the symbol off the top result rather than hard-coding one — the behaviour under
    // test is "Enter picks the highlighted option", not which symbol ranks first.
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
    await expect(page.getByText(new RegExp(`^Stock: ${escapeRegExp(symbol)} —`))).toBeVisible();
  });

  test('Escape closes the dropdown without changing the loaded symbol', async ({ page }) => {
    const input = tickerInput(page);
    await input.fill('MSF');
    await expect(page.getByRole('listbox')).toBeVisible();

    await input.press('Escape');

    await expect(page.getByRole('listbox')).toBeHidden();
    // 'AAPL' here is the app's own hardcoded default ticker (a source constant), not
    // vendor data, so this is identical in both mock and live.
    await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible();
  });

  test('submitting a ticker reloads every panel without an error state', async ({ page }) => {
    await loadTicker(page, 'msft');

    // Lower-cased input is upper-cased before it reaches the backend.
    await expect(page.getByText(/^Stock: MSFT —/)).toBeVisible();
    await expect(page.getByRole('heading', { name: /Microsoft/ })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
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
}
