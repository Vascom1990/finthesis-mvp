// Asserts each function hits the right endpoint with the right verb and body.
// The HTTP helpers are mocked — their non-2xx mapping is covered in src/lib/http.test.ts.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { deleteJson, getJson, postJson } from '@/lib/http'
import { addWatchlist, getWatchlist, removeWatchlist } from './api'

vi.mock('@/lib/http', () => ({
  getJson: vi.fn(),
  postJson: vi.fn(),
  deleteJson: vi.fn(),
}))

beforeEach(() => {
  vi.mocked(getJson).mockReset().mockResolvedValue({ symbols: [] })
  vi.mocked(postJson).mockReset().mockResolvedValue({ symbols: [] })
  vi.mocked(deleteJson).mockReset().mockResolvedValue({ symbols: [] })
})

describe('watchlist api', () => {
  it('getWatchlist GETs /api/watchlist and returns the symbols', async () => {
    vi.mocked(getJson).mockResolvedValue({ symbols: ['MSFT', 'AAPL'] })

    await expect(getWatchlist()).resolves.toEqual({ symbols: ['MSFT', 'AAPL'] })
    expect(getJson).toHaveBeenCalledWith('/api/watchlist')
  })

  it('addWatchlist POSTs the symbol and returns the updated list', async () => {
    vi.mocked(postJson).mockResolvedValue({ symbols: ['AAPL'] })

    await expect(addWatchlist('AAPL')).resolves.toEqual({ symbols: ['AAPL'] })
    expect(postJson).toHaveBeenCalledWith('/api/watchlist', { symbol: 'AAPL' })
  })

  it('removeWatchlist DELETEs the symbol path and returns the updated list', async () => {
    vi.mocked(deleteJson).mockResolvedValue({ symbols: ['MSFT'] })

    await expect(removeWatchlist('AAPL')).resolves.toEqual({ symbols: ['MSFT'] })
    expect(deleteJson).toHaveBeenCalledWith('/api/watchlist/AAPL')
  })

  it('removeWatchlist encodes a symbol that is not URL-safe', async () => {
    // Symbols are accepted as free text (context.md D4), so one may contain a space or
    // slash — an unencoded segment would hit the wrong path.
    await removeWatchlist('BRK B')

    expect(deleteJson).toHaveBeenCalledWith('/api/watchlist/BRK%20B')
  })
})
