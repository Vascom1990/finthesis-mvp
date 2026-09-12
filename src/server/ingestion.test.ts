import { beforeEach, describe, expect, it, vi } from 'vitest'
import cron from 'node-cron'
import { fetchLatestPrice, isYahooLikelyRateLimited } from './providers/yahooFinance'
import { writePayload, readPayload } from './store'
import { settings } from './config'
import {
  INGEST_PRICE_RATE_LIMITED_DELAY_MULTIPLIER,
  INGEST_PRICE_RETRY_BASE_DELAY_MS,
  INGEST_PRICE_RETRY_COUNT,
  ingestYfinancePrices,
  intervalToCronExpression,
  resetDeadTickerStreaksForTests,
  scheduleIngestion,
} from './ingestion'

vi.mock('./providers/yahooFinance', () => ({
  fetchLatestPrice: vi.fn(),
  isYahooLikelyRateLimited: vi.fn(() => false),
}))
vi.mock('./store', () => ({
  writePayload: vi.fn(),
  readPayload: vi.fn(),
}))
vi.mock('./db', () => ({ db: {} }))
vi.mock('node-cron', () => ({
  default: { schedule: vi.fn(() => ({ stop: vi.fn() })) },
}))

// In-memory fake so `writePayload`/`readPayload` behave like the real store, letting
// these tests assert on written data the way test_ingestion.py does via `read_payload`.
function fakeStore() {
  const rows = new Map<
    string,
    { symbol: string; source: string; payloadType: string; data: unknown }
  >()
  vi.mocked(writePayload).mockImplementation(async (_db, input) => {
    const row = {
      symbol: input.symbol,
      source: input.source,
      payloadType: input.payloadType,
      data: input.data,
    }
    rows.set(`${input.symbol}:${input.payloadType}`, row)
    return { id: rows.size, asOf: new Date(), ...row }
  })
  vi.mocked(readPayload).mockImplementation(async (_db, symbol, payloadType) => {
    const row = rows.get(`${symbol}:${payloadType}`)
    return row ? { id: 1, asOf: new Date(), ...row } : null
  })
}

describe('ingestYfinancePrices (ports test_ingestion.py)', () => {
  beforeEach(() => {
    vi.mocked(fetchLatestPrice).mockReset()
    vi.mocked(isYahooLikelyRateLimited).mockReset().mockReturnValue(false)
    vi.mocked(writePayload).mockReset()
    vi.mocked(readPayload).mockReset()
    // Dead-ticker streaks live at module scope and are counted across batches, so they
    // would otherwise leak between tests.
    resetDeadTickerStreaksForTests()
    fakeStore()
  })

  it('writes prices for each ticker', async () => {
    vi.mocked(fetchLatestPrice).mockResolvedValue(150.0)

    const result = await ingestYfinancePrices(['aapl', 'msft'])

    expect(result).toEqual({ written: 2, skipped: 0 })
    // Written in the shape `GET /api/price/{ticker}` rehydrates (PriceResponseSchema);
    // a bare {price} row fails that safeParse, so the ingested row would warm nothing.
    expect((await readPayload({} as never, 'AAPL', 'price'))?.data).toEqual({
      ticker: 'AAPL',
      price: 150.0,
    })
    expect((await readPayload({} as never, 'MSFT', 'price'))?.data).toEqual({
      ticker: 'MSFT',
      price: 150.0,
    })
  })

  it('skips a ticker without a price and writes nothing for it (exhausting retries)', async () => {
    vi.useFakeTimers()
    vi.mocked(fetchLatestPrice).mockResolvedValue(null)

    const promise = ingestYfinancePrices(['aapl'])
    for (let attempt = 0; attempt < INGEST_PRICE_RETRY_COUNT; attempt++) {
      await vi.advanceTimersByTimeAsync(INGEST_PRICE_RETRY_BASE_DELAY_MS * 2 ** attempt)
    }
    const result = await promise

    expect(result).toEqual({ written: 0, skipped: 1 })
    expect(await readPayload({} as never, 'AAPL', 'price')).toBeNull()
    vi.useRealTimers()
  })

  it('one bad ticker does not stop the batch', async () => {
    vi.mocked(fetchLatestPrice).mockImplementation(async (symbol: string) => {
      if (symbol === 'BAD') throw new Error('provider blew up')
      return 100.0
    })

    const result = await ingestYfinancePrices(['good', 'bad'])

    expect(result).toEqual({ written: 1, skipped: 1 })
    expect((await readPayload({} as never, 'GOOD', 'price'))?.data).toEqual({
      ticker: 'GOOD',
      price: 100.0,
    })
  })

  it('retries a rate-limited ticker with backoff and writes it once the retry succeeds (REQ-pcrl-007)', async () => {
    vi.useFakeTimers()
    vi.mocked(fetchLatestPrice).mockResolvedValueOnce(null).mockResolvedValueOnce(150.0)

    const promise = ingestYfinancePrices(['msft'])
    await vi.advanceTimersByTimeAsync(INGEST_PRICE_RETRY_BASE_DELAY_MS)
    const result = await promise

    expect(result).toEqual({ written: 1, skipped: 0 })
    expect(fetchLatestPrice).toHaveBeenCalledTimes(2)
    expect((await readPayload({} as never, 'MSFT', 'price'))?.data).toEqual({
      ticker: 'MSFT',
      price: 150.0,
    })
    vi.useRealTimers()
  })

  it('exhausts the bounded retry count and still counts the ticker as skipped (REQ-pcrl-007)', async () => {
    vi.useFakeTimers()
    vi.mocked(fetchLatestPrice).mockResolvedValue(null)

    const promise = ingestYfinancePrices(['msft'])
    for (let attempt = 0; attempt < INGEST_PRICE_RETRY_COUNT; attempt++) {
      await vi.advanceTimersByTimeAsync(INGEST_PRICE_RETRY_BASE_DELAY_MS * 2 ** attempt)
    }
    const result = await promise

    expect(result).toEqual({ written: 0, skipped: 1 })
    // 1 initial attempt + INGEST_PRICE_RETRY_COUNT retries.
    expect(fetchLatestPrice).toHaveBeenCalledTimes(1 + INGEST_PRICE_RETRY_COUNT)
    vi.useRealTimers()
  })

  async function runFailingBatch(ticker: string) {
    const promise = ingestYfinancePrices([ticker])
    for (let attempt = 0; attempt < INGEST_PRICE_RETRY_COUNT; attempt++) {
      await vi.advanceTimersByTimeAsync(
        INGEST_PRICE_RETRY_BASE_DELAY_MS *
          2 ** attempt *
          INGEST_PRICE_RATE_LIMITED_DELAY_MULTIPLIER,
      )
    }
    return promise
  }

  it('stops spending the retry budget on a ticker that fails every batch', async () => {
    // A delisted/mistyped entry in TRACKED_TICKERS returns null exactly like a throttled
    // call does, so without this it would burn a full retry budget on every tick forever.
    vi.useFakeTimers()
    vi.mocked(fetchLatestPrice).mockResolvedValue(null)

    for (let batch = 0; batch < 3; batch++) await runFailingBatch('dead')
    expect(fetchLatestPrice).toHaveBeenCalledTimes(3 * (1 + INGEST_PRICE_RETRY_COUNT))

    vi.mocked(fetchLatestPrice).mockClear()
    await ingestYfinancePrices(['dead'])

    expect(fetchLatestPrice).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('restores the retry budget for a suppressed ticker after one clean fetch', async () => {
    vi.useFakeTimers()
    vi.mocked(fetchLatestPrice).mockResolvedValue(null)
    for (let batch = 0; batch < 3; batch++) await runFailingBatch('flaky')

    vi.mocked(fetchLatestPrice).mockResolvedValue(150.0)
    await ingestYfinancePrices(['flaky'])

    vi.mocked(fetchLatestPrice).mockReset().mockResolvedValue(null)
    await runFailingBatch('flaky')

    expect(fetchLatestPrice).toHaveBeenCalledTimes(1 + INGEST_PRICE_RETRY_COUNT)
    vi.useRealTimers()
  })

  it('widens the retry spacing while Yahoo looks throttled', async () => {
    vi.useFakeTimers()
    vi.mocked(isYahooLikelyRateLimited).mockReturnValue(true)
    vi.mocked(fetchLatestPrice).mockResolvedValueOnce(null).mockResolvedValueOnce(150.0)

    const promise = ingestYfinancePrices(['msft'])
    // The un-multiplied delay is now below the jitter floor of the widened one, so the
    // retry must not have fired yet.
    await vi.advanceTimersByTimeAsync(INGEST_PRICE_RETRY_BASE_DELAY_MS)
    expect(fetchLatestPrice).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(
      INGEST_PRICE_RETRY_BASE_DELAY_MS * INGEST_PRICE_RATE_LIMITED_DELAY_MULTIPLIER,
    )
    await expect(promise).resolves.toEqual({ written: 1, skipped: 0 })
    vi.useRealTimers()
  })

  it('stops retrying once the abort signal fires, so shutdown is not held by a sleep', async () => {
    vi.useFakeTimers()
    vi.mocked(fetchLatestPrice).mockResolvedValue(null)
    const controller = new AbortController()

    const promise = ingestYfinancePrices(['aapl'], undefined, controller.signal)
    controller.abort()
    const result = await promise

    expect(result).toEqual({ written: 0, skipped: 1 })
    expect(fetchLatestPrice).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

describe('intervalToCronExpression', () => {
  it('maps a sub-hour interval to a minutes-field step', () => {
    expect(intervalToCronExpression(15)).toBe('*/15 * * * *')
  })

  it('maps the default 60-minute interval to an hourly cron (every hour on the hour)', () => {
    expect(intervalToCronExpression(60)).toBe('0 */1 * * *')
  })
})

describe('scheduleIngestion (INGEST-01/02 gate)', () => {
  const originalIngestEnabled = settings.ingestEnabled

  it('does not schedule a job when ingestion is disabled (the default)', () => {
    settings.ingestEnabled = false

    const task = scheduleIngestion()

    expect(task).toBeNull()
    expect(cron.schedule).not.toHaveBeenCalled()
    settings.ingestEnabled = originalIngestEnabled
  })

  it('registers the yfinance-prices job (single-instance, noOverlap) when enabled', () => {
    settings.ingestEnabled = true

    const task = scheduleIngestion()

    expect(task).not.toBeNull()
    expect(cron.schedule).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Function),
      expect.objectContaining({ name: 'yfinance-prices', noOverlap: true }),
    )
    settings.ingestEnabled = originalIngestEnabled
  })

  it('wires an abort signal through to a batch tick, so calling abort() stops its retries (finding 87-3)', async () => {
    vi.useFakeTimers()
    settings.ingestEnabled = true
    vi.mocked(fetchLatestPrice).mockReset().mockResolvedValue(null)
    vi.mocked(isYahooLikelyRateLimited).mockReset().mockReturnValue(false)
    resetDeadTickerStreaksForTests()

    const schedule = scheduleIngestion()
    expect(schedule).not.toBeNull()

    // Simulate node-cron firing a tick: run the callback it was scheduled with. Abort
    // immediately after, before the in-flight fetch's microtask resolves — same ordering
    // as `ingestYfinancePrices`'s own direct abort test above — so if `scheduleIngestion`
    // didn't wire its controller's signal through, this would run to full exhaustion
    // (1 + INGEST_PRICE_RETRY_COUNT calls) instead of stopping after the first.
    const tick = vi.mocked(cron.schedule).mock.calls.at(-1)?.[1] as () => void
    tick()
    schedule!.abort()
    await vi.advanceTimersByTimeAsync(
      INGEST_PRICE_RETRY_BASE_DELAY_MS * 2 ** (INGEST_PRICE_RETRY_COUNT + 2),
    )

    expect(fetchLatestPrice).toHaveBeenCalledTimes(1)

    settings.ingestEnabled = originalIngestEnabled
    vi.useRealTimers()
  })
})
