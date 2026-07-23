import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchLatestPrice } from '@/server/providers/yahooFinance'
import { getPrice } from './price.$ticker'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchLatestPrice: vi.fn(),
}))

describe('GET /api/price/{ticker} (ports test_api.py price cases)', () => {
  beforeEach(() => {
    vi.mocked(fetchLatestPrice).mockReset()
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
})
