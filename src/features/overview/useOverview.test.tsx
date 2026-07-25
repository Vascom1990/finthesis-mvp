import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useOverview } from './useOverview'
import { getOverview } from './api'
import type { Overview } from './api'
import { ApiRequestError } from '@/lib/http'

// Mock only the network call; keep the real toErrorMessage/NoDataError.
vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getOverview: vi.fn(),
}))

// The tests below build minimal payloads on purpose, so each is cast to Overview
// rather than spelled out in full — the hook only passes the value through.
const mockGetOverview = vi.mocked(getOverview)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useOverview', () => {
  it('starts in loading, then resolves with the overview', async () => {
    mockGetOverview.mockResolvedValue({ symbol: 'AAPL', name: 'Apple Inc.' } as Overview)

    const { result } = renderHook(() => useOverview('AAPL'))

    // Derived loading: true until the fetched result matches the requested symbol.
    expect(result.current.loading).toBe(true)
    expect(result.current.overview).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.overview).toEqual({ symbol: 'AAPL', name: 'Apple Inc.' })
    expect(result.current.error).toBeNull()
  })

  it('re-enters loading and hides stale data when the symbol changes', async () => {
    mockGetOverview.mockImplementation((symbol: string) =>
      Promise.resolve({ symbol, name: symbol } as Overview),
    )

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
    mockGetOverview.mockRejectedValue(new ApiRequestError(404, "No data found for 'NOPE'."))

    const { result } = renderHook(() => useOverview('NOPE'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe("No data found for 'NOPE'.")
    expect(result.current.overview).toBeNull()
  })
})
