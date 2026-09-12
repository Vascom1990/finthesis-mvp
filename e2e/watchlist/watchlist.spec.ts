// spec: specs/core-flows.plan.md
// seed: e2e/watchlist.spec.ts

import { test, expect, type APIRequestContext } from '@playwright/test'
import { loadTicker, waitForPanelsLoaded } from '../helpers'

// The watchlist is real persisted state in a shared table — there is no per-user list. So
// this file runs serially, captures the watchlist it started with, and restores it
// afterwards, asserting relative to that start state rather than on absolute contents.
test.describe.configure({ mode: 'serial' })

async function listSymbols(request: APIRequestContext): Promise<string[]> {
  const response = await request.get('/api/watchlist')
  expect(response.status()).toBe(200)
  return (await response.json()).symbols
}

async function setWatchlist(request: APIRequestContext, symbols: string[]) {
  for (const symbol of await listSymbols(request)) {
    await request.delete(`/api/watchlist/${encodeURIComponent(symbol)}`)
  }
  for (const symbol of symbols) {
    await request.post('/api/watchlist', { data: { symbol } })
  }
}

let startingSymbols: string[] = []

test.beforeAll(async ({ request }) => {
  startingSymbols = await listSymbols(request)
})

test.afterAll(async ({ request }) => {
  await setWatchlist(request, startingSymbols)
})

test.describe('Watchlist', () => {
  test('Add a ticker to the watchlist and select it', async ({ page, request }) => {
    // 1. Navigate to "/" with the default watchlist (AAPL, GOOG)
    await setWatchlist(request, ['AAPL', 'GOOG'])
    await page.goto('/')
    await waitForPanelsLoaded(page)
    await expect(page.getByRole('button', { name: 'AAPL', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'GOOG', exact: true })).toBeVisible()

    // 2. Type a new valid mock symbol into the "Add a symbol" textbox and click "Add"
    const addInput = page.getByRole('textbox', { name: 'Add a symbol' })
    await addInput.fill('MSFT')
    await page.getByRole('button', { name: 'Add', exact: true }).click()

    await expect(page.getByRole('button', { name: 'MSFT', exact: true })).toBeVisible()
    await expect(addInput).toHaveValue('')

    // 3. Click the newly added ticker's button in the sidebar watchlist
    await page.getByRole('button', { name: 'MSFT', exact: true }).click()
    await waitForPanelsLoaded(page)

    await expect(page.getByRole('heading', { name: /Microsoft/ })).toBeVisible()
    await expect(page.getByText(/^Stock: MSFT —/)).toBeVisible()
    const tickerInput = page.getByRole('combobox', { name: 'Ticker symbol' })
    await expect(tickerInput).toHaveValue('MSFT')
    await expect(
      page.getByRole('button', { name: 'Remove MSFT from the watchlist' }),
    ).toHaveAttribute('aria-pressed', 'true')
  })

  test('Remove a ticker from the watchlist', async ({ page, request }) => {
    // 1. Navigate to "/" with the default watchlist containing AAPL and GOOG
    await setWatchlist(request, ['AAPL', 'GOOG'])
    await page.goto('/')
    await waitForPanelsLoaded(page)
    // Scoped to the sidebar's <ul> so the "Remove X" (×) buttons here aren't confused
    // with the star toggle's "Remove X from the watchlist" button, whose accessible name
    // also starts with "Remove X".
    const sidebarList = page.getByRole('list')
    await expect(
      sidebarList.getByRole('button', { name: 'Remove AAPL', exact: true }),
    ).toBeVisible()
    await expect(
      sidebarList.getByRole('button', { name: 'Remove GOOG', exact: true }),
    ).toBeVisible()

    // 2. Click the "Remove GOOG" (×) button in the sidebar watchlist
    await sidebarList.getByRole('button', { name: 'Remove GOOG', exact: true }).click()
    await expect(page.getByRole('button', { name: 'GOOG', exact: true })).toHaveCount(0)
    await expect(sidebarList.getByRole('button', { name: 'Remove GOOG', exact: true })).toHaveCount(
      0,
    )

    // 3. Observe the main panel falls back sensibly
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()

    // 4. Click the star/watchlist toggle button while AAPL is loaded, to remove it via the toggle
    await page.getByRole('button', { name: 'Remove AAPL from the watchlist' }).click()
    await expect(page.getByRole('button', { name: 'AAPL', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Add AAPL to the watchlist' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  test('Watchlist changes persist across a page reload', async ({ page, request }) => {
    // 1. Navigate to "/", add a new symbol, remove an existing default symbol
    await setWatchlist(request, ['AAPL', 'GOOG'])
    await page.goto('/')
    await waitForPanelsLoaded(page)

    await page.getByRole('textbox', { name: 'Add a symbol' }).fill('MSFT')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.getByRole('button', { name: 'MSFT', exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Remove GOOG' }).click()
    await expect(page.getByRole('button', { name: 'GOOG', exact: true })).toHaveCount(0)

    await expect(page.getByRole('button', { name: 'AAPL', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'MSFT', exact: true })).toBeVisible()

    // 2. Reload the page (full navigation/refresh)
    await page.reload()
    await waitForPanelsLoaded(page)

    await expect(page.getByRole('button', { name: 'AAPL', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'MSFT', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'GOOG', exact: true })).toHaveCount(0)
  })

  test('Adding a duplicate or invalid symbol to the watchlist is handled gracefully', async ({
    page,
    request,
  }) => {
    // 1. Type an already-present symbol into the "Add a symbol" textbox, then click "Add"
    await setWatchlist(request, ['AAPL', 'GOOG'])
    await page.goto('/')
    await waitForPanelsLoaded(page)

    const addInput = page.getByRole('textbox', { name: 'Add a symbol' })
    await addInput.fill('AAPL')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.getByRole('button', { name: 'AAPL', exact: true })).toHaveCount(1)

    // 2. Type an empty value (just whitespace) into the "Add a symbol" textbox and click "Add"
    const beforeCount = await page.getByRole('listitem').count()
    await addInput.fill('   ')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.getByRole('listitem')).toHaveCount(beforeCount)

    // 3. Type a clearly invalid/unknown symbol and click "Add" — no unhandled crash occurs
    let dialogAppeared = false
    page.on('dialog', () => {
      dialogAppeared = true
    })
    await addInput.fill('###')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await waitForPanelsLoaded(page)
    expect(dialogAppeared).toBe(false)
  })

  test('the star beside the search tracks the shown symbol without retyping it', async ({
    page,
    request,
  }) => {
    await setWatchlist(request, ['AAPL'])
    await page.goto('/')
    await waitForPanelsLoaded(page)

    // Find a symbol through search, then track it from the search bar itself.
    await loadTicker(page, 'MSFT')
    await page.getByRole('button', { name: 'Add MSFT to the watchlist' }).click()

    await expect(page.getByRole('button', { name: 'MSFT', exact: true })).toBeVisible()
    // The control flips to its tracked state rather than offering to add it again.
    const star = page.getByRole('button', { name: 'Remove MSFT from the watchlist' })
    await expect(star).toHaveAttribute('aria-pressed', 'true')

    await page.reload()
    await expect(page.getByRole('button', { name: 'MSFT', exact: true })).toBeVisible()
  })

  test('an empty watchlist falls back to AAPL, and its first symbol wins otherwise', async ({
    page,
    request,
  }) => {
    await setWatchlist(request, [])
    await page.goto('/')
    await waitForPanelsLoaded(page)

    await expect(page.getByText(/no symbols tracked yet/i)).toBeVisible()
    await expect(page.getByText(/^Stock: AAPL —/)).toBeVisible()

    // With a non-empty list the first (oldest) symbol becomes the active ticker instead.
    await setWatchlist(request, ['MSFT', 'AAPL'])
    await page.goto('/')
    await waitForPanelsLoaded(page)

    await expect(page.getByText(/^Stock: MSFT —/)).toBeVisible()
  })
})
