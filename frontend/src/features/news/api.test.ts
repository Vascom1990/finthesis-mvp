import { describe, it, expect, vi, beforeEach } from 'vitest'
import axios from 'axios'
import { getNews } from './api'

vi.mock('axios')

const mockGet = vi.mocked(axios.get)

beforeEach(() => {
  vi.clearAllMocks()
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
    mockGet.mockResolvedValue({ data: payload })

    await expect(getNews('AAPL')).resolves.toEqual(payload)

    const [url] = mockGet.mock.calls[0]
    expect(url).toMatch(/\/api\/news\/AAPL$/)
  })

  it('passes an empty feed through as a normal (non-error) result', async () => {
    // A quiet/unknown symbol resolves to an empty list, not a rejection.
    mockGet.mockResolvedValue({ data: { symbol: 'ZZZZ', news: [] } })

    await expect(getNews('ZZZZ')).resolves.toEqual({ symbol: 'ZZZZ', news: [] })
  })
})
