// Ports frontend/src/App.test.tsx's smoke test for the moved dashboard (tasks.md T24).
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Home } from './-Home'

// Mock only the network calls so mounting the dashboard doesn't hit the wire. Each
// feature owns its api module, so they're stubbed one by one; importActual keeps
// everything else in those modules real, so these stubs can't drift from the code they
// stand for. Every request stays pending, holding the app in its initial (loading)
// render. The stubs are inlined rather than sharing a helper: vi.mock factories are
// hoisted above any top-level declaration, so a shared const would not yet be
// initialised.
vi.mock('@/features/prices/api', async (importActual) => ({
  ...(await importActual()),
  getHistory: () => new Promise(() => {}),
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
})
