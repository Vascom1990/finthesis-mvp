// Scheduled ingestion jobs — ports backend/ingestion.py.
//
// Each job pulls the tracked-ticker set from its source, normalizes, and writes to the
// cache store. Per-ticker errors are logged and skipped so one bad symbol/source can't
// fail the batch.
//
// Only the yfinance job exists today (the only implemented provider); more jobs are
// added alongside their provider modules. The scheduler is started only when
// `settings.ingestEnabled` (see `scheduleIngestion`), so local dev / tests never hit
// providers on a timer.
import cron, { type ScheduledTask } from 'node-cron'
import { normalizeTicker } from './providers'
import { fetchLatestPrice, isYahooLikelyRateLimited } from './providers/yahooFinance'
import { type StoreDb } from './store'
import { writePricePayload } from './priceCache'
import { db } from './db'
import { settings } from './config'
import { logger } from './logger'
import { RateLimitTracker, withBackoff } from './rateLimit'

export interface IngestResult {
  written: number
  skipped: number
}

// Bounded backoff/retry for a per-ticker price fetch (REQ-pcrl-007): unlike live routes
// (which fail fast per context.md's "Retry/backoff scope" decision), this batch job has
// no request-latency deadline, so a rate-limited/failed fetch gets a few exponentially-
// spaced retries before the ticker counts as skipped. Yahoo exposes no formal per-call
// rate-limit signal (REQ-pcrl-006's heuristic), so a failed attempt (`null`) is a retry
// candidate — except for the persistently-dead tickers filtered out below.
export const INGEST_PRICE_RETRY_COUNT = 2
export const INGEST_PRICE_RETRY_BASE_DELAY_MS = 500

// When Yahoo's heuristic detector says we're probably being throttled, retrying on the
// normal schedule adds load to the exact condition the retry is meant to survive. Widen
// the base delay instead — the batch has no latency deadline to protect.
export const INGEST_PRICE_RATE_LIMITED_DELAY_MULTIPLIER = 4

// `fetchLatestPrice` returns `null` both for a throttled call and for a ticker that will
// never resolve (delisted, mistyped in TRACKED_TICKERS). Retrying the latter costs a full
// retry budget on every batch tick, forever — the opposite of what a rate-limit ticket
// wants. Tickers that fail every attempt of this many consecutive batches stop consuming
// retries until one clean fetch earns the budget back. Counted across batches, in-process
// only (reset on restart), reusing the same streak primitive as the provider detectors.
const deadTickers = new RateLimitTracker()

/** Test-only: drop the cross-batch dead-ticker streaks so tests don't leak state. */
export function resetDeadTickerStreaksForTests(): void {
  deadTickers.clear()
}

/**
 * Cache the latest yfinance price for each ticker. Returns `{written, skipped}`.
 *
 * One ticker failing (no data or an unexpected error) is logged and skipped; the rest of
 * the batch still runs. `signal` aborts the waits between retries so a shutdown isn't
 * held up by a sleeping batch.
 */
export async function ingestYfinancePrices(
  tickers: readonly string[],
  database: StoreDb = db,
  signal?: AbortSignal,
): Promise<IngestResult> {
  let written = 0
  let skipped = 0
  for (const raw of tickers) {
    const symbol = normalizeTicker(raw)
    try {
      const baseDelayMs = isYahooLikelyRateLimited('quote')
        ? INGEST_PRICE_RETRY_BASE_DELAY_MS * INGEST_PRICE_RATE_LIMITED_DELAY_MULTIPLIER
        : INGEST_PRICE_RETRY_BASE_DELAY_MS
      const price = await withBackoff(
        () => fetchLatestPrice(symbol),
        // A symbol that has failed every recent batch is treated as permanently dead
        // rather than throttled, so it stops spending the retry budget.
        (result) => result === null && !deadTickers.isLikelyRateLimited(symbol),
        { retries: INGEST_PRICE_RETRY_COUNT, baseDelayMs, signal },
      )
      if (price === null) {
        deadTickers.recordFailure(symbol)
        logger.warn('ingest[yfinance]: no price, skipping', { symbol })
        skipped++
        continue
      }
      deadTickers.recordSuccess(symbol)
      // Written through the shared price writer so the row stays readable by
      // `GET /api/price/{ticker}`'s cache-aside path (see priceCache.ts).
      await writePricePayload(database, symbol, price)
      written++
    } catch (err) {
      logger.error('ingest[yfinance]: failed', {
        symbol,
        error: err instanceof Error ? err.message : String(err),
      })
      skipped++
    }
  }
  logger.info('ingest[yfinance]: batch complete', { written, skipped })
  return { written, skipped }
}

/**
 * Translate an interval in minutes to the closest node-cron expression.
 *
 * node-cron has no native "every N minutes" trigger (unlike APScheduler's
 * `trigger="interval"`), so an interval under an hour maps to a minutes-field step
 * (a "star-slash-N" minutes pattern); an exact multiple of an hour maps to an
 * hours-field step (matching the default 60-minute interval to "every hour on the hour").
 */
export function intervalToCronExpression(minutes: number): string {
  if (minutes < 60) return `*/${minutes} * * * *`
  if (minutes % 60 === 0) return `0 */${Math.floor(minutes / 60)} * * *`
  return `*/${minutes % 60} * * * *`
}

export interface IngestionSchedule {
  task: ScheduledTask
  /**
   * Aborts the `AbortSignal` shared by every batch tick this schedule runs, so a
   * shutdown mid-batch doesn't sit through `withBackoff`'s sleeping retries (finding
   * 87-3). Safe to call more than once and after the task has stopped.
   */
  abort: () => void
}

/**
 * Start the yfinance-prices ingestion job on a node-cron schedule, gated by
 * `settings.ingestEnabled`. Single-instance (`noOverlap`), started once from the Nitro
 * startup plugin (server/plugins/ingestion.ts). Returns `null` when disabled, so no
 * timer runs in dev/tests by default.
 */
export function scheduleIngestion(): IngestionSchedule | null {
  if (!settings.ingestEnabled) return null

  // One controller for the life of this schedule: every tick's batch shares it, so
  // `abort()` (wired to the Nitro `close` hook) stops whichever batch is currently
  // sleeping between retries, rather than letting shutdown wait it out.
  const controller = new AbortController()
  const task = cron.schedule(
    intervalToCronExpression(settings.ingestIntervalMinutes),
    () => {
      void ingestYfinancePrices(settings.trackedTickers, db, controller.signal)
    },
    { name: 'yfinance-prices', noOverlap: true },
  )
  logger.info('Ingestion scheduler started', {
    tickers: settings.trackedTickers.length,
    intervalMinutes: settings.ingestIntervalMinutes,
  })
  return { task, abort: () => controller.abort() }
}
