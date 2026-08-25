import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getNews } from './api'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function jsonResponse(data: unknown) {
  return { ok: true, status: 200, statusText: 'OK', json: async () => data }
}

beforeEach(() => {
  mockFetch.mockReset()
})

describe('getNews', () => {
  it('requests the symbol news endpoint and returns the response', async () => {
    const payload = {
      symbol: 'AAPL',
      news: [
        {
          headline: 'Apple ships something',
          source: 'Reuters',
          url: 'https://news/a',
          datetime: '2024-08-02T12:00:00Z',
        },
      ],
    }
    mockFetch.mockResolvedValue(jsonResponse(payload))

    await expect(getNews('AAPL')).resolves.toEqual(payload)

    const [url] = mockFetch.mock.calls[0]
    expect(url).toMatch(/\/api\/news\/AAPL$/)
  })

  it('passes an empty feed through as a normal (non-error) result', async () => {
    // A quiet/unknown symbol resolves to an empty list, not a rejection.
    mockFetch.mockResolvedValue(jsonResponse({ symbol: 'ZZZZ', news: [] }))

    await expect(getNews('ZZZZ')).resolves.toEqual({ symbol: 'ZZZZ', news: [] })
  })

  // #79 / NEWS-12. An empty query must stay on the server's cached path, so the
  // no-query-string case is the one that matters most here.
  it('sends no query string for an empty query, keeping the request on the cached feed', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ symbol: 'AAPL', news: [] }))

    await getNews('AAPL', {})

    expect(mockFetch.mock.calls[0][0]).toMatch(/\/api\/news\/AAPL$/)
  })

  it('sends the full range and count when given', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ symbol: 'AAPL', news: [] }))

    await getNews('AAPL', { from: '2026-03-01', to: '2026-03-31', count: 50 })

    const params = new URL(mockFetch.mock.calls[0][0], 'http://localhost').searchParams
    expect(params.get('from')).toBe('2026-03-01')
    expect(params.get('to')).toBe('2026-03-31')
    expect(params.get('count')).toBe('50')
  })

  it('omits the fields a partial query leaves unset', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ symbol: 'AAPL', news: [] }))

    await getNews('AAPL', { count: 5 })

    const params = new URL(mockFetch.mock.calls[0][0], 'http://localhost').searchParams
    expect(params.get('count')).toBe('5')
    expect(params.has('from')).toBe(false)
    expect(params.has('to')).toBe(false)
  })
})
