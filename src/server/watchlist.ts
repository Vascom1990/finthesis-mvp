// Persistence for the globally shared watchlist (design.md "server/watchlist.ts").
//
// Deliberately thin: normalization, validation and the soft-cap live in the route layer,
// so this module stays a straight read/write surface over the `watchlist` table. Callers
// pass symbols already normalized by `normalizeTicker`.
import { asc, count, eq } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { watchlist } from './db'

// Same driver-agnostic shape as store.ts's `StoreDb`: accepts either the pooled production
// client (node-postgres) or the PGlite test harness, both of which extend `PgDatabase`.
export type WatchlistDb<THKT extends PgQueryResultHKT = PgQueryResultHKT> = PgDatabase<
  THKT,
  { watchlist: typeof watchlist }
>

/**
 * Symbols in insertion order, oldest-first (spec.md AC1).
 *
 * `created_at` defaults to `now()`, which is the *transaction* timestamp — rows written in
 * one transaction share it — so `id` breaks ties and keeps the order deterministic.
 */
export async function listWatchlist(db: WatchlistDb): Promise<string[]> {
  const rows = await db
    .select({ symbol: watchlist.symbol })
    .from(watchlist)
    .orderBy(asc(watchlist.createdAt), asc(watchlist.id))
  return rows.map((row) => row.symbol)
}

/**
 * Add `symbol` and return the updated list.
 *
 * Idempotent and race-safe: `onConflictDoNothing` against the `uq_watchlist_symbol`
 * constraint lets the database resolve two concurrent identical adds into one row
 * (spec.md AC3 + the concurrent-add edge case), mirroring store.ts's upsert.
 */
export async function addToWatchlist(db: WatchlistDb, symbol: string): Promise<string[]> {
  await db.insert(watchlist).values({ symbol }).onConflictDoNothing({ target: watchlist.symbol })
  return listWatchlist(db)
}

/** Remove `symbol` if present (a no-op otherwise, AC6) and return the updated list. */
export async function removeFromWatchlist(db: WatchlistDb, symbol: string): Promise<string[]> {
  await db.delete(watchlist).where(eq(watchlist.symbol, symbol))
  return listWatchlist(db)
}

/** Number of tracked symbols — the route's soft-cap check (AC5). */
export async function countWatchlist(db: WatchlistDb): Promise<number> {
  const rows = await db.select({ value: count() }).from(watchlist)
  return rows[0]?.value ?? 0
}
