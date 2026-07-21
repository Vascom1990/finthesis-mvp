import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useDividends } from './useDividends'
import { getDividends } from './api'

// Mock only the network call; keep the real toErrorMessage/NoDataError.
vi.mock('./api', async importActual => ({
  ...(await importActual()),
  getDividends: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useDividends', () => {
  it('starts in loading, then resolves with the dividends', async () => {
    const payload = { symbol: 'AAPL', dividends: [{ ex_date: '2023-02-10', amount: 0.23 }] }
    getDividends.mockResolvedValue(payload)

    const { result } = renderHook(() => useDividends('AAPL'))

    expect(result.current.loading).toBe(true)
    expect(result.current.dividends).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.dividends).toEqual(payload)
    expect(result.current.error).toBeNull()
  })

  it('re-enters loading and hides stale data when the symbol changes', async () => {
    getDividends.mockImplementation(symbol => Promise.resolve({ symbol, dividends: [] }))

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
    getDividends.mockRejectedValue({ response: { data: { detail: 'Boom' } } })

    const { result } = renderHook(() => useDividends('AAPL'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('Boom')
    expect(result.current.dividends).toBeNull()
  })
})
