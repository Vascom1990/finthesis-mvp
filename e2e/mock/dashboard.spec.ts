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

  test('the chart type selector switches rendering across all four modes', async ({ page }) => {
    // ChartModeSelector.tsx toggles between four renderings of the same OHLC data
    // (candles / area / overlay / stacked). Each mode draws a different combination of
    // `.candle` (custom Bar shape) and `.recharts-area` (Recharts' own Area group), so the
    // DOM shape is the only reliable signal that a click actually changed what's drawn —
    // Vitest/jsdom can assert the mode prop flipped, but not that Recharts repainted.
    await page.goto('/');
    await waitForPanelsLoaded(page);

    // Scoped to PriceHistory's own root div, which wraps both ChartModeSelector and the
    // chart itself — the page also has a dividends chart, so unscoped
    // `.recharts-surface`/`.candle` queries would count both charts' elements together.
    const priceChart = page.locator('div.flex.w-full.max-w-panel.flex-col.items-center');
    const selector = priceChart.getByRole('group', { name: 'Chart type' });
    const candleButton = selector.getByRole('button', { name: 'Candles' });
    const areaButton = selector.getByRole('button', { name: 'Area', exact: true });
    const overlayButton = selector.getByRole('button', { name: 'Overlay' });
    const stackedButton = selector.getByRole('button', { name: 'Stacked' });

    // Default mode: candles only (PriceChart.tsx `defaultMode = 'candles'`).
    await expect(candleButton).toHaveAttribute('aria-pressed', 'true');
    await expect(priceChart.locator('.candle').first()).toBeVisible();
    await expect(priceChart.locator('.recharts-area')).toHaveCount(0);
    await expect(priceChart.locator('.recharts-surface')).toHaveCount(1);

    await areaButton.click();
    await expect(areaButton).toHaveAttribute('aria-pressed', 'true');
    await expect(candleButton).toHaveAttribute('aria-pressed', 'false');
    await expect(priceChart.locator('.recharts-area').first()).toBeVisible();
    await expect(priceChart.locator('.candle')).toHaveCount(0);
    await expect(priceChart.locator('.recharts-surface')).toHaveCount(1);

    await overlayButton.click();
    await expect(overlayButton).toHaveAttribute('aria-pressed', 'true');
    await expect(priceChart.locator('.candle').first()).toBeVisible();
    await expect(priceChart.locator('.recharts-area').first()).toBeVisible();
    await expect(priceChart.locator('.recharts-surface')).toHaveCount(1);

    await stackedButton.click();
    await expect(stackedButton).toHaveAttribute('aria-pressed', 'true');
    // Stacked mode is the only one that draws two panes (an area-only pane above a
    // candles-only pane), each in its own ChartContainer/svg.
    await expect(priceChart.locator('.recharts-surface')).toHaveCount(2);
    await expect(priceChart.locator('.candle').first()).toBeVisible();
    await expect(priceChart.locator('.recharts-area').first()).toBeVisible();
  });

  test('switching chart range loads a different day count', async ({ page }) => {
    // mock-data/yahooFinance.ts's mockChart() derives the candle count from the requested
    // period1/date range, same as the real Yahoo provider — so unlike most of this suite,
    // switching range genuinely round-trips to a different-sized fixture, not just a
    // relabeled UI state.
    await page.goto('/');
    await waitForPanelsLoaded(page);

    const caption = () => page.getByText(/^Stock: AAPL /);
    const readDays = async () => {
      const text = await caption().innerText();
      return Number(text.match(/(\d+) days/)?.[1]);
    };

    const oneMonthButton = page.getByRole('button', { name: '1M', exact: true });
    const oneYearButton = page.getByRole('button', { name: '1Y', exact: true });

    await expect(oneMonthButton).toHaveAttribute('aria-pressed', 'true');
    const oneMonthDays = await readDays();
    expect(oneMonthDays).toBeGreaterThan(0);

    await oneYearButton.click();
    await expect(oneYearButton).toHaveAttribute('aria-pressed', 'true');
    await expect(oneMonthButton).toHaveAttribute('aria-pressed', 'false');
    await expect(caption()).toHaveText(/\(1Y\)$/);

    const oneYearDays = await readDays();
    expect(oneYearDays).toBeGreaterThan(oneMonthDays!);
  });

  test('switching chart range does not move the page under the user', async ({ page }) => {
    // Regression: the chart is the last element on the page, so if it collapses to a line
    // of loading text the document shrinks below the current scroll offset, the browser
    // clamps scrollTop, and the viewport jumps upward mid-interaction.
    await page.route('**/api/history/**', async route => {
      await new Promise(resolve => setTimeout(resolve, 1500));
      await route.continue();
    });

    await page.goto('/');
    await waitForPanelsLoaded(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

    const before = await page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      docHeight: document.documentElement.scrollHeight,
    }));
    expect(before.scrollY).toBeGreaterThan(0); // the page must actually be scrollable

    await page.getByRole('button', { name: '1Y', exact: true }).click();
    await expect(page.getByText(/^Loading .* history/)).toBeVisible();

    const during = await page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      docHeight: document.documentElement.scrollHeight,
    }));

    expect(during.docHeight).toBe(before.docHeight);
    expect(during.scrollY).toBe(before.scrollY);
  });

  test('Recharts is code-split out of the initial page load', async ({ page }) => {
    // Guards the lazy() boundary: if a static import creeps back in, Recharts lands in
    // the entry chunk and this stops being a separate request.
    const chunks: string[] = [];
    page.on('response', response => {
      const url = response.url();
      if (url.endsWith('.js') || url.includes('.js?')) chunks.push(url);
    });

    await page.goto('/');
    await waitForPanelsLoaded(page);

    // In dev, Vite serves recharts as its own module request rather than a built chunk.
    expect(chunks.some(url => /recharts|PriceChart|DividendsChart/i.test(url))).toBe(true);
  });
});

test.describe('layout (mock data)', () => {
  test('the page never scrolls horizontally', async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('the wide statements table scrolls inside its own container', async ({ page }) => {
    // The table is wider than the panel by design; it must scroll itself rather than
    // stretch the page. Purely a layout property, so jsdom cannot check it.
    //
    // mock-data/secEdgar.ts's fixture only has 2-3 statement periods, unlike live AAPL's
    // many years of real filings, so the table isn't naturally wider than the panel at a
    // normal desktop width — narrow the viewport to force the overflow regardless of
    // column count; the scroll-container behavior being tested doesn't depend on width.
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/');
    await waitForPanelsLoaded(page);

    const wrapper = page.getByRole('table', { name: /Income statement/ }).locator('..');
    const metrics = await wrapper.evaluate(el => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      overflowX: getComputedStyle(el).overflowX,
    }));

    expect(metrics.overflowX).toBe('auto');
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
  });

  test('renders on a mobile viewport without horizontal page overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await waitForPanelsLoaded(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible();
  });
});
