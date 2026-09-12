import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchCompanyNews } from '@/server/providers/finnhub'
import { readPayload, writePayload } from '@/server/store'
import { getNews } from './$symbol'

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

  it('returns 200 {news: [], unavailable: true} (never 500) on provider failure with no cache (90-2)', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue(null)

    const response = await getNews('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbol: 'AAPL', news: [], unavailable: true })
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('returns 200 {news: [], unavailable: false} for a quiet symbol (a successful fetch with no articles)', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue([])

    const response = await getNews('zzzz')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbol: 'ZZZZ', news: [], unavailable: false })
  })
})

// #79 / NEWS-12…14 — the custom browsing query. The contract that matters most here is
// that a custom query is invisible to the cache in both directions: it must not be served
// from it and must not write to it (AD-008).
describe('GET /api/news/{symbol}?from=&to=&count= (#79 browsing)', () => {
  // parseNewsQuery (called inside getNews) clamps a custom range against a real `new
  // Date()` when no `now` is supplied. The 2026-03-* dates below are only inside its
  // ~1-year window relative to *today*; pin the system clock (same pattern as
  // newsQuery.test.ts's fixed `NOW`) so these assertions don't silently start failing once
  // real time drifts the window past them (90-4).
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-20T12:00:00Z'))
    vi.mocked(fetchCompanyNews).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function query(qs: string) {
    return getNews('aapl', new URLSearchParams(qs))
  }

  it('passes the requested range to the provider', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue([])

    await query('from=2026-03-01&to=2026-03-31')

    expect(fetchCompanyNews).toHaveBeenCalledWith('AAPL', {
      from: '2026-03-01',
      to: '2026-03-31',
    })
  })

  it('neither reads nor writes the cache for a custom query', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue([
      article('in range', 'https://news/1', '2026-03-15T12:00:00Z'),
    ])

    const response = await query('from=2026-03-01&to=2026-03-31')

    expect(response.status).toBe(200)
    expect((await response.json()).news).toHaveLength(1)
    expect(readPayload).not.toHaveBeenCalled()
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('ignores a fresh cache that would otherwise answer the default feed', async () => {
    // A cached default feed must never stand in for a historical window.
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
            headline: 'cached default feed',
            source: 'Reuters',
            url: 'https://news/c',
            datetime: '2026-08-19T12:00:00Z',
          },
        ],
      },
    })
    vi.mocked(fetchCompanyNews).mockResolvedValue([
      article('from the requested window', 'https://news/w', '2026-03-15T12:00:00Z'),
    ])

    const body = await (await query('from=2026-03-01&to=2026-03-31')).json()

    expect(body.news[0].headline).toBe('from the requested window')
    expect(fetchCompanyNews).toHaveBeenCalled()
  })

  it('caps the response at the requested count', async () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      article(`h${i}`, `https://news/${i}`, '2026-03-15T12:00:00Z'),
    )
    vi.mocked(fetchCompanyNews).mockResolvedValue(many)

    const body = await (await query('from=2026-03-01&to=2026-03-31&count=5')).json()

    expect(body.news).toHaveLength(5)
    expect(body.news[0].headline).toBe('h0')
  })

  it('clamps a count above the cap to 200 rather than rejecting it', async () => {
    const many = Array.from({ length: 250 }, (_, i) =>
      article(`h${i}`, `https://news/${i}`, '2026-03-15T12:00:00Z'),
    )
    vi.mocked(fetchCompanyNews).mockResolvedValue(many)

    const response = await query('count=9999')

    expect(response.status).toBe(200)
    expect((await response.json()).news).toHaveLength(200)
  })

  it('returns what exists when fewer articles than the count are found', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue([
      article('only one', 'https://news/1', '2026-03-15T12:00:00Z'),
    ])

    const body = await (await query('from=2026-03-01&to=2026-03-31&count=50')).json()

    expect(body.news).toHaveLength(1)
  })

  it('returns 200 {news: [], unavailable: true} on provider failure, without falling back to a cache (90-2)', async () => {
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
            datetime: '2026-08-19T12:00:00Z',
          },
        ],
      },
    })
    vi.mocked(fetchCompanyNews).mockResolvedValue(null)

    const response = await query('from=2026-03-01&to=2026-03-31')

    expect(response.status).toBe(200)
    // A provider failure must be distinguishable from a genuine empty result (#90-2) —
    // not just `{ news: [] }`, which is indistinguishable from "found nothing".
    expect(await response.json()).toEqual({
      symbol: 'AAPL',
      news: [],
      unavailable: true,
      effectiveFrom: '2026-03-01',
      effectiveTo: '2026-03-31',
    })
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('422s a half range without calling the provider', async () => {
    const response = await query('from=2026-03-01')

    expect(response.status).toBe(422)
    expect((await response.json()).detail).toContain('together')
    expect(fetchCompanyNews).not.toHaveBeenCalled()
  })

  it('422s an inverted range', async () => {
    const response = await query('from=2026-03-31&to=2026-03-01')

    expect(response.status).toBe(422)
  })

  it('422s a count below 1', async () => {
    const response = await query('count=0')

    expect(response.status).toBe(422)
    expect((await response.json()).detail).toContain('positive integer')
  })

  it('echoes the effective (clamped) range when the request falls entirely outside the supported window (90-3)', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue([])

    // Entirely outside the ~1-year supported window, however "now" is defined — bookmarked
    // links into ancient ranges must keep working (200, not a 422), just clamped.
    const response = await query('from=2001-01-01&to=2002-01-01')
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.effectiveFrom).toEqual(body.effectiveTo)
    expect(body.effectiveFrom).not.toBe('2001-01-01')
    expect(body.effectiveFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('falls back to the cached default feed when the query string is empty', async () => {
    vi.mocked(fetchCompanyNews).mockResolvedValue([
      article('default', 'https://news/d', '2026-08-19T12:00:00Z'),
    ])

    await getNews('aapl', new URLSearchParams(''))

    // No range argument = the provider's own default window, and the cache participates.
    expect(fetchCompanyNews).toHaveBeenCalledWith('AAPL')
    expect(writePayload).toHaveBeenCalled()
  })
})
