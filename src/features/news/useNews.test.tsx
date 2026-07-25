import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useNews } from './useNews'
import { getNews } from './api'
import type { NewsResponse } from './api'
import { ApiRequestError } from '@/lib/http'

// Mock only the network call; keep the real toErrorMessage/NoDataError.
vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getNews: vi.fn(),
}))

const mockGetNews = vi.mocked(getNews)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useNews', () => {
  it('starts in loading, then resolves with the news', async () => {
    const payload = {
      symbol: 'AAPL',
      news: [
        { headline: 'H', source: 'Reuters', url: 'https://n/a', datetime: '2024-08-02T12:00:00Z' },
      ],
    }
    mockGetNews.mockResolvedValue(payload as NewsResponse)

    const { result } = renderHook(() => useNews('AAPL'))

    expect(result.current.loading).toBe(true)
    expect(result.current.news).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.news).toEqual(payload)
    expect(result.current.error).toBeNull()
  })

  it('re-enters loading and hides stale data when the symbol changes', async () => {
    mockGetNews.mockImplementation((symbol: string) =>
      Promise.resolve({ symbol, news: [] } as NewsResponse),
    )

    const { result, rerender } = renderHook(({ symbol }) => useNews(symbol), {
      initialProps: { symbol: 'AAPL' },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.news).toEqual({ symbol: 'AAPL', news: [] })

    rerender({ symbol: 'MSFT' })

    expect(result.current.loading).toBe(true)
    expect(result.current.news).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.news).toEqual({ symbol: 'MSFT', news: [] })
  })

  it('reports the backend message on error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetNews.mockRejectedValue(new ApiRequestError(500, 'Boom'))

    const { result } = renderHook(() => useNews('AAPL'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('Boom')
    expect(result.current.news).toBeNull()
  })
})
