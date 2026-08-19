// GET /api/history/{ticker}?period= — ports backend/main.py's get_history (API-03).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchPriceHistory } from '@/server/providers/yahooFinance'
import { ApiError, withApiErrors } from '@/server/http-errors'
import { HistoryResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { cachedFetch } from '@/server/cacheAside'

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
      noDataDetail: `No data found for '${symbol}' (period '${period}').`,
      source: 'yfinance',
      schema: HistoryResponseSchema,
      fetch: async () => {
        const points = await fetchPriceHistory(symbol, period)
        // `null` is a provider failure (fall back to stale cache); `[]` is a successful
        // fetch with no candles in the window, which this route's contract reports as
        // "no data" — a 404 — rather than caching an empty series.
        return points === null || points.length === 0 ? null : points
      },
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
