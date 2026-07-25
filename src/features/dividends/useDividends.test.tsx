import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useDividends } from './useDividends'
import { getDividends } from './api'
import type { DividendsResponse } from './api'
import { ApiRequestError } from '@/lib/http'

// Mock only the network call; keep the real toErrorMessage/NoDataError.
vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getDividends: vi.fn(),
}))

// The tests below build minimal payloads on purpose, so each is cast to DividendsResponse
// rather than spelled out in full — the hook only passes the value through.
const mockGetDividends = vi.mocked(getDividends)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useDividends', () => {
  it('starts in loading, then resolves with the dividends', async () => {
    const payload = { symbol: 'AAPL', dividends: [{ ex_date: '2023-02-10', amount: 0.23 }] }
    mockGetDividends.mockResolvedValue(payload as DividendsResponse)

    const { result } = renderHook(() => useDividends('AAPL'))

    expect(result.current.loading).toBe(true)
    expect(result.current.dividends).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.dividends).toEqual(payload)
    expect(result.current.error).toBeNull()
  })

  it('re-enters loading and hides stale data when the symbol changes', async () => {
    mockGetDividends.mockImplementation((symbol: string) =>
      Promise.resolve({ symbol, dividends: [] } as DividendsResponse),
    )

    const { result, rerender } = renderHook(({ symbol }) => useDividends(symbol), {
      initialProps: { symbol: 'AAPL' },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.dividends).toEqual({ symbol: 'AAPL', dividends: [] })

    rerender({ symbol: 'MSFT' })

    expect(result.current.loading).toBe(true)
    expect(result.current.dividends).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.dividends).toEqual({ symbol: 'MSFT', dividends: [] })
  })

  it('reports the backend message on error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetDividends.mockRejectedValue(new ApiRequestError(500, 'Boom'))

    const { result } = renderHook(() => useDividends('AAPL'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('Boom')
    expect(result.current.dividends).toBeNull()
  })
})
