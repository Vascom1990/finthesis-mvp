import { test, expect, type APIRequestContext } from '@playwright/test'
import { loadTicker, waitForPanelsLoaded } from './helpers'

// Runs against MOCK_PROVIDERS=true (see e2e/README.md), but the watchlist is *real*
// persisted state in a shared table — there is no per-user list. So this file:
//   - runs serially, never two of these tests at once;
//   - captures the watchlist it started with and restores it afterwards;
//   - asserts relative to that start state, never on absolute contents.
// Persistence across a reload and selection driving the panels are the two things jsdom
// cannot prove (it has no layout engine and never re-navigates), which is why they live
// here rather than in a component test.
test.describe.configure({ mode: 'serial' })

// Not a real ticker: the mock providers return empty panels for it, which is exactly the
// documented behaviour for an unknown symbol and keeps it distinguishable from fixtures.
const TEST_SYMBOL = 'E2EWATCH'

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

test.describe('watchlist', () => {
  test('a symbol added from the sidebar persists across a reload', async ({ page, request }) => {
    await setWatchlist(request, [])
    await page.goto('/')

    await page.getByLabel('Add a symbol').fill(TEST_SYMBOL)
    // Exact: Playwright matches accessible names by substring, and the search's star
    // toggle is labelled "Add <symbol> to the watchlist".
    await page.getByRole('button', { name: 'Add', exact: true }).click()

    const row = page.getByRole('button', { name: TEST_SYMBOL, exact: true })
    await expect(row).toBeVisible()

    // The point of the feature: it is in Postgres, not component state.
    await page.reload()
    await expect(page.getByRole('button', { name: TEST_SYMBOL, exact: true })).toBeVisible()
  })

  test('selecting a symbol loads it into the dashboard panels', async ({ page, request }) => {
    // AAPL first so the default resolver picks it, making the switch to MSFT observable.
    await setWatchlist(request, ['AAPL', 'MSFT'])
    await page.goto('/')
    await waitForPanelsLoaded(page)
    await expect(page.getByRole('heading', { name: 'Apple Inc.' })).toBeVisible()

    // AC10 names all six panels, but Statements and Dividends render no symbol-bearing
    // markup to assert on, and this suite asserts structure rather than values. What each
    // panel *does* expose is its own request, so record them across the selection.
    const requested = new Set<string>()
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.startsWith('/api/')) requested.add(pathname)
    })

    await page.getByRole('button', { name: 'MSFT', exact: true }).click()
    await waitForPanelsLoaded(page)

    // Every panel follows the selection, not just the one that was clicked.
    await expect(page.getByRole('heading', { name: 'Microsoft Corporation' })).toBeVisible()
    await expect(page.getByText(/^Stock: MSFT —/)).toBeVisible()
    for (const feature of ['overview', 'history', 'statements', 'dividends', 'filings', 'news']) {
      expect([...requested]).toContain(`/api/${feature}/MSFT`)
    }
    // ...and the sidebar marks the row the dashboard is showing.
    await expect(page.getByRole('button', { name: 'MSFT', exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    )
  })

  test('a removed symbol stays gone after a reload', async ({ page, request }) => {
    await setWatchlist(request, ['AAPL', TEST_SYMBOL])
    await page.goto('/')
    await expect(page.getByRole('button', { name: TEST_SYMBOL, exact: true })).toBeVisible()

    await page.getByRole('button', { name: `Remove ${TEST_SYMBOL}` }).click()
    await expect(page.getByRole('button', { name: TEST_SYMBOL, exact: true })).toHaveCount(0)

    await page.reload()
    await expect(page.getByRole('button', { name: TEST_SYMBOL, exact: true })).toHaveCount(0)
    // The symbol that was not removed is still there — the delete was targeted.
    await expect(page.getByRole('button', { name: 'AAPL', exact: true })).toBeVisible()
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
