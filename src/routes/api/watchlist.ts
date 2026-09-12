// GET/POST /api/watchlist — the globally shared watchlist (spec.md WATCH-01..05).
//
// Validation and the soft-cap live here rather than in server/watchlist.ts, keeping the
// persistence module a thin read/write surface (design.md "Cap/validation placement").
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { ApiError, withApiErrors } from '@/server/http-errors'
import { WatchlistResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { addToWatchlist, countWatchlist, listWatchlist } from '@/server/watchlist'

// Soft cap on tracked symbols — generous for a friends-group MVP, but bounds unbounded
// growth. The check is count-then-insert, so a concurrent pair of adds at the boundary
// could exceed it by one; acceptable for a soft cap (design.md "Risks & Concerns").
const WATCHLIST_CAP = 50

// Matches the `symbol` column's varchar(32).
const MAX_SYMBOL_LENGTH = 32

// Symbols are stored free text and later interpolated, unencoded, into other features'
// path templates (e.g. `/api/price/$ticker`) — so beyond emptiness/length, the charset
// must exclude anything that would break a path segment. Covers plain tickers (AAPL),
// share classes (BRK.B), crypto pairs (BTC-USD), indices (^GSPC) and FX (EURUSD=X).
const SYMBOL_PATTERN = /^[A-Z0-9.\-^=]{1,32}$/

/** Return the tracked symbols in insertion order; an empty watchlist is `[]`, not a 404. */
export async function getWatchlist(): Promise<Response> {
  return withApiErrors(async () => {
    const symbols = await listWatchlist(db)
    return Response.json(WatchlistResponseSchema.parse({ symbols }))
  })
}

/**
 * Add `{ symbol }` to the watchlist and return the full updated list.
 *
 * Symbols are free text (no provider validation, context.md D4) — only emptiness and
 * length are rejected. Adding an already-tracked symbol is a no-op that still returns
 * `200`, including when the list is at capacity: the cap rejects *growth*, not a repeat
 * add of something already tracked (AC5).
 */
export async function postWatchlist(body: unknown): Promise<Response> {
  return withApiErrors(async () => {
    const raw = (body as { symbol?: unknown } | null)?.symbol
    if (typeof raw !== 'string') {
      throw new ApiError(422, 'A "symbol" string is required')
    }

    const symbol = normalizeTicker(raw)
    if (symbol === '') {
      throw new ApiError(422, 'Symbol must not be empty')
    }
    if (symbol.length > MAX_SYMBOL_LENGTH) {
      throw new ApiError(422, `Symbol must be at most ${MAX_SYMBOL_LENGTH} characters`)
    }
    if (!SYMBOL_PATTERN.test(symbol)) {
      throw new ApiError(422, 'Symbol contains characters that are not allowed')
    }

    if ((await countWatchlist(db)) >= WATCHLIST_CAP) {
      const tracked = await listWatchlist(db)
      if (!tracked.includes(symbol)) {
        throw new ApiError(422, `The watchlist is limited to ${WATCHLIST_CAP} symbols`)
      }
    }

    const symbols = await addToWatchlist(db, symbol)
    return Response.json(WatchlistResponseSchema.parse({ symbols }))
  })
}

export const Route = createFileRoute('/api/watchlist')({
  server: {
    handlers: {
      GET: async () => getWatchlist(),
      // An unparseable body becomes `null`, which the handler rejects as a 422 rather
      // than letting the JSON parse error surface as a 500.
      POST: async ({ request }) => postWatchlist(await request.json().catch(() => null)),
    },
  },
})
