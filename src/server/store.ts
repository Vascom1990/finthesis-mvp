// Normalized cache store — ports backend/store.py.
//
// One provider-agnostic table holds the latest payload per (symbol, payload_type):
//
//     symbol, source, as_of, payload_type, data{}
//
// No vendor-specific JSON shape leaks past this layer. `data` is opaque JSON whose shape
// is owned by whichever caller writes that `payload_type`.
import { and, eq, sql } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { cachedPayloads } from './db'

// Accepts either the pooled production client (drizzle-orm/node-postgres) or the pglite
// test harness (drizzle-orm/pglite) — both extend Drizzle's shared `PgDatabase` query
// builder base, so store.ts stays driver-agnostic (mirrors store.py taking a plain
// SQLAlchemy `Session` regardless of which engine created it). The query-result HKT
// differs per driver, so it stays generic here rather than pinned to one.
export type StoreDb<THKT extends PgQueryResultHKT = PgQueryResultHKT> = PgDatabase<
  THKT,
  { cachedPayloads: typeof cachedPayloads }
>

export interface CachedPayload {
  id: number
  symbol: string
  source: string
  payloadType: string
  asOf: Date
  data: unknown
}

/** Return the cached payload for (symbol, payloadType), or `null` if absent. */
export async function readPayload(
  db: StoreDb,
  symbol: string,
  payloadType: string,
): Promise<CachedPayload | null> {
  const rows = await db
    .select()
    .from(cachedPayloads)
    .where(and(eq(cachedPayloads.symbol, symbol), eq(cachedPayloads.payloadType, payloadType)))
    .limit(1)
  return rows[0] ?? null
}

export interface WritePayloadInput {
  symbol: string
  source: string
  payloadType: string
  data: unknown
}

/**
 * Upsert the latest payload for (symbol, payloadType) and stamp `asOf` now.
 *
 * Concurrency-safe: `insert(...).onConflictDoUpdate(...)` is a single atomic statement
 * against the `uq_symbol_payload_type` unique constraint — the database itself resolves
 * the race between two concurrent writers for the same key, so exactly one row exists
 * afterward with the last write's data. Same end-state guarantee as store.py's
 * read-then-insert-catch-IntegrityError-then-update path, collapsed to one statement.
 */
export async function writePayload(db: StoreDb, input: WritePayloadInput): Promise<CachedPayload> {
  const asOf = new Date()
  const rows = await db
    .insert(cachedPayloads)
    .values({
      symbol: input.symbol,
      source: input.source,
      payloadType: input.payloadType,
      asOf,
      data: input.data,
    })
    .onConflictDoUpdate({
      target: [cachedPayloads.symbol, cachedPayloads.payloadType],
      set: { source: input.source, asOf, data: input.data },
    })
    .returning()
  return rows[0]
}

/** True if `db` can round-trip a trivial query — used by `GET /health` (F51). */
export async function pingDb(db: StoreDb): Promise<boolean> {
  await db.execute(sql`select 1`)
  return true
}
