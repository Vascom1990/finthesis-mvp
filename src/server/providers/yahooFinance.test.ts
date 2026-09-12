// Ported from backend/tests/test_yfinance_client.py's price/history cases (YF-01, YF-02,
// YF-06), plus a period-token-mapping test derived from spec.md YF-02 ("any of the 7
// period tokens"), replacing yfinance's named-period assertion (the ported
// `test_fetch_price_history_maps_app_period_to_yfinance` case) since `yahoo-finance2`'s
// `chart()` takes an explicit `period1` start date rather than a named period.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _internal,
  fetchDividends,
  fetchLatestPrice,
  fetchOverview,
  fetchPriceHistory,
  isYahooLikelyRateLimited,
  resetYahooRateLimitTrackerForTests,
  searchSymbols,
} from './yahooFinance'

beforeEach(() => {
  resetYahooRateLimitTrackerForTests()
})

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
  it('is best-effort: a provider error degrades to null, never throws', async () => {
    vi.spyOn(_internal.client, 'chart').mockRejectedValue(new Error('yahoo down'))

    await expect(fetchPriceHistory('AAPL', '1M')).resolves.toBeNull()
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

    expect(captured.map((o) => o.period1.toISOString().slice(0, 10))).toEqual(
      cases.map((c) => c[1]),
    )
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
  })

  it('drops rows with an incomplete OHLC leg rather than zero-filling', async () => {
    // A candle missing a leg can't be drawn; zero-filling would render as a spike down
    // to the axis floor, so the incomplete row must be dropped instead.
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
        {
          date: new Date('2026-01-05T00:00:00.000Z'),
          open: null,
          high: 151.0,
          low: 149.0,
          close: 150.5,
          volume: 900_000,
        },
      ],
    } as never)

    const points = await fetchPriceHistory('AAPL', '1M')

    expect(points?.map((p) => p.time)).toEqual(['2026-01-02'])
  })

  it('defaults missing volume to 0 (indices/FX pairs lack a Volume column)', async () => {
    vi.spyOn(_internal.client, 'chart').mockResolvedValue({
      quotes: [
        {
          date: new Date('2026-01-02T00:00:00.000Z'),
          open: 148.0,
          high: 152.5,
          low: 147.5,
          close: 150.0,
          volume: null,
        },
      ],
    } as never)

    const points = await fetchPriceHistory('AAPL', '1M')

    expect(points?.[0].volume).toBe(0)
  })

  it('returns [] when the chart result has no quotes (successful fetch, empty window)', async () => {
    vi.spyOn(_internal.client, 'chart').mockResolvedValue({ quotes: [] } as never)

    await expect(fetchPriceHistory('AAPL', '1M')).resolves.toEqual([])
  })

  it('returns null (not []) on a provider failure, distinguishable from an empty window', async () => {
    vi.spyOn(_internal.client, 'chart').mockRejectedValue(new Error('yahoo down'))

    await expect(fetchPriceHistory('AAPL', '1M')).resolves.toBeNull()
  })
})

describe('searchSymbols (ports test_yfinance_client.py)', () => {
  it('maps quotes and filters out entries with no symbol', async () => {
    vi.spyOn(_internal.client, 'search').mockResolvedValue({
      quotes: [
        { symbol: 'GOOG', shortname: 'Alphabet Inc.', exchange: 'NMS', quoteType: 'EQUITY' },
        { longname: 'No Symbol Co.' }, // dropped: no symbol
        {
          symbol: 'GOOGL',
          longname: 'Alphabet Inc. Class A',
          exchange: 'NMS',
          quoteType: 'EQUITY',
        },
      ],
    } as never)

    const matches = await searchSymbols('google')

    expect(matches.map((m) => m.symbol)).toEqual(['GOOG', 'GOOGL']) // entry without a symbol dropped
    expect(matches[0].name).toBe('Alphabet Inc.')
    expect(matches[0].exchange).toBe('NMS')
    expect(matches[0].type).toBe('EQUITY')
    // Falls back to longname when shortname is absent.
    expect(matches[1].name).toBe('Alphabet Inc. Class A')
  })

  it('skips the provider for a blank query', async () => {
    const spy = vi.spyOn(_internal.client, 'search').mockResolvedValue({ quotes: [] } as never)

    await expect(searchSymbols('   ')).resolves.toEqual([])
    expect(spy).not.toHaveBeenCalled()
  })

  it('is best-effort: a provider error degrades to [], never throws', async () => {
    vi.spyOn(_internal.client, 'search').mockRejectedValue(new Error('yahoo down'))

    await expect(searchSymbols('google')).resolves.toEqual([])
  })
})

describe('fetchOverview (ports test_yfinance_client.py)', () => {
  it('maps the quote and asset-profile sector', async () => {
    vi.spyOn(_internal.client, 'quote').mockResolvedValue({
      longName: 'Apple Inc.',
      fullExchangeName: 'NasdaqGS',
      currency: 'USD',
      regularMarketPrice: 150.0,
      regularMarketPreviousClose: 148.0,
      dayLow: 147.0,
      dayHigh: 151.0,
    } as never)
    vi.spyOn(_internal.client, 'quoteSummary').mockResolvedValue({
      assetProfile: { sector: 'Technology' },
    } as never)

    const overview = await fetchOverview('AAPL')

    expect(overview).not.toBeNull()
    expect(overview!.name).toBe('Apple Inc.')
    expect(overview!.exchange).toBe('NasdaqGS')
    expect(overview!.sector).toBe('Technology')
    expect(overview!.currency).toBe('USD')
    expect(overview!.price).toBe(150.0)
    expect(overview!.change).toBe(2.0)
    expect(overview!.changePercent).toBeCloseTo((2.0 / 148.0) * 100, 6)
    expect(overview!.dayLow).toBe(147.0)
    expect(overview!.dayHigh).toBe(151.0)
  })

  it('returns null for an unknown symbol (no usable price)', async () => {
    vi.spyOn(_internal.client, 'quote').mockResolvedValue({} as never)

    await expect(fetchOverview('NOPE')).resolves.toBeNull()
  })

  it('is best-effort: a provider error degrades to null, never throws', async () => {
    vi.spyOn(_internal.client, 'quote').mockRejectedValue(new Error('yahoo down'))

    await expect(fetchOverview('AAPL')).resolves.toBeNull()
  })

  it('still returns an overview (sector: null) when the sector lookup fails', async () => {
    vi.spyOn(_internal.client, 'quote').mockResolvedValue({
      longName: 'Apple Inc.',
      regularMarketPrice: 150.0,
    } as never)
    vi.spyOn(_internal.client, 'quoteSummary').mockRejectedValue(new Error('yahoo down'))

    const overview = await fetchOverview('AAPL')

    expect(overview).not.toBeNull()
    expect(overview!.sector).toBeNull()
    expect(overview!.price).toBe(150.0)
  })
})

describe('fetchDividends (ports test_yfinance_client.py)', () => {
  it('maps dividend events oldest-first', async () => {
    vi.spyOn(_internal.client, 'chart').mockResolvedValue({
      quotes: [],
      events: {
        dividends: [
          { date: new Date('2023-05-12T00:00:00.000Z'), amount: 0.24 },
          { date: new Date('2023-02-10T00:00:00.000Z'), amount: 0.23 },
        ],
      },
    } as never)

    await expect(fetchDividends('AAPL')).resolves.toEqual([
      { exDate: '2023-02-10', amount: 0.23 },
      { exDate: '2023-05-12', amount: 0.24 },
    ])
  })

  it('returns [] when there are no dividend events', async () => {
    vi.spyOn(_internal.client, 'chart').mockResolvedValue({ quotes: [] } as never)

    await expect(fetchDividends('GOOG')).resolves.toEqual([])
  })

  it('returns null (not []) on a provider failure, distinguishable from a genuine empty result', async () => {
    vi.spyOn(_internal.client, 'chart').mockRejectedValue(new Error('yahoo down'))

    await expect(fetchDividends('AAPL')).resolves.toBeNull()
  })
})

describe('Yahoo Finance rate-limit heuristic (REQ-pcrl-006)', () => {
  it('classifies the 3rd consecutive failure across different tickers as a possible rate limit', async () => {
    vi.spyOn(_internal.client, 'quote').mockRejectedValue(new Error('yahoo down'))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await fetchLatestPrice('AAPL')
    await fetchLatestPrice('MSFT')
    expect(warnSpy).not.toHaveBeenCalled()

    await fetchLatestPrice('GOOG')

    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/rate.?limit/i))
  })

  it('resets the streak on a success, so a single subsequent failure is not flagged', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(_internal.client, 'quote')
      .mockRejectedValueOnce(new Error('down'))
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ regularMarketPrice: 1 } as never)
      .mockRejectedValueOnce(new Error('down'))

    await fetchLatestPrice('A')
    await fetchLatestPrice('B')
    await fetchLatestPrice('C')
    await fetchLatestPrice('D')

    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('still flags quote failures when interleaved with successful searches', async () => {
    // Regression: search backs autocomplete and is uncached, so it is by far the busiest
    // Yahoo caller. On a single provider-wide streak, one successful keystroke between
    // price failures reset the streak and the detector never fired.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(_internal.client, 'quote').mockRejectedValue(new Error('yahoo down'))
    vi.spyOn(_internal.client, 'search').mockResolvedValue({ quotes: [] } as never)

    await fetchLatestPrice('AAPL')
    await searchSymbols('app')
    await fetchLatestPrice('MSFT')
    await searchSymbols('mic')
    await fetchLatestPrice('GOOG')

    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/rate.?limit/i))
  })

  it('records a failed sector lookup, so a quoteSummary-only throttle is still visible', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(_internal.client, 'quote').mockResolvedValue({ regularMarketPrice: 1 } as never)
    vi.spyOn(_internal.client, 'quoteSummary').mockRejectedValue(new Error('throttled'))

    await fetchOverview('AAPL')
    await fetchOverview('MSFT')
    expect(warnSpy).not.toHaveBeenCalled()

    await fetchOverview('GOOG')

    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/quoteSummary/))
  })

  it('does not flag Yahoo as throttled on ETF-shaped assetProfile misses (finding 87-8)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(_internal.client, 'quote').mockResolvedValue({ regularMarketPrice: 1 } as never)
    // Mirrors what `yahoo-finance2` actually throws when a symbol's quoteSummary result
    // has no `assetProfile` module (e.g. ETFs/funds): a `FailedYahooValidationError`
    // whose `errors` are confined to the `/assetProfile` instance path — everything else
    // in the result validated fine.
    const validationError = new Error('Failed Yahoo Schema validation')
    validationError.name = 'FailedYahooValidationError'
    ;(validationError as { errors?: unknown }).errors = [
      {
        instancePath: '/assetProfile',
        schemaPath: '#/definitions/AssetProfile/type',
        message: 'should be object',
      },
    ]
    vi.spyOn(_internal.client, 'quoteSummary').mockRejectedValue(validationError)

    await fetchOverview('SPY')
    await fetchOverview('QQQ')
    await fetchOverview('VOO')

    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('does count a generic quoteSummary validation error toward the throttle streak (finding 87-8 follow-up)', async () => {
    // A validation error whose failures are NOT confined to `/assetProfile` (e.g. a
    // throttle/challenge page that fails schema validation across the whole result)
    // must still count as a real failure — narrowing finding 87-8's suppression to
    // "assetProfile module genuinely absent" must not swallow this case too.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(_internal.client, 'quote').mockResolvedValue({ regularMarketPrice: 1 } as never)
    const validationError = new Error('Failed Yahoo Schema validation')
    validationError.name = 'FailedYahooValidationError'
    ;(validationError as { errors?: unknown }).errors = [
      {
        instancePath: '/price/regularMarketPrice',
        schemaPath: '#/definitions/Price/properties/regularMarketPrice/type',
        message: 'should be number',
      },
    ]
    vi.spyOn(_internal.client, 'quoteSummary').mockRejectedValue(validationError)

    await fetchOverview('SPY')
    await fetchOverview('QQQ')
    expect(warnSpy).not.toHaveBeenCalled()

    await fetchOverview('VOO')

    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/quoteSummary/))
  })

  it('exposes the classification so callers can react, not just log', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(_internal.client, 'quote').mockRejectedValue(new Error('yahoo down'))

    expect(isYahooLikelyRateLimited('quote')).toBe(false)

    await fetchLatestPrice('A')
    await fetchLatestPrice('B')
    await fetchLatestPrice('C')

    expect(isYahooLikelyRateLimited('quote')).toBe(true)
    expect(isYahooLikelyRateLimited()).toBe(true)
  })
})
