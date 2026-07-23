// Ported from backend/tests/test_yfinance_client.py's price/history cases (YF-01, YF-02,
// YF-06), plus a period-token-mapping test derived from spec.md YF-02 ("any of the 7
// period tokens"), replacing yfinance's named-period assertion (the ported
// `test_fetch_price_history_maps_app_period_to_yfinance` case) since `yahoo-finance2`'s
// `chart()` takes an explicit `period1` start date rather than a named period.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _internal, fetchLatestPrice, fetchPriceHistory } from './yahooFinance'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('fetchLatestPrice (ports test_yfinance_client.py)', () => {
  it('returns the latest regular-market price', async () => {
    vi.spyOn(_internal.client, 'quote').mockResolvedValue({ regularMarketPrice: 150.0 } as never)

    await expect(fetchLatestPrice('AAPL')).resolves.toBe(150.0)
  })

  it('is best-effort: a provider error degrades to null, never throws', async () => {
    vi.spyOn(_internal.client, 'quote').mockRejectedValue(new Error('yahoo down'))

    await expect(fetchLatestPrice('AAPL')).resolves.toBeNull()
  })

  it('returns null when the quote carries no usable price', async () => {
    vi.spyOn(_internal.client, 'quote').mockResolvedValue({} as never)

    await expect(fetchLatestPrice('NOPE')).resolves.toBeNull()
  })
})

describe('fetchPriceHistory (ports test_yfinance_client.py)', () => {
  it('is best-effort: a provider error degrades to [], never throws', async () => {
    vi.spyOn(_internal.client, 'chart').mockRejectedValue(new Error('yahoo down'))

    await expect(fetchPriceHistory('AAPL', '1M')).resolves.toEqual([])
  })

  it('maps every app period token to the expected chart lookback window', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-06-15T12:00:00.000Z'))
    const captured: Array<{ period1: Date }> = []
    vi.spyOn(_internal.client, 'chart').mockImplementation(async (_symbol, opts) => {
      captured.push(opts as { period1: Date })
      return { quotes: [] } as never
    })

    const cases: Array<[string, string]> = [
      ['1D', '2024-06-14'],
      ['1W', '2024-06-08'],
      ['1M', '2024-05-15'],
      ['6M', '2023-12-15'],
      ['1Y', '2023-06-15'],
      ['YTD', '2024-01-01'],
      ['MAX', '1970-01-01'],
    ]
    for (const [token] of cases) {
      await fetchPriceHistory('AAPL', token)
    }

    expect(captured.map((o) => o.period1.toISOString().slice(0, 10))).toEqual(cases.map((c) => c[1]))
  })

  it('returns OHLC candles mapped from chart quotes', async () => {
    vi.spyOn(_internal.client, 'chart').mockResolvedValue({
      quotes: [
        {
          date: new Date('2026-01-02T00:00:00.000Z'),
          open: 148.0,
          high: 152.5,
          low: 147.5,
          close: 150.0,
          volume: 1_000_000,
        },
      ],
    } as never)

    await expect(fetchPriceHistory('AAPL', '1M')).resolves.toEqual([
      { time: '2026-01-02', value: 150.0, open: 148.0, high: 152.5, low: 147.5, close: 150.0, volume: 1_000_000 },
    ])
  })

  it('drops rows with an incomplete OHLC leg rather than zero-filling', async () => {
    // A candle missing a leg can't be drawn; zero-filling would render as a spike down
    // to the axis floor, so the incomplete row must be dropped instead.
    vi.spyOn(_internal.client, 'chart').mockResolvedValue({
      quotes: [
        { date: new Date('2026-01-02T00:00:00.000Z'), open: 148.0, high: 152.5, low: 147.5, close: 150.0, volume: 1_000_000 },
        { date: new Date('2026-01-05T00:00:00.000Z'), open: null, high: 151.0, low: 149.0, close: 150.5, volume: 900_000 },
      ],
    } as never)

    const points = await fetchPriceHistory('AAPL', '1M')

    expect(points.map((p) => p.time)).toEqual(['2026-01-02'])
  })

  it('defaults missing volume to 0 (indices/FX pairs lack a Volume column)', async () => {
    vi.spyOn(_internal.client, 'chart').mockResolvedValue({
      quotes: [
        { date: new Date('2026-01-02T00:00:00.000Z'), open: 148.0, high: 152.5, low: 147.5, close: 150.0, volume: null },
      ],
    } as never)

    const points = await fetchPriceHistory('AAPL', '1M')

    expect(points[0].volume).toBe(0)
  })

  it('returns [] when the chart result has no quotes', async () => {
    vi.spyOn(_internal.client, 'chart').mockResolvedValue({ quotes: [] } as never)

    await expect(fetchPriceHistory('AAPL', '1M')).resolves.toEqual([])
  })
})
