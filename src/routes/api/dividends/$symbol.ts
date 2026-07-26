// GET /api/dividends/{symbol} — ports backend/main.py's get_dividends (API-06).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchDividends } from '@/server/providers/yahooFinance'
import { withApiErrors } from '@/server/http-errors'
import { DividendsResponseSchema } from '@/server/schemas'

/**
 * Return the dividend history for a symbol as (ex-date, amount) events, oldest-first.
 *
 * An empty list is a valid, non-error result: a company that pays no dividends is
 * indistinguishable upstream from an unknown symbol, so this always returns 200 with
 * `dividends: []` rather than a 404.
 */
export async function getDividends(symbol: string): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbol)
    const events = await fetchDividends(sym)
    const body = DividendsResponseSchema.parse({
      symbol: sym,
      dividends: events.map((e) => ({ ex_date: e.exDate, amount: e.amount })),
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
