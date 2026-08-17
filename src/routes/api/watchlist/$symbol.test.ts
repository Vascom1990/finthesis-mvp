// Route tests derived from spec.md P1 AC6 and the "DELETE targets a symbol not in the
// list" edge case. Persistence is mocked — its real behaviour is covered against PGlite
// in src/server/watchlist.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { removeFromWatchlist } from '@/server/watchlist'
import { deleteWatchlist } from './$symbol'

vi.mock('@/server/watchlist', () => ({
  removeFromWatchlist: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

describe('DELETE /api/watchlist/{symbol}', () => {
  beforeEach(() => {
    vi.mocked(removeFromWatchlist).mockReset().mockResolvedValue([])
  })

  it('removes the symbol and returns the updated list (AC6)', async () => {
    vi.mocked(removeFromWatchlist).mockResolvedValue(['AAPL'])

    const response = await deleteWatchlist('MSFT')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbols: ['AAPL'] })
    expect(removeFromWatchlist).toHaveBeenCalledWith(expect.anything(), 'MSFT')
  })

  it('normalizes the symbol before removing it (AC6)', async () => {
    vi.mocked(removeFromWatchlist).mockResolvedValue([])

    await deleteWatchlist('  msft  ')

    expect(removeFromWatchlist).toHaveBeenCalledWith(expect.anything(), 'MSFT')
  })

  it('removing an absent symbol is a no-op returning 200 and the unchanged list (AC6)', async () => {
    vi.mocked(removeFromWatchlist).mockResolvedValue(['AAPL', 'MSFT'])

    const response = await deleteWatchlist('NFLX')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbols: ['AAPL', 'MSFT'] })
  })
})
