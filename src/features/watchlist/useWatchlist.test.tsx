// Derived from spec.md AC7/AC8/AC9 (the hook half — the sidebar's rendering is covered in
// WatchlistSidebar.test.tsx) and the "watchlist API unreachable" edge case.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useWatchlist } from './useWatchlist'
import { addWatchlist, getWatchlist, removeWatchlist } from './api'
import { ApiRequestError } from '@/lib/http'

// Mock only the network calls; keep the real toErrorMessage mapping.
vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getWatchlist: vi.fn(),
  addWatchlist: vi.fn(),
  removeWatchlist: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getWatchlist).mockResolvedValue({ symbols: [] })
  vi.mocked(addWatchlist).mockResolvedValue({ symbols: [] })
  vi.mocked(removeWatchlist).mockResolvedValue({ symbols: [] })
})

describe('useWatchlist', () => {
  it('loads the symbols on mount and flips loaded once settled (AC7)', async () => {
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['MSFT', 'AAPL'] })

    const { result } = renderHook(() => useWatchlist())

    expect(result.current.loaded).toBe(false)
    expect(result.current.loading).toBe(true)

    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.symbols).toEqual(['MSFT', 'AAPL'])
    expect(result.current.loading).toBe(false)
    expect(result.current.loadError).toBeNull()
  })

  it('add sets the symbols from the response (AC8)', async () => {
    const { result } = renderHook(() => useWatchlist())
    await waitFor(() => expect(result.current.loaded).toBe(true))

    vi.mocked(addWatchlist).mockResolvedValue({ symbols: ['AAPL'] })
    await act(async () => {
      await result.current.add('AAPL')
    })

    expect(addWatchlist).toHaveBeenCalledWith('AAPL')
    expect(result.current.symbols).toEqual(['AAPL'])
    expect(result.current.loadError).toBeNull()
  })

  it('remove sets the symbols from the response (AC9)', async () => {
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['MSFT', 'AAPL'] })
    const { result } = renderHook(() => useWatchlist())
    await waitFor(() => expect(result.current.loaded).toBe(true))

    vi.mocked(removeWatchlist).mockResolvedValue({ symbols: ['MSFT'] })
    await act(async () => {
      await result.current.remove('AAPL')
    })

    expect(removeWatchlist).toHaveBeenCalledWith('AAPL')
    expect(result.current.symbols).toEqual(['MSFT'])
  })

  it('surfaces an error when the watchlist cannot be loaded (edge case)', async () => {
    vi.mocked(getWatchlist).mockRejectedValue(new ApiRequestError('Internal server error'))

    const { result } = renderHook(() => useWatchlist())

    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.loadError).toBe('Internal server error')
    expect(result.current.symbols).toEqual([])
  })

  it('rejects with the backend detail when an add fails, without setting loadError (88-1)', async () => {
    const { result } = renderHook(() => useWatchlist())
    await waitFor(() => expect(result.current.loaded).toBe(true))

    vi.mocked(addWatchlist).mockRejectedValue(
      new ApiRequestError('The watchlist is limited to 50 symbols'),
    )
    await act(async () => {
      await expect(result.current.add('MSFT')).rejects.toThrow(
        'The watchlist is limited to 50 symbols',
      )
    })

    // A mutation failure must not take over the whole panel the way a failed initial
    // load does — see docs/bug-patterns.md #1.
    expect(result.current.loadError).toBeNull()
  })

  it('leaves the list unchanged when an add fails (AC4 nothing persisted)', async () => {
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['AAPL'] })
    const { result } = renderHook(() => useWatchlist())
    await waitFor(() => expect(result.current.loaded).toBe(true))

    vi.mocked(addWatchlist).mockRejectedValue(new ApiRequestError('Symbol must not be empty'))
    await act(async () => {
      await expect(result.current.add('   ')).rejects.toThrow()
    })

    expect(result.current.symbols).toEqual(['AAPL'])
  })
})
