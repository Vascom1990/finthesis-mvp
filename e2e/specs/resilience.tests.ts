import { test, expect } from '@playwright/test';
import { waitForPanelsLoaded } from '../helpers';

// Shared by e2e/mock/resilience.spec.ts and e2e/live/resilience.spec.ts — see
// e2e/README.md's "Shared spec files" section. These tests inject *failures* via
// page.route, which intercepts at the browser network layer before a request ever reaches
// the app's own backend — so the fault-injection itself is identical whether the backend
// behind it is serving mock fixtures or real data. Only the "every other panel still
// rendered" checks read data, and the fixed AAPL fixture renders the same headings/tables
// as live AAPL does.
export function resilienceTests() {
  test('one failing endpoint degrades only its own panel', async ({ page }) => {
    // The whole point of isolating providers: a broken source costs one feature, not the app.
    await page.route('**/api/dividends/**', route =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Dividend source unavailable.' }),
      }),
    );

    await page.goto('/');
    await waitForPanelsLoaded(page);

    await expect(page.getByRole('alert')).toHaveText(/Dividend source unavailable\./);

    // Every other panel still rendered.
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible();
    await expect(page.getByRole('table', { name: /Income statement/ })).toBeVisible();
    await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible();
  });

  test('the news panel degrades independently when its source is unavailable', async ({
    page,
  }) => {
    await page.route('**/api/news/**', route =>
      route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'News source unavailable.' }),
      }),
    );

    await page.goto('/');
    await waitForPanelsLoaded(page);

    await expect(page.getByRole('alert')).toHaveText(/News source unavailable\./);

    // Every other panel still rendered.
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible();
    await expect(page.getByRole('table', { name: /Income statement/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dividends' })).toBeVisible();
  });

  test('a connection failure falls back to a generic message', async ({ page }) => {
    // No response at all, so there is no `detail` to surface.
    await page.route('**/api/overview/**', route => route.abort('connectionfailed'));

    await page.goto('/');
    await waitForPanelsLoaded(page);

    await expect(page.getByRole('alert')).toHaveText(/Could not connect to the backend\./);
  });

  test('the backend message for an unsupported symbol reaches the user', async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);

    await page.route('**/api/**', route =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ detail: "No data found for 'NOPE'." }),
      }),
    );

    const input = page.getByRole('combobox', { name: 'Ticker symbol' });
    await input.fill('NOPE');
    await input.press('Escape');
    await page.getByRole('button', { name: 'Load' }).click();

    await expect(page.getByRole('alert').first()).toHaveText(/No data found for 'NOPE'\./);
  });

  test('a failed panel recovers when the next load succeeds', async ({ page }) => {
    // Fail for one symbol, then let the backend answer for the next — the stale error must
    // clear. Keyed on the symbol rather than a request counter because StrictMode
    // double-invokes effects in dev: a "fail the first request only" rule would let the
    // second, duplicate request succeed and clear the error before it is ever asserted.
    await page.route('**/api/overview/**', route =>
      route.request().url().includes('AAPL')
        ? route.abort('connectionfailed')
        : route.continue(),
    );

    await page.goto('/');
    await waitForPanelsLoaded(page);
    await expect(page.getByRole('alert')).toHaveText(/Could not connect to the backend\./);

    const input = page.getByRole('combobox', { name: 'Ticker symbol' });
    await input.fill('MSFT');
    await input.press('Escape');
    await page.getByRole('button', { name: 'Load' }).click();
    await waitForPanelsLoaded(page);

    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Microsoft/ })).toBeVisible();
  });
}
