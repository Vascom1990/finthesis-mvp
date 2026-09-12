// GET /api/overview/{symbol} — ports backend/main.py's get_overview (API-05).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchOverview } from '@/server/providers/yahooFinance'
import { withApiErrors } from '@/server/http-errors'
import { OverviewResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { cachedFetch } from '@/server/cacheAside'
import { NEGATIVE_CACHE_TTL_MS } from '@/server/negativeCache'

// Blends a fast-moving quote with slow-moving profile fields; splits the difference.
const OVERVIEW_TTL_MS = 15 * 60 * 1000

/**
 * Return a normalized quote + company profile for a symbol.
 *
 * Cache-aside (`OVERVIEW_TTL_MS`): a fresh cache is served without calling the
 * provider; a stale cache triggers a refetch; a provider failure falls back to the
 * stale cache when one exists. An unknown symbol with no usable cache yields a clean
 * 404, never a 500.
 */
export async function getOverview(symbol: string): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbol)
    const body = await cachedFetch({
      db,
      symbol: sym,
      payloadType: 'overview',
      ttlMs: OVERVIEW_TTL_MS,
      negativeTtlMs: NEGATIVE_CACHE_TTL_MS,
      noDataDetail: `No data found for '${sym}'.`,
      source: 'yfinance',
      schema: OverviewResponseSchema,
      fetch: () => fetchOverview(sym),
      // A failed sector sub-fetch still yields a usable overview (sector: null), but
      // caching it would serve the blank sector for the full TTL — skip the write so the
      // next request retries instead (finding 87-4).
      shouldCache: (overview) => !overview.sectorFetchFailed,
      build: (overview) => ({
        symbol: sym,
        name: overview.name,
        exchange: overview.exchange,
        sector: overview.sector,
        currency: overview.currency,
        price: overview.price,
        change: overview.change,
        change_percent: overview.changePercent,
        day_low: overview.dayLow,
        day_high: overview.dayHigh,
      }),
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/overview/$symbol')({
  server: {
    handlers: {
      GET: async ({ params }) => getOverview(params.symbol),
    },
  },
})
