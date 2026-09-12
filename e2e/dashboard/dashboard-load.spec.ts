// spec: specs/core-flows.plan.md
// seed: e2e/dashboard.spec.ts

import { test, expect } from '@playwright/test'
import { periodColumns, statementsTable, waitForPanelsLoaded } from '../helpers'

// Runs against MOCK_PROVIDERS=true (see e2e/README.md). Assertions are structural/behavioral
// only — never a specific price/percentage/figure, since those come from fixtures that may
// change (see specs/core-flows.plan.md's Application Overview).
test.describe('Dashboard load', () => {
  test('Dashboard loads with default symbol and all panels populated', async ({
    page,
    request,
  }) => {
    // The sidebar only shows a symbol once it's tracked (an empty watchlist renders "No
    // symbols tracked yet" instead) — seed AAPL so this test doesn't depend on whatever
    // watchlist state happens to already exist (a fresh CI database starts empty).
    await request.post('/api/watchlist', { data: { symbol: 'AAPL' } }).catch(() => {})

    // 1. Navigate to the app root ("/") with a fresh/blank state
    await page.goto('/')
    await expect(page).toHaveTitle('Finthesis MVP')
    await expect(page.getByRole('heading', { name: /Finthesis MVP/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Switch to .* theme/ })).toBeVisible()
    await waitForPanelsLoaded(page)

    // 2. Inspect the sidebar
    await expect(page.getByRole('heading', { name: 'Watchlist' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Add a symbol' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'AAPL', exact: true })).toBeVisible()

    // 3. Inspect the main ticker controls
    const tickerInput = page.getByRole('combobox', { name: 'Ticker symbol' })
    await expect(tickerInput).toBeVisible()
    await expect(tickerInput).not.toHaveValue('')
    await expect(page.getByRole('button', { name: 'Load' })).toBeVisible()
    await expect(page.getByRole('button', { name: /the watchlist$/ })).toBeVisible()

    // 4. Inspect the Overview panel for the loaded symbol
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()
    await expect(page.locator('span.text-muted-foreground', { hasText: /^ ?USD$/ })).toBeVisible()
    await expect(page.getByText(/^AAPL · .* · /)).toBeVisible()
    await expect(page.getByText(/^[+-]\d/)).toBeVisible()
    await expect(page.getByText(/^Day range: /)).toBeVisible()

    // 5. Inspect the Dividends panel
    await expect(page.getByRole('heading', { name: 'Dividends' })).toBeVisible()
    await expect(page.getByText(/^Trailing 12mo total: /)).toBeVisible()
    await expect(page.getByText(/^Latest: /)).toBeVisible()
    const dividendsTable = page.getByRole('table', { name: 'Dividend history' })
    await expect(dividendsTable).toBeVisible()
    await expect(dividendsTable.getByRole('columnheader', { name: 'Ex-date' })).toBeVisible()
    await expect(dividendsTable.getByRole('columnheader', { name: 'Amount (USD)' })).toBeVisible()
    await expect(dividendsTable.getByRole('row')).toHaveCount(
      await dividendsTable.getByRole('row').count(),
    )
    expect(await dividendsTable.getByRole('row').count()).toBeGreaterThan(1)

    // 6. Inspect the SEC filings panel
    await expect(page.getByRole('heading', { name: 'SEC filings' })).toBeVisible()
    const formFilter = page.getByRole('combobox', { name: 'Filter by form type' })
    await expect(formFilter).toHaveValue('')
    const filingsTable = page.getByRole('table', { name: 'Recent SEC filings' })
    await expect(filingsTable).toBeVisible()
    await expect(filingsTable.getByRole('columnheader', { name: 'Form' })).toBeVisible()
    await expect(filingsTable.getByRole('columnheader', { name: 'Filed' })).toBeVisible()
    await expect(filingsTable.getByRole('columnheader', { name: 'Sentiment' })).toBeVisible()
    await expect(filingsTable.getByRole('columnheader', { name: 'Document' })).toBeVisible()
    const rows = filingsTable.getByRole('row')
    expect(await rows.count()).toBeGreaterThan(1)
    const firstDocLink = filingsTable.getByRole('link', { name: /opens in a new tab/ }).first()
    await expect(firstDocLink).toHaveText('View ↗')
    await expect(firstDocLink).toHaveAttribute('href', /sec\.gov/)
    await expect(firstDocLink).toHaveAttribute('target', '_blank')

    // 7. Inspect the News panel
    await expect(page.getByRole('heading', { name: 'News' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Browse' })).toBeVisible()
    const itemsPerPage = page.getByRole('group', { name: 'Items per page' })
    await expect(itemsPerPage).toBeVisible()
    for (const size of ['5', '10', '15', '20']) {
      await expect(itemsPerPage.getByRole('button', { name: size, exact: true })).toBeVisible()
    }
    await expect(itemsPerPage.getByRole('button', { name: '10', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const newsHeadline = page.getByRole('link', { name: /opens in a new tab/ }).first()
    await expect(newsHeadline).toBeVisible()
    await expect(page.getByText(/· .* ago$/).first()).toBeVisible()
    const newsNav = page.getByRole('navigation', { name: 'News pages' })
    await expect(newsNav.getByRole('status')).toHaveText(/^Page 1 of \d+$/)
    await expect(newsNav.getByRole('button', { name: 'Previous' })).toBeDisabled()

    // 8. Inspect the Financial statements panel
    await expect(page.getByRole('heading', { name: 'Financial statements' })).toBeVisible()
    const statementType = page.getByRole('group', { name: 'Statement type' })
    const reportingPeriod = page.getByRole('group', { name: 'Reporting period' })
    await expect(statementType.getByRole('button', { name: 'Income' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(reportingPeriod.getByRole('button', { name: 'Annual' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(
      statementsTable(page).getByRole('columnheader', { name: 'Line item' }),
    ).toBeVisible()
    expect((await periodColumns(page)).length).toBeGreaterThan(0)
    await expect(
      statementsTable(page).getByRole('cell', { name: 'Revenue', exact: true }),
    ).toBeVisible()

    // 9. Inspect the price chart panel
    await expect(page.getByText(/^Stock: AAPL — \d+ days$/)).toBeVisible()
    const rangeSelect = page.getByRole('combobox', { name: 'Chart range' })
    await expect(rangeSelect).toHaveValue('1M')
    const chartType = page.getByRole('group', { name: 'Chart type' })
    await expect(chartType.getByRole('button', { name: 'Candles' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.locator('.candle').first()).toBeVisible()
    await expect(page.getByRole('slider').first()).toBeVisible()
  })

  test('Financial statement type and period toggles update the rendered table', async ({
    page,
  }) => {
    // 1. Navigate to "/" and locate the Financial statements panel with Income/Annual selected
    await page.goto('/')
    await waitForPanelsLoaded(page)
    await expect(page.getByRole('table', { name: 'Income statement — Annual' })).toBeVisible()

    // 2. Click the "Balance" statement-type button
    await page.getByRole('button', { name: 'Balance', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Balance', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: 'Income', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await expect(page.getByRole('table', { name: /Balance statement — / })).toBeVisible()
    await expect(statementsTable(page).getByRole('cell', { name: 'Total Assets' })).toBeVisible()

    // 3. Click the "Quarterly" reporting-period button
    const annualColumns = await periodColumns(page)
    await page.getByRole('button', { name: 'Quarterly', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Quarterly', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: 'Annual', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    const quarterlyColumns = await periodColumns(page)
    expect(quarterlyColumns).not.toEqual(annualColumns)
    await expect(page.getByRole('table', { name: 'Balance statement — Quarterly' })).toBeVisible()

    // 4. Click the "Cash Flow" statement-type button
    await page.getByRole('button', { name: 'Cash Flow', exact: true }).click()
    await expect(page.getByRole('table', { name: 'Cash Flow statement — Quarterly' })).toBeVisible()
    await expect(
      statementsTable(page).getByRole('cell', { name: 'Operating Cash Flow' }),
    ).toBeVisible()
  })

  test('Chart range and chart type controls update the price chart', async ({ page }) => {
    // 1. Navigate to "/" and note the chart's default range selection (1M)
    await page.goto('/')
    await waitForPanelsLoaded(page)
    const caption = () => page.getByText(/^Stock: AAPL —/)
    const readDays = async () => Number((await caption().innerText()).match(/(\d+) days/)?.[1])
    const rangeSelect = page.getByRole('combobox', { name: 'Chart range' })
    await expect(rangeSelect).toHaveValue('1M')
    const oneMonthDays = await readDays()
    expect(oneMonthDays).toBeGreaterThan(0)

    // 2. Select a different range from the "Chart range" select (e.g. "1Y")
    await rangeSelect.selectOption('1Y')
    await expect(rangeSelect).toHaveValue('1Y')
    const oneYearDays = await readDays()
    expect(oneYearDays).toBeGreaterThan(oneMonthDays)

    // 3. Click the "Area" chart-type button
    const errors: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    const chartType = page.getByRole('group', { name: 'Chart type' })
    await chartType.getByRole('button', { name: 'Area', exact: true }).click()
    await expect(chartType.getByRole('button', { name: 'Area', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(chartType.getByRole('button', { name: 'Candles' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await expect(page.locator('.recharts-area').first()).toBeVisible()

    // 4. Click each remaining chart-type button ("Overlay", "Stacked", back to "Candles")
    await chartType.getByRole('button', { name: 'Overlay' }).click()
    await expect(chartType.getByRole('button', { name: 'Overlay' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.locator('.candle').first()).toBeVisible()

    await chartType.getByRole('button', { name: 'Stacked' }).click()
    await expect(chartType.getByRole('button', { name: 'Stacked' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.locator('.recharts-surface')).toHaveCount(2)

    await chartType.getByRole('button', { name: 'Candles' }).click()
    await expect(chartType.getByRole('button', { name: 'Candles' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.locator('.candle').first()).toBeVisible()

    expect(errors).toEqual([])
  })

  test('loads without console errors', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    page.on('pageerror', (error) => errors.push(error.message))

    await page.goto('/')
    await waitForPanelsLoaded(page)

    expect(errors).toEqual([])
  })

  test('Recharts is code-split out of the initial page load', async ({ page }) => {
    // Guards the lazy() boundary: if a static import creeps back in, Recharts lands in
    // the entry chunk and this stops being a separate request.
    const chunks: string[] = []
    page.on('response', (response) => {
      const url = response.url()
      if (url.endsWith('.js') || url.includes('.js?')) chunks.push(url)
    })

    await page.goto('/')
    await waitForPanelsLoaded(page)

    // In dev, Vite serves recharts as its own module request rather than a built chunk.
    // waitForPanelsLoaded only tracks the panels' own data fetches, not the lazy chart
    // chunk's request — that can still be in flight a moment after panels report loaded,
    // so poll rather than checking the array synchronously.
    await expect.poll(() => chunks.some((url) => /recharts|PriceChart/i.test(url))).toBe(true)
  })
})

test.describe('layout', () => {
  test('the page never scrolls horizontally', async ({ page }) => {
    await page.goto('/')
    await waitForPanelsLoaded(page)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('the wide statements table scrolls inside its own container', async ({ page }) => {
    // The table is wider than the panel by design; it must scroll itself rather than
    // stretch the page. Purely a layout property, so jsdom cannot check it.
    //
    // A narrow viewport forces the overflow regardless of column count — needed so this
    // also passes against the mock fixture's 2-3 statement periods, which aren't
    // naturally wider than the panel at a normal desktop width.
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto('/')
    await waitForPanelsLoaded(page)

    const wrapper = statementsTable(page).locator('..')
    const metrics = await wrapper.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      overflowX: getComputedStyle(el).overflowX,
    }))

    expect(metrics.overflowX).toBe('auto')
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth)
  })

  test('switching chart range does not move the page under the user', async ({ page }) => {
    // Regression: the chart is the last element on the page, so if it collapses to a
    // line of loading text the document shrinks below the current scroll offset, the
    // browser clamps scrollTop, and the viewport jumps upward mid-interaction. Slow the
    // response down — on a cached response the loading state never paints and the jump
    // is invisible.
    await page.route('**/api/history/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.continue()
    })

    await page.goto('/')
    await waitForPanelsLoaded(page)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))

    const before = await page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      docHeight: document.documentElement.scrollHeight,
    }))
    expect(before.scrollY).toBeGreaterThan(0) // the page must actually be scrollable

    await page.getByRole('combobox', { name: 'Chart range' }).selectOption('1Y')
    await expect(page.getByText(/^Loading .* history/)).toBeVisible()

    const during = await page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      docHeight: document.documentElement.scrollHeight,
    }))

    expect(during.docHeight).toBe(before.docHeight)
    expect(during.scrollY).toBe(before.scrollY)
  })

  test('renders on a mobile viewport without horizontal page overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await waitForPanelsLoaded(page)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()
  })
})
