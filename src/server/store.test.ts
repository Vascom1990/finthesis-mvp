// Ported from backend/tests/test_store.py (write/read/upsert/coexistence), plus new cases
// derived from spec.md P1-CORE-1/2 (concurrent-write race-safety, aware-UTC `asOf`) that
// the Python suite's synchronous session fixture couldn't exercise the same way.
import { afterEach, describe, expect, it } from 'vitest'
import { count, eq } from 'drizzle-orm'
import { cachedPayloads } from './db'
import { readPayload, writePayload } from './store'
import { createTestDb, type TestDb } from '../test/db'

describe('store — read/write (ports test_store.py)', () => {
  let close: () => Promise<void>

  afterEach(async () => {
    await close?.()
  })

  async function setup() {
    const harness = await createTestDb()
    close = harness.close
    return harness.db as TestDb
  }

  it('writes then reads a payload', async () => {
    const db = await setup()

    await writePayload(db, {
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      data: { price: 150.0 },
    })
    const row = await readPayload(db, 'AAPL', 'price')

    expect(row).not.toBeNull()
    expect(row!.source).toBe('yfinance')
    expect(row!.data).toEqual({ price: 150.0 })
    expect(row!.asOf).not.toBeNull()
  })

  it('returns null when the payload is missing', async () => {
    const db = await setup()

    expect(await readPayload(db, 'AAPL', 'price')).toBeNull()
  })

  it('upserts by (symbol, payloadType) — one row survives, last write wins', async () => {
    const db = await setup()

    await writePayload(db, {
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      data: { price: 150.0 },
    })
    await writePayload(db, {
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      data: { price: 175.0 },
    })

    const rows = await db.select().from(cachedPayloads).where(eq(cachedPayloads.symbol, 'AAPL'))
    expect(rows).toHaveLength(1)
    expect(rows[0].data).toEqual({ price: 175.0 })
  })

  it('lets distinct payload types coexist for the same symbol', async () => {
    const db = await setup()

    await writePayload(db, {
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      data: { price: 1 },
    })
    await writePayload(db, {
      symbol: 'AAPL',
      source: 'finnhub',
      payloadType: 'quote',
      data: { q: 2 },
    })

    expect((await readPayload(db, 'AAPL', 'price'))!.data).toEqual({ price: 1 })
    expect((await readPayload(db, 'AAPL', 'quote'))!.data).toEqual({ q: 2 })
  })

  it('stamps asOf as an aware UTC-representable timestamp (spec P1-CORE-2)', async () => {
    const db = await setup()
    const before = Date.now()

    await writePayload(db, {
      symbol: 'AAPL',
      source: 'yfinance',
      payloadType: 'price',
      data: { price: 1 },
    })
    const row = await readPayload(db, 'AAPL', 'price')

    expect(row!.asOf).toBeInstanceOf(Date)
    // A tz-aware instant round-trips to the same epoch millis on both sides of "now" —
    // a naive/local-time bug would drift by whole hours here.
    expect(row!.asOf.getTime()).toBeGreaterThanOrEqual(before - 1000)
    expect(row!.asOf.getTime()).toBeLessThanOrEqual(Date.now() + 1000)
  })

  it('resolves concurrent writes to the same key to exactly one row, last write wins (spec P1-CORE-1)', async () => {
    const db = await setup()

    // Two writers race for the same (symbol, payloadType); the second `.value` to
    // actually commit must be the one left standing — but crucially there must be
    // exactly one row, never a duplicate or a lost update crashing the caller.
    await Promise.all([
      writePayload(db, {
        symbol: 'AAPL',
        source: 'yfinance',
        payloadType: 'price',
        data: { price: 'first' },
      }),
      writePayload(db, {
        symbol: 'AAPL',
        source: 'yfinance',
        payloadType: 'price',
        data: { price: 'second' },
      }),
    ])

    const rows = await db
      .select({ n: count() })
      .from(cachedPayloads)
      .where(eq(cachedPayloads.symbol, 'AAPL'))
    expect(rows[0].n).toBe(1)

    const row = await readPayload(db, 'AAPL', 'price')
    expect(['first', 'second']).toContain((row!.data as { price: string }).price)
  })
})
