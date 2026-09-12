// spec: specs/core-flows.plan.md
// seed: e2e/search-overview.spec.ts

import { test, expect } from '@playwright/test'
import { MOCK_NOT_FOUND_SYMBOL } from '../../src/server/mock-data/constants'
import { escapeRegExp, loadTicker, tickerInput, waitForPanelsLoaded } from '../helpers'

test.describe('Stock search and overview', () => {
  test('Searching a new symbol via the ticker combobox loads its overview and dependent panels', async ({
    page,
  }) => {
    // 1. Navigate to "/" (default symbol AAPL loaded)
    await page.goto('/')
    await waitForPanelsLoaded(page)
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()

    // 2. Clear the "Ticker symbol" combobox and type a different known mock symbol
    const input = tickerInput(page)
    await input.fill('')
    await input.fill('MSF')
    const listbox = page.getByRole('listbox')
    await expect(listbox).toBeVisible()

    // 3. Click the "Load" button (or select the suggestion / submit)
    const requested = new Set<string>()
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.startsWith('/api/')) requested.add(pathname)
    })
    await input.fill('MSFT')
    await input.press('Escape')
    await page.getByRole('button', { name: 'Load' }).click()
    await waitForPanelsLoaded(page)

    await expect(page.getByText(/^Stock: MSFT —/)).toBeVisible()
    await expect(page.getByRole('heading', { name: /Microsoft/ })).toBeVisible()
    await expect(page.getByText(/^MSFT · /)).toBeVisible()
    for (const feature of ['overview', 'history', 'statements', 'dividends', 'filings', 'news']) {
      expect([...requested]).toContain(`/api/${feature}/MSFT`)
    }

    // 4. Type an unknown/invalid ticker into the combobox and submit via Load
    let dialogAppeared = false
    page.on('dialog', () => {
      dialogAppeared = true
    })
    await loadTicker(page, MOCK_NOT_FOUND_SYMBOL)
    await expect(page.getByRole('alert').first()).toBeVisible()
    expect(dialogAppeared).toBe(false)

    // 5. Re-enter a valid previously-loaded symbol (e.g. AAPL) and submit
    await loadTicker(page, 'AAPL')
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('Load button is disabled or no-ops on empty ticker input', async ({ page }) => {
    // 1. Navigate to "/" and clear the "Ticker symbol" combobox completely
    await page.goto('/')
    await waitForPanelsLoaded(page)

    let requested = false
    page.on('request', (request) => {
      if (request.url().includes('/api/')) requested = true
    })

    const input = tickerInput(page)
    await input.fill('')
    await input.press('Escape')
    await page.getByRole('button', { name: 'Load' }).click()

    await expect(page.getByText(/Please enter a ticker symbol/)).toBeVisible()
    expect(requested).toBe(false)
    // The previously loaded symbol's panels remain intact.
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()
  })

  test('typing opens a suggestion list', async ({ page }) => {
    await page.goto('/')
    await waitForPanelsLoaded(page)

    await tickerInput(page).fill('MSF')

    const listbox = page.getByRole('listbox')
    await expect(listbox).toBeVisible()
    await expect(listbox.getByRole('option').first()).toBeVisible()
    await expect(listbox.getByText('MSFT').first()).toBeVisible()
    await expect(tickerInput(page)).toHaveAttribute('aria-expanded', 'true')
  })

  test('arrow keys move the active option and Enter selects it', async ({ page }) => {
    await page.goto('/')
    await waitForPanelsLoaded(page)

    const input = tickerInput(page)
    await input.fill('MSF')
    const firstOption = page.getByRole('listbox').getByRole('option').first()
    await expect(firstOption).toBeVisible()

    // Read the symbol off the top result rather than hard-coding one — the behaviour under
    // test is "Enter picks the highlighted option", not which symbol ranks first.
    const symbol = (await firstOption.locator('span').first().innerText()).trim()

    await input.press('ArrowDown')
    // aria-activedescendant is how a screen reader follows the highlight; it must point at
    // a real option element.
    const activeId = await input.getAttribute('aria-activedescendant')
    expect(activeId).toBe('ticker-option-0')
    await expect(page.locator(`#${activeId}`)).toHaveAttribute('aria-selected', 'true')

    await input.press('Enter')

    await expect(page.getByRole('listbox')).toBeHidden()
    await expect(input).toHaveValue(symbol)
    await expect(page.getByText(new RegExp(`^Stock: ${escapeRegExp(symbol)} —`))).toBeVisible()
  })

  test('Escape closes the dropdown without changing the loaded symbol', async ({ page }) => {
    await page.goto('/')
    await waitForPanelsLoaded(page)

    const input = tickerInput(page)
    await input.fill('MSF')
    await expect(page.getByRole('listbox')).toBeVisible()

    await input.press('Escape')

    await expect(page.getByRole('listbox')).toBeHidden()
    // 'AAPL' here is the app's own hardcoded default ticker (a source constant), not
    // vendor data.
    await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible()
  })

  test('the search control is disabled while a load is in flight', async ({ page }) => {
    await page.goto('/')
    await waitForPanelsLoaded(page)

    // Hold the history response open so the in-flight state is observable.
    await page.route('**/api/history/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000))
      await route.continue()
    })

    await tickerInput(page).fill('MSFT')
    await tickerInput(page).press('Escape')
    await page.getByRole('button', { name: 'Load' }).click()

    await expect(page.getByRole('button', { name: 'Loading…' })).toBeDisabled()
    await expect(tickerInput(page)).toBeDisabled()
  })

  test('a symbol absent from every provider degrades every panel to its empty/error state', async ({
    page,
  }) => {
    await page.goto('/')
    await waitForPanelsLoaded(page)

    await loadTicker(page, MOCK_NOT_FOUND_SYMBOL)

    // Price/overview: fetchLatestPrice/fetchOverview resolve to null for an unrecognized
    // ticker -> the route 404s -> Overview shows an alert, not a crash.
    await expect(page.getByRole('alert').first()).toBeVisible()
    // Statements/filings: lookupCik resolves to null -> "unsupported symbol" is a clean
    // 404, distinct from a transport failure. Both panels render the same substring in
    // their own alert, so scope to `.first()`.
    await expect(page.getByText(/was not found in SEC EDGAR/).first()).toBeVisible()
  })
})
