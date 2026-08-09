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
import { fetchLatestPrice } from './providers/yahooFinance'
import { writePayload, type StoreDb } from './store'
import { db } from './db'
import { settings } from './config'
import { logger } from './logger'
import { withBackoff } from './rateLimit'

export interface IngestResult {
  written: number
  skipped: number
}

// Bounded backoff/retry for a per-ticker price fetch (REQ-pcrl-007): unlike live routes
// (which fail fast per context.md's "Retry/backoff scope" decision), this batch job has
// no request-latency deadline, so a rate-limited/failed fetch gets a few exponentially-
// spaced retries before the ticker counts as skipped. Yahoo exposes no formal per-call
// rate-limit signal (REQ-pcrl-006's heuristic), so any failed attempt (`null`) here is a
// retry candidate.
export const INGEST_PRICE_RETRY_COUNT = 2
export const INGEST_PRICE_RETRY_BASE_DELAY_MS = 500

/**
 * Cache the latest yfinance price for each ticker. Returns `{written, skipped}`.
 *
 * One ticker failing (no data or an unexpected error) is logged and skipped; the rest of
 * the batch still runs.
 */
export async function ingestYfinancePrices(
  tickers: readonly string[],
  database: StoreDb = db,
): Promise<IngestResult> {
  let written = 0
  let skipped = 0
  for (const raw of tickers) {
    const symbol = normalizeTicker(raw)
    try {
      const price = await withBackoff(
        () => fetchLatestPrice(symbol),
        (result) => result === null,
        { retries: INGEST_PRICE_RETRY_COUNT, baseDelayMs: INGEST_PRICE_RETRY_BASE_DELAY_MS },
      )
      if (price === null) {
        logger.warn('ingest[yfinance]: no price, skipping', { symbol })
        skipped++
        continue
      }
      await writePayload(database, {
        symbol,
        source: 'yfinance',
        payloadType: 'price',
        data: { price },
      })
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

/**
 * Start the yfinance-prices ingestion job on a node-cron schedule, gated by
 * `settings.ingestEnabled`. Single-instance (`noOverlap`), started once from the Nitro
 * startup plugin (server/plugins/ingestion.ts). Returns `null` when disabled, so no
 * timer runs in dev/tests by default.
 */
export function scheduleIngestion(): ScheduledTask | null {
  if (!settings.ingestEnabled) return null

  const task = cron.schedule(
    intervalToCronExpression(settings.ingestIntervalMinutes),
    () => {
      void ingestYfinancePrices(settings.trackedTickers)
    },
    { name: 'yfinance-prices', noOverlap: true },
  )
  logger.info('Ingestion scheduler started', {
    tickers: settings.trackedTickers.length,
    intervalMinutes: settings.ingestIntervalMinutes,
  })
  return task
}
