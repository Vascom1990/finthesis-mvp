import { test, expect } from '@playwright/test';
import { waitForPanelsLoaded } from './helpers';

// What this suite is for: the Vitest/jsdom tests prove the components *mount* and hold
// the right props. They cannot prove the app renders in a browser — jsdom has no layout,
// no paint, and no real network. These assertions cover exactly that gap.

test.describe('page load', () => {
  test('every panel resolves with real backend data', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: /Finthesis MVP/ })).toBeVisible();
    await waitForPanelsLoaded(page);

    // No panel fell back to its error state.
    await expect(page.getByRole('alert')).toHaveCount(0);

    // Each feature rendered its content, not just its frame.
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible();
    await expect(page.getByRole('table', { name: /Income statement/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dividends' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'SEC filings' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'News' })).toBeVisible();
    // A quiet-news day is possible for any single symbol, but AAPL is never quiet — a real
    // headline link (not just the panel frame) must resolve from the live Finnhub source.
    await expect(page.getByRole('link', { name: /opens in a new tab/ }).first()).toBeVisible();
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
});

test.describe('charts', () => {
  // The single biggest blind spot in jsdom: Recharts measures its container to decide
  // what to draw, and jsdom reports every element as 0x0. A chart can "render" in a unit
  // test and still paint nothing in a browser.
  test('both lazy-loaded charts paint a non-empty SVG', async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);

    const dividends = page.getByRole('img', { name: 'Recent dividend amounts' });
    await expect(dividends.locator('svg')).toBeVisible();
    // Bars only exist if Recharts resolved a real width and height.
    await expect(dividends.locator('.recharts-bar-rectangle').first()).toBeVisible();

    // The price chart defaults to candles (PriceChart.tsx `defaultMode = 'candles'`), which
    // renders one <g class="candle"> per point via a custom Bar shape — not the recharts
    // Area classes an "area" mode would produce.
    await expect(page.locator('.candle').first()).toBeVisible();

    // A painted series spans real geometry — this is what a 0x0 container cannot produce.
    // `.recharts-bar` is the group wrapping every candle, so its box spans the full series
    // width rather than a single ~20px candle.
    const box = await page.locator('.recharts-bar').first().boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(100);
    expect(box?.height ?? 0).toBeGreaterThan(20);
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

test.describe('layout', () => {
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

  test('switching chart range does not move the page under the user', async ({ page }) => {
    // Regression: the chart is the last element on the page, so if it collapses to a line
    // of loading text the document shrinks below the current scroll offset, the browser
    // clamps scrollTop, and the viewport jumps upward mid-interaction (~416px here).
    // Slow the response down — on a cached response the loading state never paints and
    // the jump is invisible.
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
