import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPriceHistory } from '@/server/providers/yahooFinance'
import { readPayload, writePayload } from '@/server/store'
import { resetNegativeCache } from '@/server/negativeCache'
import { getHistory } from './$ticker'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchPriceHistory: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

describe('GET /api/history/{ticker}?period= (ports test_api.py history cases)', () => {
  beforeEach(() => {
    // cacheAside's negative cache is process-local module state: a 404 in one case
    // would otherwise suppress the provider in the next.
    resetNegativeCache()
    vi.mocked(fetchPriceHistory).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  it('returns ticker/period/history with `value` mirroring `close`, ticker normalized', async () => {
    vi.mocked(fetchPriceHistory).mockResolvedValue([
      {
        time: '2026-01-02',
        value: 150.0,
        open: 148.0,
        high: 152.5,
        low: 147.5,
        close: 150.0,
        volume: 1_000_000,
      },
    ])

    const response = await getHistory('aapl', '1M')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ticker: 'AAPL',
      period: '1M',
      history: [
        {
          time: '2026-01-02',
          value: 150.0,
          open: 148.0,
          high: 152.5,
          low: 147.5,
          close: 150.0,
          volume: 1_000_000,
        },
      ],
    })
  })

  it('defaults period to 1M when omitted', async () => {
    vi.mocked(fetchPriceHistory).mockResolvedValue([
      { time: '2026-01-02', value: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ])

    const response = await getHistory('aapl', null)

    expect((await response.json()).period).toBe('1M')
    expect(fetchPriceHistory).toHaveBeenCalledWith('AAPL', '1M')
  })

  it('rejects an unknown period token with 422 (validation, not passed downstream)', async () => {
    const response = await getHistory('aapl', '1mo')

    expect(response.status).toBe(422)
    expect(fetchPriceHistory).not.toHaveBeenCalled()
  })

  it('returns 404 with the ticker and period in the detail on a genuine provider failure', async () => {
    vi.mocked(fetchPriceHistory).mockResolvedValue(null)

    const response = await getHistory('nope', null)

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.detail).toContain('NOPE')
  })

  it('returns 200 with an empty series for a successful fetch with no candles in the window (finding 87-6)', async () => {
    vi.mocked(fetchPriceHistory).mockResolvedValue([])

    const response = await getHistory('aapl', '1D')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ticker: 'AAPL', period: '1D', history: [] })
  })

  it('does not cache an empty successful series, so the next request retries instead of serving a blank chart for the full TTL (finding 87-6 follow-up)', async () => {
    vi.mocked(fetchPriceHistory).mockResolvedValue([])

    const response = await getHistory('aapl', '1D')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ticker: 'AAPL', period: '1D', history: [] })
    expect(writePayload).not.toHaveBeenCalled()
  })

  it('does not answer an empty successful fetch from a stale cache entry (finding 87-6)', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'history:1D',
      asOf: new Date(Date.now() - 2 * 60 * 60 * 1000), // stale: > HISTORY_TTL_MS
      data: {
        ticker: 'AAPL',
        period: '1D',
        history: [
          { time: '2026-01-02', value: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 },
        ],
      },
    })
    vi.mocked(fetchPriceHistory).mockResolvedValue([])

    const response = await getHistory('aapl', '1D')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ticker: 'AAPL', period: '1D', history: [] })
  })

  it('does not let a fresh 1M cache entry answer a 1Y request (REQ-pcrl-002)', async () => {
    vi.mocked(readPayload).mockImplementation(async (_db, _symbol, payloadType) => {
      if (payloadType !== 'history:1M') return null
      return {
        id: 1,
        symbol: 'AAPL',
        source: 'yfinance',
        payloadType: 'history:1M',
        asOf: new Date(),
        data: {
          ticker: 'AAPL',
          period: '1M',
          history: [
            { time: '2026-01-02', value: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 },
          ],
        },
      }
    })
    vi.mocked(fetchPriceHistory).mockResolvedValue([
      { time: '2025-01-02', value: 2, open: 2, high: 2, low: 2, close: 2, volume: 2 },
    ])

    const response = await getHistory('aapl', '1Y')

    expect(response.status).toBe(200)
    expect(fetchPriceHistory).toHaveBeenCalledWith('AAPL', '1Y')
    expect((await response.json()).period).toBe('1Y')
    expect(readPayload).toHaveBeenCalledWith(expect.anything(), 'AAPL', 'history:1Y')
    expect(readPayload).not.toHaveBeenCalledWith(expect.anything(), 'AAPL', 'history')
  })

  it('serves a fresh cache (< 1 hour old) without calling the provider (REQ-pcrl-002)', async () => {
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'history:1M',
      asOf: new Date(),
      data: {
        ticker: 'AAPL',
        period: '1M',
        history: [{ time: '2026-01-02', value: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }],
      },
    })

    const response = await getHistory('aapl', '1M')

    expect(response.status).toBe(200)
    expect(fetchPriceHistory).not.toHaveBeenCalled()
  })
})
