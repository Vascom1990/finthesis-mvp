// Drizzle client (pooled `pg`) + the single normalized cache table.
//
// Kept independent of `config.ts` (added in tasks.md T3, after this file) so the schema
// has no circular/forward dependency during scaffold; `config.ts` becomes the single env
// entry point for the rest of the app once it lands. The pool itself is sized for a
// long-lived Node process at tasks.md T26 (Phase 4).
import { pgTable, serial, varchar, timestamp, jsonb, unique } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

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

const pool = new Pool({ connectionString: process.env.DATABASE_URL })

export const db = drizzle({ client: pool, schema: { cachedPayloads } })
