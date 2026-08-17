// Data-module tests derived from spec.md P1 ACs 1/2/3/6 and the listed edge cases
// (dedupe, insertion order, delete-absent no-op, concurrent identical adds).
// Runs against the real generated migration via the PGlite harness, so `ON CONFLICT`
// and the `uq_watchlist_symbol` constraint behave exactly as they do in production.
import { afterEach, describe, expect, it } from 'vitest'
import { count } from 'drizzle-orm'
import { watchlist } from './db'
import {
  addToWatchlist,
  countWatchlist,
  listWatchlist,
  removeFromWatchlist,
} from './watchlist'
import { createTestDb, type TestDb } from '../test/db'

describe('watchlist store', () => {
  let close: () => Promise<void>

  afterEach(async () => {
    await close?.()
  })

  async function setup() {
    const harness = await createTestDb()
    close = harness.close
    return harness.db as TestDb
  }

  async function rowCount(db: TestDb) {
    const rows = await db.select({ value: count() }).from(watchlist)
    return rows[0].value
  }

  it('returns an empty list when nothing is tracked (AC1)', async () => {
    const db = await setup()

    expect(await listWatchlist(db)).toEqual([])
  })

  it('adds a symbol and returns the updated list (AC2)', async () => {
    const db = await setup()

    expect(await addToWatchlist(db, 'AAPL')).toEqual(['AAPL'])
    expect(await listWatchlist(db)).toEqual(['AAPL'])
  })

  it('returns symbols in insertion order, oldest-first (AC1)', async () => {
    const db = await setup()

    await addToWatchlist(db, 'MSFT')
    await addToWatchlist(db, 'AAPL')
    await addToWatchlist(db, 'TSLA')

    expect(await listWatchlist(db)).toEqual(['MSFT', 'AAPL', 'TSLA'])
  })

  it('is idempotent — a duplicate add creates no second row (AC3)', async () => {
    const db = await setup()

    await addToWatchlist(db, 'AAPL')
    const afterDuplicate = await addToWatchlist(db, 'AAPL')

    expect(afterDuplicate).toEqual(['AAPL'])
    expect(await rowCount(db)).toBe(1)
  })

  it('removes a tracked symbol and returns the updated list (AC6)', async () => {
    const db = await setup()
    await addToWatchlist(db, 'MSFT')
    await addToWatchlist(db, 'AAPL')

    expect(await removeFromWatchlist(db, 'MSFT')).toEqual(['AAPL'])
    expect(await rowCount(db)).toBe(1)
  })

  it('removing an absent symbol is a no-op returning the unchanged list (AC6)', async () => {
    const db = await setup()
    await addToWatchlist(db, 'AAPL')

    expect(await removeFromWatchlist(db, 'NFLX')).toEqual(['AAPL'])
    expect(await rowCount(db)).toBe(1)
  })

  it('collapses two concurrent identical adds into exactly one row (edge case)', async () => {
    const db = await setup()

    await Promise.all([addToWatchlist(db, 'AAPL'), addToWatchlist(db, 'AAPL')])

    expect(await rowCount(db)).toBe(1)
    expect(await listWatchlist(db)).toEqual(['AAPL'])
  })

  it('counts the tracked symbols for the soft-cap check (AC5 input)', async () => {
    const db = await setup()
    expect(await countWatchlist(db)).toBe(0)

    await addToWatchlist(db, 'AAPL')
    await addToWatchlist(db, 'MSFT')

    expect(await countWatchlist(db)).toBe(2)
  })
})
