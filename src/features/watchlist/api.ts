import { deleteJson, getJson, postJson } from '@/lib/http'

/** Mirrors the API's `WatchlistResponseSchema`. Symbols are in insertion order. */
export interface WatchlistResponse {
  symbols: string[]
}

/** Fetches the tracked symbols. An empty watchlist resolves to `{ symbols: [] }`. */
export async function getWatchlist(): Promise<WatchlistResponse> {
  return getJson<WatchlistResponse>('/api/watchlist')
}

/**
 * Adds a symbol and resolves to the full updated list, so callers render from the
 * response instead of refetching. Rejects with `ApiRequestError` when the server
 * rejects the symbol (empty, too long, or past the cap).
 */
export async function addWatchlist(symbol: string): Promise<WatchlistResponse> {
  return postJson<WatchlistResponse>('/api/watchlist', { symbol })
}

/**
 * Removes a symbol and resolves to the full updated list. Removing an untracked symbol
 * succeeds as a no-op. Symbols are free text, so the path segment is encoded.
 */
export async function removeWatchlist(symbol: string): Promise<WatchlistResponse> {
  return deleteJson<WatchlistResponse>(`/api/watchlist/${encodeURIComponent(symbol)}`)
}
