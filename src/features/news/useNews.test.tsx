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

  // #79 / NEWS-12 — the query is part of the resource identity, not just a fetch argument.
  it('passes the query through to the api module', async () => {
    mockGetNews.mockResolvedValue({ symbol: 'AAPL', news: [] } as NewsResponse)

    renderHook(() => useNews('AAPL', { from: '2026-03-01', to: '2026-03-31', count: 50 }))

    await waitFor(() =>
      expect(mockGetNews).toHaveBeenCalledWith('AAPL', {
        from: '2026-03-01',
        to: '2026-03-31',
        count: 50,
      }),
    )
  })

  it('sends an empty query as undefined fields, keeping the cached feed', async () => {
    mockGetNews.mockResolvedValue({ symbol: 'AAPL', news: [] } as NewsResponse)

    renderHook(() => useNews('AAPL'))

    await waitFor(() =>
      expect(mockGetNews).toHaveBeenCalledWith('AAPL', {
        from: undefined,
        to: undefined,
        count: undefined,
      }),
    )
  })

  it('refetches when the query changes while the symbol stays put', async () => {
    mockGetNews.mockImplementation((symbol: string, query?: { count?: number }) =>
      Promise.resolve({
        symbol,
        news: Array.from({ length: query?.count ?? 0 }, (_, i) => ({
          headline: `h${i}`,
          source: 'R',
          url: `https://n/${i}`,
          datetime: '2026-03-15T12:00:00Z',
        })),
      } as NewsResponse),
    )

    const { result, rerender } = renderHook(({ count }) => useNews('AAPL', { count }), {
      initialProps: { count: 1 },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.news!.news).toHaveLength(1)

    rerender({ count: 3 })

    expect(result.current.loading).toBe(true)
    expect(result.current.news).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.news!.news).toHaveLength(3)
  })

  it('does not refetch when an equal query is passed as a new object', async () => {
    // The key is derived from the query's *values*, so a fresh object literal on every
    // render (which is what a parent component produces) must not loop.
    mockGetNews.mockResolvedValue({ symbol: 'AAPL', news: [] } as NewsResponse)

    const { rerender } = renderHook(() => useNews('AAPL', { from: '2026-03-01', to: '2026-03-31' }))
    await waitFor(() => expect(mockGetNews).toHaveBeenCalledTimes(1))

    rerender()
    rerender()

    expect(mockGetNews).toHaveBeenCalledTimes(1)
  })

  it('reports the backend message on error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetNews.mockRejectedValue(new ApiRequestError('Boom'))

    const { result } = renderHook(() => useNews('AAPL'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('Boom')
    expect(result.current.news).toBeNull()
  })
})
