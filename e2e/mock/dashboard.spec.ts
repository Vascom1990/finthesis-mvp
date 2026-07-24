import { test, expect } from '@playwright/test';
import { waitForPanelsLoaded } from '../helpers';

// Runs against E2E_MOCK_DATA=true (see e2e/README.md): every provider serves the fixed
// fixtures in src/server/mock-data/, so — unlike e2e/live — these assertions can pin
// exact values. That's the point of this suite: verify the UI renders *specific* data
// correctly, in a real browser, without depending on live Yahoo/SEC/Finnhub availability.

test.describe('dashboard (mock data)', () => {
  test('every panel renders the fixed AAPL fixture', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: /Finthesis MVP/ })).toBeVisible();
    await waitForPanelsLoaded(page);

    await expect(page.getByRole('alert')).toHaveCount(0);

    // Overview: mock-data/yahooFinance.ts's BASE_PRICE.AAPL = 189.5.
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible();
    await expect(page.getByText('189.50')).toBeVisible();

    // Statements: mock-data/secEdgar.ts's Revenue line item.
    const incomeTable = page.getByRole('table', { name: /Income statement/ });
    await expect(incomeTable).toBeVisible();
    // exact: true — an unscoped match on 'Revenue' also matches 'Cost of Revenue'.
    await expect(incomeTable.getByRole('cell', { name: 'Revenue', exact: true })).toBeVisible();

    // Dividends: 4 fixed quarterly ex-dates at $0.24.
    await expect(page.getByRole('heading', { name: 'Dividends' })).toBeVisible();
    await expect(page.getByText('0.24').first()).toBeVisible();

    // Filings: one 10-K and one 10-Q from mock-data/secEdgar.ts's MOCK_ACCESSIONS.
    const filingsTable = page.getByRole('table', { name: 'Recent SEC filings' });
    await expect(filingsTable).toBeVisible();
    // exact: true — an unscoped match on '10-K'/'10-Q' also matches the row's "View 10-K
    // filed ..." link cell.
    await expect(filingsTable.getByRole('cell', { name: '10-K', exact: true })).toBeVisible();
    await expect(filingsTable.getByRole('cell', { name: '10-Q', exact: true })).toBeVisible();

    // News: mock-data/finnhub.ts's three fixed articles.
    await expect(page.getByRole('heading', { name: 'News' })).toBeVisible();
    await expect(page.getByText('AAPL beats quarterly earnings estimates')).toBeVisible();

    await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible();
  });

  test('loads without console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', error => errors.push(error.message));

    await page.goto('/');
    await waitForPanelsLoaded(page);

    expect(errors).toEqual([]);
  });

  test('the price chart paints a non-empty SVG from the fixed candle series', async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);

    // Same blind spot as e2e/live/smoke.spec.ts: jsdom reports every element as 0x0, so
    // this can only be proven in a real browser.
    await expect(page.locator('.candle').first()).toBeVisible();
    // Recharts animates bars growing in from 0 height, so poll rather than reading the
    // bounding box once — a single read can land mid-animation and see a sliver.
    const bar = page.locator('.recharts-bar').first();
    await expect
      .poll(async () => (await bar.boundingBox())?.height ?? 0)
      .toBeGreaterThan(20);
    const box = await bar.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(100);

    const dividends = page.getByRole('img', { name: 'Recent dividend amounts' });
    await expect(dividends.locator('svg')).toBeVisible();
    await expect(dividends.locator('.recharts-bar-rectangle').first()).toBeVisible();
  });
});
