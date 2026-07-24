import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchCompanyNews } from '@/server/providers/finnhub'
import { readPayload, writePayload } from '@/server/store'
import { getNews } from './news.$symbol'

vi.mock('@/server/providers/finnhub', () => ({
  fetchCompanyNews: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

function article(headline: string, url: string, published: string) {
  return { headline, source: 'Reuters', url, published }
}

describe('GET /api/news/{symbol} (ports test_api.py news cases)', () => {
  beforeEach(() => {
    vi.mocked(fetchCompanyNews).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  it('returns normalized newest-first news and caches it through the store', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue([
      article('newest', 'https://news/2', '2024-08-02T12:00:00Z'),
      article('older', 'https://news/1', '2024-07-02T12:00:00Z'),
    ])

    const response = await getNews('aapl')

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.symbol).toBe('AAPL')
    expect(body.news.map((n: { headline: string }) => n.headline)).toEqual(['newest', 'older'])
    expect(body.news[0]).toEqual({
      headline: 'newest',
      source: 'Reuters',
      url: 'https://news/2',
      datetime: '2024-08-02T12:00:00Z',
    })
    expect(writePayload).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ symbol: 'AAPL', source: 'finnhub', payloadType: 'news' }),
    )
  })

  it('caps the returned items at 20', async () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      article(`h${i}`, `https://news/${i}`, '2024-08-02T12:00:00Z'),
    )
    vi.mocked(fetchCompanyNews).mockResolvedValue(many)

    const response = await getNews('aapl')

    expect((await response.json()).news).toHaveLength(20)
  })

  it('serves a fresh cache without calling the provider', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'finnhub',
      payloadType: 'news',
      asOf: new Date(),
      data: {
        symbol: 'AAPL',
        news: [
          {
            headline: 'cached',
            source: 'Reuters',
            url: 'https://news/c',
            datetime: '2024-08-02T12:00:00Z',
          },
        ],
      },
    })

    const response = await getNews('aapl')

    expect(response.status).toBe(200)
    expect((await response.json()).news[0].headline).toBe('cached')
    expect(fetchCompanyNews).not.toHaveBeenCalled()
  })

  it('serves a stale cache on provider failure rather than an empty feed', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'finnhub',
      payloadType: 'news',
      asOf: new Date(2020, 0, 1), // well past the 30-min TTL
      data: {
        symbol: 'AAPL',
        news: [
          {
            headline: 'stale',
            source: 'Reuters',
            url: 'https://news/s',
            datetime: '2024-08-02T12:00:00Z',
          },
        ],
      },
    })
    vi.mocked(fetchCompanyNews).mockResolvedValue(null)

    const response = await getNews('aapl')

    expect(response.status).toBe(200)
    expect((await response.json()).news[0].headline).toBe('stale')
  })

  it('returns 200 {news: []} (never 500) on provider failure with no cache', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue(null)

    const response = await getNews('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbol: 'AAPL', news: [] })
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('returns 200 {news: []} for a quiet symbol (a successful fetch with no articles)', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue([])

    const response = await getNews('zzzz')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbol: 'ZZZZ', news: [] })
  })
})
