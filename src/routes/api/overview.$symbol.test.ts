import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchOverview } from '@/server/providers/yahooFinance'
import { getOverview } from './overview.$symbol'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchOverview: vi.fn(),
}))

describe('GET /api/overview/{symbol} (ports test_api.py overview cases)', () => {
  beforeEach(() => {
    vi.mocked(fetchOverview).mockReset()
  })

  it('returns the normalized OverviewResponse shape, symbol upper-cased', async () => {
    vi.mocked(fetchOverview).mockResolvedValue({
      name: 'Apple Inc.',
      exchange: 'NasdaqGS',
      sector: 'Technology',
      currency: 'USD',
      price: 150.0,
      change: 2.0,
      changePercent: 1.35,
      dayLow: 147.0,
      dayHigh: 151.0,
    })

    const response = await getOverview('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      symbol: 'AAPL',
      name: 'Apple Inc.',
      exchange: 'NasdaqGS',
      sector: 'Technology',
      currency: 'USD',
      price: 150.0,
      change: 2.0,
      change_percent: 1.35,
      day_low: 147.0,
      day_high: 151.0,
    })
  })

  it('returns 404 with the symbol in the detail for an unknown symbol', async () => {
    vi.mocked(fetchOverview).mockResolvedValue(null)

    const response = await getOverview('nope')

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.detail).toContain('NOPE')
  })
})
