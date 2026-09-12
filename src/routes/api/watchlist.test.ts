// Route tests derived from spec.md P1 ACs 1-5. The data module and db are mocked
// (its own persistence behaviour is covered in src/server/watchlist.test.ts against
// real PGlite) so these assert the route's contract: status codes, normalization,
// the soft cap, and that a rejected add persists nothing.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addToWatchlist, countWatchlist, listWatchlist } from '@/server/watchlist'
import { getWatchlist, postWatchlist } from './watchlist'

vi.mock('@/server/watchlist', () => ({
  listWatchlist: vi.fn(),
  addToWatchlist: vi.fn(),
  countWatchlist: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

describe('GET/POST /api/watchlist', () => {
  beforeEach(() => {
    vi.mocked(listWatchlist).mockReset().mockResolvedValue([])
    vi.mocked(addToWatchlist).mockReset().mockResolvedValue([])
    vi.mocked(countWatchlist).mockReset().mockResolvedValue(0)
  })

  it('GET returns the tracked symbols in insertion order (AC1)', async () => {
    vi.mocked(listWatchlist).mockResolvedValue(['MSFT', 'AAPL'])

    const response = await getWatchlist()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbols: ['MSFT', 'AAPL'] })
  })

  it('GET returns an empty list rather than a 404 when nothing is tracked (AC1)', async () => {
    const response = await getWatchlist()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbols: [] })
  })

  it('POST normalizes the symbol, persists it and returns the updated list (AC2)', async () => {
    vi.mocked(addToWatchlist).mockResolvedValue(['AAPL'])

    const response = await postWatchlist({ symbol: '  aapl  ' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbols: ['AAPL'] })
    expect(addToWatchlist).toHaveBeenCalledWith(expect.anything(), 'AAPL')
  })

  it('POST of an already-tracked symbol returns the unchanged list (AC3)', async () => {
    vi.mocked(listWatchlist).mockResolvedValue(['AAPL'])
    vi.mocked(addToWatchlist).mockResolvedValue(['AAPL'])

    const response = await postWatchlist({ symbol: 'AAPL' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbols: ['AAPL'] })
  })

  it('POST rejects an empty/whitespace symbol with 422 and persists nothing (AC4)', async () => {
    const response = await postWatchlist({ symbol: '   ' })

    expect(response.status).toBe(422)
    expect((await response.json()).detail).toBe('Symbol must not be empty')
    expect(addToWatchlist).not.toHaveBeenCalled()
  })

  it('POST rejects a symbol longer than 32 characters with 422 and persists nothing (AC4)', async () => {
    const response = await postWatchlist({ symbol: 'A'.repeat(33) })

    expect(response.status).toBe(422)
    expect((await response.json()).detail).toBe('Symbol must be at most 32 characters')
    expect(addToWatchlist).not.toHaveBeenCalled()
  })

  it('POST accepts a symbol of exactly 32 characters (AC4 boundary)', async () => {
    // The limit is "longer than 32", so 32 itself must pass — without this, widening the
    // check to `>= 32` would go unnoticed, and 32 is the `symbol` column's width.
    const symbol = 'A'.repeat(32)
    vi.mocked(addToWatchlist).mockResolvedValue([symbol])

    const response = await postWatchlist({ symbol })

    expect(response.status).toBe(200)
    expect(addToWatchlist).toHaveBeenCalledWith(expect.anything(), symbol)
  })

  // 88-5: symbols are stored free text and later interpolated, unencoded, into other
  // features' path templates (e.g. `/api/price/$ticker`), so a symbol with a route-
  // breaking character like `/` must never persist.
  it.each(['BRK.B', 'BTC-USD', '^GSPC', 'EURUSD=X'])(
    'POST accepts a valid free-text symbol %s (88-5)',
    async (symbol) => {
      vi.mocked(addToWatchlist).mockResolvedValue([symbol])

      const response = await postWatchlist({ symbol })

      expect(response.status).toBe(200)
      expect(addToWatchlist).toHaveBeenCalledWith(expect.anything(), symbol)
    },
  )

  it.each(['A/B', 'A B'])(
    'POST rejects a symbol with route-breaking characters with 422 and persists nothing (88-5): %s',
    async (symbol) => {
      const response = await postWatchlist({ symbol })

      expect(response.status).toBe(422)
      expect(addToWatchlist).not.toHaveBeenCalled()
    },
  )

  it('POST rejects a missing symbol field with 422 and persists nothing (AC4)', async () => {
    const response = await postWatchlist(null)

    expect(response.status).toBe(422)
    expect((await response.json()).detail).toBe('A "symbol" string is required')
    expect(addToWatchlist).not.toHaveBeenCalled()
  })

  it('POST rejects a new symbol once the watchlist holds 50 entries (AC5)', async () => {
    vi.mocked(countWatchlist).mockResolvedValue(50)
    vi.mocked(listWatchlist).mockResolvedValue(['AAPL'])

    const response = await postWatchlist({ symbol: 'MSFT' })

    expect(response.status).toBe(422)
    expect((await response.json()).detail).toBe('The watchlist is limited to 50 symbols')
    expect(addToWatchlist).not.toHaveBeenCalled()
  })

  it('POST of an already-tracked symbol still succeeds at the cap (AC5 rejects growth only)', async () => {
    vi.mocked(countWatchlist).mockResolvedValue(50)
    vi.mocked(listWatchlist).mockResolvedValue(['AAPL'])
    vi.mocked(addToWatchlist).mockResolvedValue(['AAPL'])

    const response = await postWatchlist({ symbol: 'aapl' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbols: ['AAPL'] })
    expect(addToWatchlist).toHaveBeenCalledWith(expect.anything(), 'AAPL')
  })
})
