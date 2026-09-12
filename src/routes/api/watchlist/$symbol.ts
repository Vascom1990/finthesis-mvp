// DELETE /api/watchlist/{symbol} — remove a tracked symbol (spec.md WATCH-06).
// Path param mirrors the existing $symbol route convention (news, prices, ...).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { withApiErrors } from '@/server/http-errors'
import { WatchlistResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { removeFromWatchlist } from '@/server/watchlist'

/**
 * Remove the normalized symbol and return the full updated list.
 *
 * Idempotent: deleting a symbol that isn't tracked is a no-op that still returns `200`
 * with the unchanged list, so the client never has to check membership first (AC6).
 */
export async function deleteWatchlist(symbolParam: string): Promise<Response> {
  return withApiErrors(async () => {
    const symbols = await removeFromWatchlist(db, normalizeTicker(symbolParam))
    return Response.json(WatchlistResponseSchema.parse({ symbols }))
  })
}

export const Route = createFileRoute('/api/watchlist/$symbol')({
  server: {
    handlers: {
      DELETE: async ({ params }) => deleteWatchlist(params.symbol),
    },
  },
})
