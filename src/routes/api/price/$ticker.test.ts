import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchLatestPrice } from '@/server/providers/yahooFinance'
import { readPayload, writePayload } from '@/server/store'
import { resetNegativeCache } from '@/server/negativeCache'
import { writePricePayload } from '@/server/priceCache'
import { getPrice } from './$ticker'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchLatestPrice: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

describe('GET /api/price/{ticker} (ports test_api.py price cases)', () => {
  beforeEach(() => {
    // cacheAside's negative cache is process-local module state: a 404 in one case
    // would otherwise suppress the provider in the next.
    resetNegativeCache()
    vi.mocked(fetchLatestPrice).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  it('returns {ticker, price} with the ticker normalized to upper-case', async () => {
    vi.mocked(fetchLatestPrice).mockResolvedValue(150.0)

    const response = await getPrice('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ticker: 'AAPL', price: 150.0 })
  })

  it('returns 404 with a detail message for an unknown ticker', async () => {
    vi.mocked(fetchLatestPrice).mockResolvedValue(null)

    const response = await getPrice('nope')

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.detail).toContain('NOPE')
  })

  it('serves a fresh cache (written < 2 min ago) without calling the provider (REQ-pcrl-001)', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      asOf: new Date(),
      data: { ticker: 'AAPL', price: 149.5 },
    })

    const response = await getPrice('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ticker: 'AAPL', price: 149.5 })
    expect(fetchLatestPrice).not.toHaveBeenCalled()
  })

  it('refetches on a stale cache (written > 2 min ago) and updates the store (REQ-pcrl-001)', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      asOf: new Date(Date.now() - 3 * 60 * 1000), // 3 min ago, past the 2 min TTL
      data: { ticker: 'AAPL', price: 149.5 },
    })
    vi.mocked(fetchLatestPrice).mockResolvedValue(151.25)

    const response = await getPrice('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ticker: 'AAPL', price: 151.25 })
    expect(writePayload).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        symbol: 'AAPL',
        payloadType: 'price',
        data: { ticker: 'AAPL', price: 151.25 },
      }),
    )
  })

  it('falls back to the stale cache rather than a 404 when the provider fails (REQ-pcrl-001)', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      asOf: new Date(Date.now() - 3 * 60 * 1000), // stale
      data: { ticker: 'AAPL', price: 149.5 },
    })
    vi.mocked(fetchLatestPrice).mockResolvedValue(null) // rate-limited or otherwise failed

    const response = await getPrice('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ticker: 'AAPL', price: 149.5 })
  })

  it('serves a row written by the ingestion job (shared `price` payloadType)', async () => {
    // Regression: ingestion, POST /snapshot and this route all write (symbol, 'price').
    // When ingestion wrote a bare {price}, PriceResponseSchema.safeParse failed here, so
    // the pre-warmed row could neither serve a fresh hit nor act as the stale fallback —
    // the ingestion job warmed nothing. All three now write through writePricePayload.
    const ingested = writePricePayload({} as never, 'AAPL', 149.5)
    const written = vi.mocked(writePayload).mock.calls[0]?.[1]
    expect(written?.data).toEqual({ ticker: 'AAPL', price: 149.5 })
    await ingested

    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      asOf: new Date(),
      data: written?.data,
    })

    const response = await getPrice('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ticker: 'AAPL', price: 149.5 })
    expect(fetchLatestPrice).not.toHaveBeenCalled()
  })

  it('polling an unknown ticker calls the provider once per window (finding 87-5)', async () => {
    vi.mocked(fetchLatestPrice).mockResolvedValue(null)

    const responses = []
    for (let i = 0; i < 5; i++) responses.push(await getPrice('zzzz'))

    // Every response is still the plain 404 the uncached failure produced...
    for (const response of responses) {
      expect(response.status).toBe(404)
      expect((await response.json()).detail).toContain('ZZZZ')
    }
    // ...but only the first one reached Yahoo.
    expect(fetchLatestPrice).toHaveBeenCalledTimes(1)
  })
})
