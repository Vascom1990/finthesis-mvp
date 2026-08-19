// POST /api/price/{ticker}/snapshot — ports backend/main.py's snapshot_price (API-02).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchLatestPrice } from '@/server/providers/yahooFinance'
import { ApiError, withApiErrors } from '@/server/http-errors'
import { SnapshotResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { writePricePayload } from '@/server/priceCache'

/** Fetch the latest price and cache it in the normalized store (upsert per symbol). */
export async function postSnapshot(ticker: string): Promise<Response> {
  return withApiErrors(async () => {
    const symbol = normalizeTicker(ticker)
    const price = await fetchLatestPrice(symbol)
    if (price === null) {
      throw new ApiError(404, `No data found for '${symbol}'.`)
    }

    // Written through the shared price writer so this row stays readable by
    // `GET /api/price/{ticker}`'s cache-aside path (see priceCache.ts).
    const cached = await writePricePayload(db, symbol, price)

    const body = SnapshotResponseSchema.parse({
      ticker: symbol,
      price,
      // Report the timestamp actually persisted, not a separately-computed one.
      price_date: cached.asOf.toISOString().slice(0, 10),
      status: 'Saved successfully to Neon!',
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/price/$ticker/snapshot')({
  server: {
    handlers: {
      POST: async ({ params }) => postSnapshot(params.ticker),
    },
  },
})
