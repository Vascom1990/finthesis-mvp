import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchDividends } from '@/server/providers/yahooFinance'
import { readPayload, writePayload } from '@/server/store'
import { resetNegativeCache } from '@/server/negativeCache'
import { getDividends } from './$symbol'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchDividends: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

describe('GET /api/dividends/{symbol} (ports test_api.py dividends cases)', () => {
  beforeEach(() => {
    // cacheAside's negative cache is process-local module state: a 404 in one case
    // would otherwise suppress the provider in the next.
    resetNegativeCache()
    vi.mocked(fetchDividends).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  it('returns oldest-first {ex_date, amount} events, symbol upper-cased', async () => {
    vi.mocked(fetchDividends).mockResolvedValue([
      { exDate: '2023-02-10', amount: 0.23 },
      { exDate: '2023-05-12', amount: 0.24 },
    ])

    const response = await getDividends('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      symbol: 'AAPL',
      dividends: [
        { ex_date: '2023-02-10', amount: 0.23 },
        { ex_date: '2023-05-12', amount: 0.24 },
      ],
    })
  })

  it('returns 200 {dividends: []} rather than 404 for a non-paying/unknown symbol', async () => {
    vi.mocked(fetchDividends).mockResolvedValue([])

    const response = await getDividends('goog')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbol: 'GOOG', dividends: [] })
  })

  it('serves a fresh cache (< 24h old) without calling the provider (REQ-pcrl-004)', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'dividends',
      asOf: new Date(),
      data: {
        symbol: 'AAPL',
        dividends: [{ ex_date: '2023-02-10', amount: 0.23 }],
      },
    })

    const response = await getDividends('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      symbol: 'AAPL',
      dividends: [{ ex_date: '2023-02-10', amount: 0.23 }],
    })
    expect(fetchDividends).not.toHaveBeenCalled()
  })

  it('caches an empty dividend list as a valid result (REQ-pcrl-004)', async () => {
    vi.mocked(fetchDividends).mockResolvedValue([])

    const response = await getDividends('goog')

    expect(response.status).toBe(200)
    expect(writePayload).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        symbol: 'GOOG',
        payloadType: 'dividends',
        data: { symbol: 'GOOG', dividends: [] },
      }),
    )
  })

  it('falls back to a stale (non-empty) cache on a provider failure instead of caching empty (REQ-pcrl-004)', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'dividends',
      asOf: new Date(Date.now() - 25 * 60 * 60 * 1000), // > 24h old, so stale
      data: {
        symbol: 'AAPL',
        dividends: [{ ex_date: '2023-02-10', amount: 0.23 }],
      },
    })
    vi.mocked(fetchDividends).mockResolvedValue(null) // provider failure

    const response = await getDividends('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      symbol: 'AAPL',
      dividends: [{ ex_date: '2023-02-10', amount: 0.23 }],
    })
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('returns 200 {dividends: []} on a provider failure with no cache, never a 404 (REQ-pcrl-004)', async () => {
    vi.mocked(fetchDividends).mockResolvedValue(null) // provider failure

    const response = await getDividends('nope')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbol: 'NOPE', dividends: [] })
    expect(writePayload).not.toHaveBeenCalled()
  })
})
