// Ports frontend/src/App.test.tsx's smoke test for the moved dashboard (tasks.md T24).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Home } from './-Home'
import { getHistory } from '@/features/prices/api'

// Mock only the network calls so mounting the dashboard doesn't hit the wire. Each
// feature owns its api module, so they're stubbed one by one; importActual keeps
// everything else in those modules real, so these stubs can't drift from the code they
// stand for. `getHistory` is a `vi.fn()` (rather than an inline stub like the others)
// so the 88-3 regression test below can control and count its calls; every other panel
// stays a plain always-pending stub since nothing else needs that.
vi.mock('@/features/prices/api', async (importActual) => ({
  ...(await importActual()),
  getHistory: vi.fn(),
}))
vi.mock('@/features/search/api', async (importActual) => ({
  ...(await importActual()),
  searchSymbols: () => Promise.resolve([]),
}))
vi.mock('@/features/overview/api', async (importActual) => ({
  ...(await importActual()),
  getOverview: () => new Promise(() => {}),
}))
vi.mock('@/features/statements/api', async (importActual) => ({
  ...(await importActual()),
  getStatements: () => new Promise(() => {}),
}))
vi.mock('@/features/dividends/api', async (importActual) => ({
  ...(await importActual()),
  getDividends: () => new Promise(() => {}),
}))
vi.mock('@/features/filings/api', async (importActual) => ({
  ...(await importActual()),
  getFilings: () => new Promise(() => {}),
  getFilingSentiment: () => new Promise(() => {}),
}))
vi.mock('@/features/news/api', async (importActual) => ({
  ...(await importActual()),
  getNews: () => new Promise(() => {}),
}))
// Unlike the panels above, this one resolves: the dashboard renders only once the active
// ticker resolves from the watchlist, and an empty list resolves it to the AAPL default.
vi.mock('@/features/watchlist/api', async (importActual) => ({
  ...(await importActual()),
  getWatchlist: () => Promise.resolve({ symbols: [] }),
}))

beforeEach(() => {
  vi.mocked(getHistory).mockReset()
  vi.mocked(getHistory).mockImplementation(() => new Promise(() => {}))
})

describe('/ dashboard route', () => {
  it('renders the title and the ticker search input', async () => {
    render(<Home />)

    expect(screen.getByRole('heading', { name: /finthesis mvp/i })).toBeInTheDocument()
    // The filings panel keeps its form <select> (a combobox) mounted during load, so query
    // the ticker input by its placeholder rather than by the now-ambiguous combobox role.
    // Awaited rather than synchronous: the dashboard mounts once the active ticker
    // resolves from the watchlist (design.md A1), which is a tick after the first render.
    expect(await screen.findByPlaceholderText(/enter a ticker/i)).toBeInTheDocument()
  })

  // 88-3: submitting the same symbol the dashboard is already showing must still refetch
  // (e.g. to retry after a transient failure). Before the fix, the search's onSubmit only
  // called `setSelectedTicker`, a plain setState React bails out of when the string is
  // unchanged — so resubmitting AAPL after AAPL silently did nothing.
  it('reloads the active ticker when it is resubmitted unchanged (88-3)', async () => {
    vi.mocked(getHistory).mockResolvedValue([
      { time: '2024-01-01', value: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ])

    render(<Home />)
    const input = await screen.findByPlaceholderText(/enter a ticker/i)
    await waitFor(() => expect(getHistory).toHaveBeenCalledTimes(1))
    expect(getHistory).toHaveBeenCalledWith('AAPL', expect.any(String))

    fireEvent.change(input, { target: { value: 'AAPL' } })
    fireEvent.click(screen.getByRole('button', { name: /load/i }))

    await waitFor(() => expect(getHistory).toHaveBeenCalledTimes(2))
  })
})
