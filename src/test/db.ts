// Hermetic test-DB harness (tasks.md T7 / spec.md Assumptions "DB parity in tests").
//
// Mirrors what backend/conftest.py does with an in-memory SQLite engine + StaticPool: a
// fresh, disposable database per test, no real Neon/network involved. We use PGlite
// (in-process Postgres compiled to WASM) instead of SQLite so the dialect matches
// production exactly — real jsonb, real `ON CONFLICT`, real timestamptz — which SQLite
// cannot emulate faithfully (see design.md §3.7 for the option comparison).
import { PGlite } from '@electric-sql/pglite'
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { cachedPayloads, watchlist } from '@/server/db'

export type TestDb = PgliteDatabase<{
  cachedPayloads: typeof cachedPayloads
  watchlist: typeof watchlist
}>

/**
 * Create a fresh in-memory Postgres-compatible database with the real generated
 * migrations applied (drizzle/*.sql — the same files T2 produced and production runs).
 * Each call is fully isolated: no state is shared across tests.
 */
export async function createTestDb(): Promise<{ db: TestDb; close: () => Promise<void> }> {
  const client = new PGlite()
  const db = drizzle({ client, schema: { cachedPayloads, watchlist } })
  await migrate(db, { migrationsFolder: './drizzle' })
  return { db, close: () => client.close() }
}
