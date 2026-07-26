// Smoke test for the hermetic test-DB harness (tasks.md T7 "Done when": a trivial
// Drizzle read/write test passes against the harness, and — by applying the real
// generated migration — that T2's migration "applies cleanly" against a real
// Postgres-compatible dialect, not just that drizzle-kit could emit SQL for it).
import { describe, expect, it, afterEach } from 'vitest'
import { eq, and } from 'drizzle-orm'
import { cachedPayloads } from '@/server/db'
import { createTestDb, type TestDb } from './db'

describe('hermetic test-DB harness (pglite)', () => {
  let close: () => Promise<void>

  afterEach(async () => {
    await close?.()
  })

  it('applies the generated migration and round-trips a write/read', async () => {
    const harness = await createTestDb()
    const db: TestDb = harness.db
    close = harness.close

    await db.insert(cachedPayloads).values({
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      asOf: new Date(),
      data: { price: 150.0 },
    })

    const rows = await db
      .select()
      .from(cachedPayloads)
      .where(and(eq(cachedPayloads.symbol, 'AAPL'), eq(cachedPayloads.payloadType, 'price')))

    expect(rows).toHaveLength(1)
    expect(rows[0].data).toEqual({ price: 150.0 })
    expect(rows[0].source).toBe('yfinance')
  })

  it('enforces the unique (symbol, payload_type) constraint from the migration', async () => {
    const harness = await createTestDb()
    const db: TestDb = harness.db
    close = harness.close

    await db.insert(cachedPayloads).values({
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      asOf: new Date(),
      data: { price: 1 },
    })

    await expect(
      db.insert(cachedPayloads).values({
        symbol: 'AAPL',
        source: 'yfinance',
        payloadType: 'price',
        asOf: new Date(),
        data: { price: 2 },
      }),
    ).rejects.toThrow()
  })

  it('isolates state between fresh harness instances', async () => {
    const first = await createTestDb()
    await first.db.insert(cachedPayloads).values({
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      asOf: new Date(),
      data: { price: 1 },
    })
    await first.close()

    const second = await createTestDb()
    close = second.close
    const rows = await second.db.select().from(cachedPayloads)
    expect(rows).toHaveLength(0)
  })
})
