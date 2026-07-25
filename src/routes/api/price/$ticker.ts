// GET /api/price/{ticker} — ports backend/main.py's get_price (spec.md API-01).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchLatestPrice } from '@/server/providers/yahooFinance'
import { ApiError, withApiErrors } from '@/server/http-errors'
import { PriceResponseSchema } from '@/server/schemas'

/** Return the latest price for a ticker. Read-only (no persistence). */
export async function getPrice(ticker: string): Promise<Response> {
  return withApiErrors(async () => {
    const symbol = normalizeTicker(ticker)
    const price = await fetchLatestPrice(symbol)
    if (price === null) {
      throw new ApiError(404, `No data found for '${symbol}'.`)
    }
    const body = PriceResponseSchema.parse({ ticker: symbol, price })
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
