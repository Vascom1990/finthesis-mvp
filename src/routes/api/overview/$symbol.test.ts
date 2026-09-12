import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchOverview } from '@/server/providers/yahooFinance'
import { readPayload, writePayload } from '@/server/store'
import { resetNegativeCache } from '@/server/negativeCache'
import { getOverview } from './$symbol'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchOverview: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

describe('GET /api/overview/{symbol} (ports test_api.py overview cases)', () => {
  beforeEach(() => {
    // cacheAside's negative cache is process-local module state: a 404 in one case
    // would otherwise suppress the provider in the next.
    resetNegativeCache()
    vi.mocked(fetchOverview).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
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
      sectorFetchFailed: false,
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

  it('does not cache a partial overview when the sector lookup failed (finding 87-4)', async () => {
    vi.mocked(fetchOverview).mockResolvedValue({
      name: 'Apple Inc.',
      exchange: 'NasdaqGS',
      sector: null,
      currency: 'USD',
      price: 150.0,
      change: 2.0,
      changePercent: 1.35,
      dayLow: 147.0,
      dayHigh: 151.0,
      sectorFetchFailed: true,
    })

    const response = await getOverview('aapl')

    expect(response.status).toBe(200)
    expect((await response.json()).sector).toBeNull()
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('serves a fresh cache (< 15 min old) without calling the provider (REQ-pcrl-003)', async () => {
    const cachedOverview = {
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
    }
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'overview',
      asOf: new Date(),
      data: cachedOverview,
    })

    const response = await getOverview('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(cachedOverview)
    expect(fetchOverview).not.toHaveBeenCalled()
  })
})
