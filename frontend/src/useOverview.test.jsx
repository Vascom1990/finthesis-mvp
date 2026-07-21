import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useOverview } from './useOverview'
import { getOverview } from './api'

// Mock only the network call; keep the real toErrorMessage/NoDataError.
vi.mock('./api', async importActual => ({
  ...(await importActual()),
  getOverview: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useOverview', () => {
  it('starts in loading, then resolves with the overview', async () => {
    getOverview.mockResolvedValue({ symbol: 'AAPL', name: 'Apple Inc.' })

    const { result } = renderHook(() => useOverview('AAPL'))

    // Derived loading: true until the fetched result matches the requested symbol.
    expect(result.current.loading).toBe(true)
    expect(result.current.overview).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.overview).toEqual({ symbol: 'AAPL', name: 'Apple Inc.' })
    expect(result.current.error).toBeNull()
  })

  it('re-enters loading and hides stale data when the symbol changes', async () => {
    getOverview.mockImplementation(symbol => Promise.resolve({ symbol, name: symbol }))

    const { result, rerender } = renderHook(({ symbol }) => useOverview(symbol), {
      initialProps: { symbol: 'AAPL' },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.overview).toEqual({ symbol: 'AAPL', name: 'AAPL' })

    rerender({ symbol: 'MSFT' })

    // Immediately loading again, and the previous symbol's data is hidden.
    expect(result.current.loading).toBe(true)
    expect(result.current.overview).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.overview).toEqual({ symbol: 'MSFT', name: 'MSFT' })
  })

  it('reports a friendly error when the fetch rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getOverview.mockRejectedValue({ response: { data: { detail: "No data found for 'NOPE'." } } })

    const { result } = renderHook(() => useOverview('NOPE'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe("No data found for 'NOPE'.")
    expect(result.current.overview).toBeNull()
  })
})
