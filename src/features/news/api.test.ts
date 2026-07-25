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
})
