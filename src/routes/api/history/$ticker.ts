// GET /api/history/{ticker}?period= — ports backend/main.py's get_history (API-03).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchPriceHistory } from '@/server/providers/yahooFinance'
import { ApiError, withApiErrors } from '@/server/http-errors'
import { HistoryResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { cachedFetch } from '@/server/cacheAside'
import { NEGATIVE_CACHE_TTL_MS } from '@/server/negativeCache'

// Chart ranges accepted by the history endpoint (provider-neutral tokens), mirroring
// main.py's `Period` enum. The yfinance/yahoo-finance2 mapping lives in yahooFinance.ts.
const VALID_PERIODS = ['1D', '1W', '1M', '6M', '1Y', 'YTD', 'MAX'] as const
type PeriodToken = (typeof VALID_PERIODS)[number]
const DEFAULT_PERIOD: PeriodToken = '1M'

// Daily OHLC candles only close once a day, so an hour-long cache window is safe.
const HISTORY_TTL_MS = 60 * 60 * 1000

function isValidPeriod(value: string): value is PeriodToken {
  return (VALID_PERIODS as readonly string[]).includes(value)
}

/**
 * Return the price history for a ticker as a list of OHLC candles.
 *
 * `time` is an ISO date string (YYYY-MM-DD); `value` repeats `close` so a line or area
 * chart can plot the series without unpacking the candle.
 *
 * Cache-aside (`HISTORY_TTL_MS`), keyed per `period` (`history:${period}`) so one
 * period's cached response never answers a request for a different period.
 */
export async function getHistory(ticker: string, periodParam: string | null): Promise<Response> {
  return withApiErrors(async () => {
    const periodRaw = periodParam ?? DEFAULT_PERIOD
    if (!isValidPeriod(periodRaw)) {
      throw new ApiError(
        422,
        `Invalid period '${periodRaw}'. Expected one of ${VALID_PERIODS.join(', ')}.`,
      )
    }
    const period = periodRaw
    const symbol = normalizeTicker(ticker)

    const body = await cachedFetch({
      db,
      symbol,
      payloadType: `history:${period}`,
      ttlMs: HISTORY_TTL_MS,
      negativeTtlMs: NEGATIVE_CACHE_TTL_MS,
      noDataDetail: `No data found for '${symbol}' (period '${period}').`,
      source: 'yfinance',
      schema: HistoryResponseSchema,
      // `null` is a provider failure (cacheAside falls back to a stale cache when one
      // exists); `[]` is a successful fetch that found no candles in the window (e.g. a
      // 1D request over a holiday). These are deliberately NOT collapsed together: an
      // empty success must be served as 200 with an empty series, never answered from a
      // stale cache entry (a prior period's candles bleeding into an unrelated empty
      // window — see finding 87-6).
      fetch: () => fetchPriceHistory(symbol, period),
      // An empty series is a real answer, not an error, but it must not be cached: a 1D
      // request made before the market opens would otherwise cache `[]` for the full
      // hour-long TTL and every user gets a blank chart until it expires, even once
      // candles exist. Skipping the write means the next request just retries (finding
      // 87-6 follow-up).
      shouldCache: (points) => points.length > 0,
      build: (points) => ({
        ticker: symbol,
        period,
        history: points.map((p) => ({
          time: p.time,
          value: p.value,
          open: p.open,
          high: p.high,
          low: p.low,
          close: p.close,
          volume: p.volume,
        })),
      }),
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/history/$ticker')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const url = new URL(request.url)
        return getHistory(params.ticker, url.searchParams.get('period'))
      },
    },
  },
})
