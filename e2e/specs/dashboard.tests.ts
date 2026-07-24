import { test, expect } from '@playwright/test';
import { waitForPanelsLoaded } from '../helpers';

// Shared by e2e/mock/dashboard.spec.ts and e2e/live/dashboard.spec.ts (thin shims that
// just call dashboardTests()) — see e2e/README.md's "Shared spec files" section. What the
// Vitest/jsdom tests cannot prove: jsdom has no layout engine and never paints, so these
// assertions cover render, paint, layout and interaction — never a specific value, which
// now lives in src/features/<feature>/*.test.tsx instead (see e2e/README.md).
export function dashboardTests() {
  test.describe('page load', () => {
    test('every panel resolves data without an error state', async ({ page }) => {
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
      // A quiet-news day is possible for any single symbol, but the fixed AAPL fixture and
      // live AAPL are both never quiet — a real headline link (not just the panel frame)
      // must resolve.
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

      // The price chart defaults to candles (PriceChart.tsx `defaultMode = 'candles'`),
      // which renders one <g class="candle"> per point via a custom Bar shape — not the
      // recharts Area classes an "area" mode would produce.
      await expect(page.locator('.candle').first()).toBeVisible();

      // A painted series spans real geometry — this is what a 0x0 container cannot
      // produce. `.recharts-bar` is the group wrapping every candle, so its box spans the
      // full series width rather than a single ~20px candle. Recharts animates bars
      // growing in from 0 height, so poll rather than reading the bounding box once — a
      // single read can land mid-animation and see a sliver.
      const bar = page.locator('.recharts-bar').first();
      await expect.poll(async () => (await bar.boundingBox())?.height ?? 0).toBeGreaterThan(20);
      const box = await bar.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(100);
    });

    test('the chart type selector switches rendering across all four modes', async ({ page }) => {
      // ChartModeSelector.tsx toggles between four renderings of the same OHLC data
      // (candles / area / overlay / stacked). Each mode draws a different combination of
      // `.candle` (custom Bar shape) and `.recharts-area` (Recharts' own Area group), so
      // the DOM shape is the only reliable signal that a click actually changed what's
      // drawn — Vitest/jsdom can assert the mode prop flipped, but not that Recharts
      // repainted.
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
      // PriceHistory.tsx's caption is the only place the fetched count surfaces as text —
      // read it before and after switching from the default (1M) to 1Y.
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
      //
      // A narrow viewport forces the overflow regardless of column count — needed so this
      // also passes against the mock fixture's 2-3 statement periods, which aren't
      // naturally wider than the panel at a normal desktop width the way live AAPL's many
      // years of real filings are. The scroll-container behavior under test doesn't depend
      // on width either way.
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

    test('switching chart range does not move the page under the user', async ({ page }) => {
      // Regression: the chart is the last element on the page, so if it collapses to a
      // line of loading text the document shrinks below the current scroll offset, the
      // browser clamps scrollTop, and the viewport jumps upward mid-interaction. Slow the
      // response down — on a cached response the loading state never paints and the jump
      // is invisible.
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
}
