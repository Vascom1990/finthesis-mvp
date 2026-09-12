import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchLatestPrice } from '@/server/providers/yahooFinance'
import { writePayload } from '@/server/store'
import { postSnapshot } from './$ticker.snapshot'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchLatestPrice: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

describe('POST /api/price/{ticker}/snapshot (ports test_api.py snapshot cases)', () => {
  beforeEach(() => {
    vi.mocked(fetchLatestPrice).mockReset()
    vi.mocked(writePayload).mockReset()
  })

  it('writes a price payload through the store and returns ticker/price/price_date/status', async () => {
    vi.mocked(fetchLatestPrice).mockResolvedValue(150.0)
    const asOf = new Date('2024-08-02T12:00:00.000Z')
    vi.mocked(writePayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      asOf,
      data: { price: 150.0 },
    })

    const response = await postSnapshot('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ticker: 'AAPL',
      price: 150.0,
      price_date: '2024-08-02',
      status: 'Saved successfully to Neon!',
    })
    // Written through the normalized store in the same shape `GET /api/price/{ticker}`
    // rehydrates (PriceResponseSchema) — a bare {price} row would fail that safeParse and
    // be unusable both as a fresh hit and as the stale-cache fallback (see priceCache.ts).
    expect(writePayload).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        symbol: 'AAPL',
        source: 'yfinance',
        payloadType: 'price',
        data: { ticker: 'AAPL', price: 150.0 },
      }),
    )
  })

  it('returns 404 without writing to the store for an unknown ticker', async () => {
    vi.mocked(fetchLatestPrice).mockResolvedValue(null)

    const response = await postSnapshot('nope')

    expect(response.status).toBe(404)
    expect(writePayload).not.toHaveBeenCalled()
  })
})
