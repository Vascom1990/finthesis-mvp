// Drizzle client (pooled `pg`) + the single normalized cache table.
//
// The pool is sized for a long-lived Node process (tasks.md T26, Phase 4): the server
// opens a handful of connections once at boot and reuses them for the process lifetime,
// rather than connecting/disconnecting per request. `max` bounds how many concurrent
// connections this single instance can hold open against Neon; `idleTimeoutMillis` lets
// unused connections above the low-water mark close instead of sitting open forever;
// `connectionTimeoutMillis` fails fast (rather than hanging) if Neon can't hand out a
// connection in time.
import { pgTable, serial, varchar, timestamp, jsonb, unique } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { settings } from './config'

// One cached payload per (symbol, payload_type); writes upsert this row.
// Mirrors backend/store.py's `CachedPayload` model 1:1.
export const cachedPayloads = pgTable(
  'cached_payloads',
  {
    id: serial('id').primaryKey(),
    symbol: varchar('symbol', { length: 32 }).notNull(),
    source: varchar('source', { length: 32 }).notNull(),
    payloadType: varchar('payload_type', { length: 32 }).notNull(),
    asOf: timestamp('as_of', { withTimezone: true }).notNull(),
    data: jsonb('data').notNull(),
  },
  (table) => [unique('uq_symbol_payload_type').on(table.symbol, table.payloadType)],
)

// The globally shared set of tracked symbols (no user column — the app has no auth/user
// concept, see .specs/STATE.md AD-016). `symbol` is unique so a concurrent duplicate add
// collapses to one row via `onConflictDoNothing`; `created_at` gives a stable insertion order.
export const watchlist = pgTable(
  'watchlist',
  {
    id: serial('id').primaryKey(),
    symbol: varchar('symbol', { length: 32 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('uq_watchlist_symbol').on(table.symbol)],
)

const pool = new Pool({
  connectionString: settings.databaseUrl,
  // Long-lived-process pool sizing (DEPLOY-03): reused across requests, never
  // opened/closed per request.
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
})

export const db = drizzle({ client: pool, schema: { cachedPayloads, watchlist } })
