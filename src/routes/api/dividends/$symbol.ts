// GET /api/dividends/{symbol} — ports backend/main.py's get_dividends (API-06).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchDividends } from '@/server/providers/yahooFinance'
import { withApiErrors } from '@/server/http-errors'
import { DividendsResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { cachedFetch } from '@/server/cacheAside'
import { NEGATIVE_CACHE_TTL_MS } from '@/server/negativeCache'

// Dividend events change rarely, so a long cache window is safe.
const DIVIDENDS_TTL_MS = 24 * 60 * 60 * 1000

/**
 * Return the dividend history for a symbol as (ex-date, amount) events, oldest-first.
 *
 * Cache-aside (`DIVIDENDS_TTL_MS`): a fresh cache is served without calling the
 * provider. An empty list is a valid, non-error result — a company that pays no
 * dividends is indistinguishable upstream from an unknown symbol, so this always
 * returns 200 with `dividends: []` rather than a 404, and that empty result is itself
 * cached like any other. A provider *failure* (`fetchDividends` returning `null`) is
 * distinct from that genuine emptiness: it falls back to a stale cache when one exists,
 * so a transient failure never overwrites good cached data with an empty list.
 */
export async function getDividends(symbol: string): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbol)
    const body = await cachedFetch({
      db,
      symbol: sym,
      payloadType: 'dividends',
      ttlMs: DIVIDENDS_TTL_MS,
      negativeTtlMs: NEGATIVE_CACHE_TTL_MS,
      source: 'yfinance',
      schema: DividendsResponseSchema,
      fetch: () => fetchDividends(sym),
      build: (events) => ({
        symbol: sym,
        dividends: events.map((e) => ({ ex_date: e.exDate, amount: e.amount })),
      }),
      onMiss: () => DividendsResponseSchema.parse({ symbol: sym, dividends: [] }),
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/dividends/$symbol')({
  server: {
    handlers: {
      GET: async ({ params }) => getDividends(params.symbol),
    },
  },
})
