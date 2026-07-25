import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useFilings } from './useFilings'
import { getFilings } from './api'
import type { FilingsResponse } from './api'
import { ApiRequestError } from '@/lib/http'

// Mock only the network call; keep the real toErrorMessage/NoDataError.
vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getFilings: vi.fn(),
}))

// The tests below build minimal payloads on purpose, so each is cast to FilingsResponse
// rather than spelled out in full — the hook only passes the value through.
const mockGetFilings = vi.mocked(getFilings)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useFilings', () => {
  it('starts in loading, then resolves with the filings', async () => {
    const payload = { symbol: 'AAPL', cik: '0000320193', filings: [] }
    mockGetFilings.mockResolvedValue(payload as FilingsResponse)

    const { result } = renderHook(() => useFilings('AAPL'))

    expect(result.current.loading).toBe(true)
    expect(result.current.filings).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.filings).toEqual(payload)
    expect(result.current.error).toBeNull()
  })

  it('re-enters loading and hides stale data when the symbol changes', async () => {
    mockGetFilings.mockImplementation((symbol: string) =>
      Promise.resolve({ symbol, cik: '0', filings: [] }),
    )

    const { result, rerender } = renderHook(({ symbol }) => useFilings(symbol), {
      initialProps: { symbol: 'AAPL' },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.filings).toEqual({ symbol: 'AAPL', cik: '0', filings: [] })

    rerender({ symbol: 'MSFT' })

    expect(result.current.loading).toBe(true)
    expect(result.current.filings).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.filings).toEqual({ symbol: 'MSFT', cik: '0', filings: [] })
  })

  it('passes the forms filter and refetches when it changes', async () => {
    mockGetFilings.mockImplementation((symbol: string) =>
      Promise.resolve({ symbol, cik: '0', filings: [] }),
    )

    const { result, rerender } = renderHook(({ symbol, forms }) => useFilings(symbol, forms), {
      initialProps: { symbol: 'AAPL', forms: '' },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    // No filter selected → forms is passed through as undefined (no `forms` query param).
    expect(mockGetFilings).toHaveBeenLastCalledWith('AAPL', undefined)

    rerender({ symbol: 'AAPL', forms: '10-K,10-Q,8-K' })

    expect(result.current.loading).toBe(true) // filter change triggers a refetch
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(mockGetFilings).toHaveBeenLastCalledWith('AAPL', '10-K,10-Q,8-K')
  })

  it('reports the backend message when the symbol is unsupported', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetFilings.mockRejectedValue(
      new ApiRequestError(
        404,
        "SEC filings are available for US-listed symbols only; 'NESN.SW' was not found in SEC EDGAR.",
      ),
    )

    const { result } = renderHook(() => useFilings('NESN.SW'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toMatch(/US-listed symbols only/)
    expect(result.current.filings).toBeNull()
  })
})
