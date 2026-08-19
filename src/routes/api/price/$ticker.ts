// GET /api/price/{ticker} — ports backend/main.py's get_price (spec.md API-01).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchLatestPrice } from '@/server/providers/yahooFinance'
import { withApiErrors } from '@/server/http-errors'
import { PriceResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { cachedFetch } from '@/server/cacheAside'
import { PRICE_PAYLOAD_TYPE, PRICE_SOURCE } from '@/server/priceCache'

// Quotes move continuously, so the cache window is short — long enough to absorb
// bursty page views, short enough that "latest price" stays honest.
const PRICE_TTL_MS = 2 * 60 * 1000

/**
 * Return the latest price for a ticker.
 *
 * Cache-aside (`PRICE_TTL_MS`): a fresh cache is served without calling the provider;
 * a stale cache triggers a refetch; a provider failure (rate-limited or otherwise)
 * falls back to serving the stale cache rather than a 404, when one exists.
 */
export async function getPrice(ticker: string): Promise<Response> {
  return withApiErrors(async () => {
    const symbol = normalizeTicker(ticker)
    const body = await cachedFetch({
      db,
      symbol,
      payloadType: PRICE_PAYLOAD_TYPE,
      ttlMs: PRICE_TTL_MS,
      noDataDetail: `No data found for '${symbol}'.`,
      source: PRICE_SOURCE,
      schema: PriceResponseSchema,
      fetch: () => fetchLatestPrice(symbol),
      build: (price) => ({ ticker: symbol, price }),
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/price/$ticker')({
  server: {
    handlers: {
      GET: async ({ params }) => getPrice(params.ticker),
    },
  },
})
