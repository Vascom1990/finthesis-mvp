import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkHealth } from './health'
import { createTestDb, type TestDb } from '../test/db'

describe('GET /health', () => {
  let close: (() => Promise<void>) | undefined

  afterEach(async () => {
    await close?.()
    close = undefined
    vi.restoreAllMocks()
  })

  it('reports {status: "ok", db: "ok"} when the DB is reachable', async () => {
    const harness = await createTestDb()
    close = harness.close

    const response = await checkHealth(harness.db as TestDb)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok', db: 'ok' })
  })

  it('reports {status: "degraded", db: "error"} with a 503 when the DB is unreachable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const brokenDb = {
      execute: vi.fn().mockRejectedValue(new Error('connection refused')),
    } as unknown as TestDb

    const response = await checkHealth(brokenDb)

    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ status: 'degraded', db: 'error' })
  })
})
