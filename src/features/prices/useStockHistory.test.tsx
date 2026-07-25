import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useStockHistory } from './useStockHistory'
import { getHistory } from './api'
import type { HistoryPoint } from './api'
import { makeCandle } from './fixtures'
import { ApiRequestError } from '@/lib/http'

vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getHistory: vi.fn(),
}))

const mockGetHistory = vi.mocked(getHistory)

const points: HistoryPoint[] = [makeCandle('2024-01-01', 180), makeCandle('2024-01-02', 182)]

beforeEach(() => {
  vi.clearAllMocks()
  mockGetHistory.mockResolvedValue(points)
})

describe('useStockHistory', () => {
  it('starts loading, then resolves with the history for the default ticker', async () => {
    const { result } = renderHook(() => useStockHistory('1M', 'AAPL'))

    expect(result.current.loading).toBe(true)
    expect(result.current.history).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.history).toEqual(points)
    expect(result.current.error).toBeNull()
    expect(mockGetHistory).toHaveBeenCalledWith('AAPL', '1M')
  })

  it('re-enters loading and hides the previous series when the ticker changes', async () => {
    const { result } = renderHook(() => useStockHistory('1M', 'AAPL'))
    await waitFor(() => expect(result.current.loading).toBe(false))

    act(() => result.current.load('MSFT'))

    // Derived loading flips synchronously, so a stale series is never shown under the
    // new ticker's label.
    expect(result.current.loading).toBe(true)
    expect(result.current.history).toBeNull()
    expect(result.current.ticker).toBe('MSFT')

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(mockGetHistory).toHaveBeenLastCalledWith('MSFT', '1M')
  })

  it('refetches when the same ticker is loaded again (retry)', async () => {
    const { result } = renderHook(() => useStockHistory('1M', 'AAPL'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(mockGetHistory).toHaveBeenCalledTimes(1)

    act(() => result.current.load('AAPL'))
    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(mockGetHistory).toHaveBeenCalledTimes(2)
  })

  it('refetches on a new period but ignores re-selecting the current one', async () => {
    const { result } = renderHook(() => useStockHistory('1M', 'AAPL'))
    await waitFor(() => expect(result.current.loading).toBe(false))

    act(() => result.current.selectPeriod('1Y'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.period).toBe('1Y')
    expect(mockGetHistory).toHaveBeenLastCalledWith('AAPL', '1Y')
    expect(mockGetHistory).toHaveBeenCalledTimes(2)

    // Selecting the period that's already active must not trigger another request.
    act(() => result.current.selectPeriod('1Y'))
    expect(result.current.loading).toBe(false)
    expect(mockGetHistory).toHaveBeenCalledTimes(2)
  })

  it('surfaces the backend message and clears it on a successful retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetHistory.mockRejectedValueOnce(new ApiRequestError(404, "No data found for 'NOPE'."))

    const { result } = renderHook(() => useStockHistory('1M', 'NOPE'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe("No data found for 'NOPE'.")
    expect(result.current.history).toBeNull()

    act(() => result.current.load('AAPL'))
    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.error).toBeNull()
    expect(result.current.history).toEqual(points)
  })
})
