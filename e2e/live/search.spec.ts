import { test, expect } from '@playwright/test';
import { escapeRegExp, loadTicker, tickerInput, waitForPanelsLoaded } from '../helpers';

// The autocomplete is hand-rolled rather than a Radix/cmdk combobox, so its keyboard and
// focus behaviour is ours to get right — and it is debounced against a live endpoint,
// which a fake-timer unit test can only approximate.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await waitForPanelsLoaded(page);
});

test('typing opens a suggestion list from the live search endpoint', async ({ page }) => {
  await tickerInput(page).fill('MSF');

  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible();
  await expect(listbox.getByRole('option').first()).toBeVisible();
  await expect(listbox.getByText('MSFT').first()).toBeVisible();
  await expect(tickerInput(page)).toHaveAttribute('aria-expanded', 'true');
});

test('arrow keys move the active option and Enter selects it', async ({ page }) => {
  const input = tickerInput(page);
  await input.fill('MSF');
  const firstOption = page.getByRole('listbox').getByRole('option').first();
  await expect(firstOption).toBeVisible();

  // Read the symbol off the top result rather than hard-coding one: Yahoo ranks these
  // and the ranking shifts (a "MSF" search leads with a futures contract, not MSFT).
  // The behaviour under test is "Enter picks the highlighted option", not the ranking.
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
  await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible();
});

test('submitting a ticker reloads every panel', async ({ page }) => {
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
