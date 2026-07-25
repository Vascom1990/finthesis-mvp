// GET /api/overview/{symbol} — ports backend/main.py's get_overview (API-05).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchOverview } from '@/server/providers/yahooFinance'
import { ApiError, withApiErrors } from '@/server/http-errors'
import { OverviewResponseSchema } from '@/server/schemas'

/**
 * Return a normalized quote + company profile for a symbol.
 *
 * An unknown symbol yields a clean 404, never a 500.
 */
export async function getOverview(symbol: string): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbol)
    const overview = await fetchOverview(sym)
    if (overview === null) {
      throw new ApiError(404, `No data found for '${sym}'.`)
    }
    const body = OverviewResponseSchema.parse({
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
