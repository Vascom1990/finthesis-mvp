// Rate-limit classification + bounded backoff, shared by every provider client.
//
// Two independent detection mechanisms, since the provider classes expose different
// signals (see design.md's "Rate-limit classification as a separate module" decision):
//   - Explicit: `isRateLimitStatus` — Finnhub documents 429 on its free tier.
//   - Heuristic: `RateLimitTracker` — Yahoo Finance and SEC EDGAR expose no formal
//     rate-limit signal, so a streak of consecutive failures is treated as a possible
//     rate-limit condition instead.
// `withBackoff` retries an async thunk with exponential delay while its result is
// classified as a rate-limited failure — wired into `ingestion.ts`'s batch job only;
// live routes fail fast (context.md's "Retry/backoff scope" decision).
import { logger } from './logger'

/** True if `status` is Finnhub's documented rate-limit status code. */
export function isRateLimitStatus(status: number | null): boolean {
  return status === 429
}

// Consecutive failures for a tracked key that cross this streak are classified as a
// possible rate limit — a soft signal for logging/backoff decisions, not a hard
// circuit breaker. No persistence: state resets on process restart.
export const RATE_LIMIT_STREAK_THRESHOLD = 3

/**
 * Per-key consecutive-failure counter. `recordFailure(key)` returns `true` once the
 * streak reaches `RATE_LIMIT_STREAK_THRESHOLD`, classifying it as a possible rate limit
 * distinct from a one-off failure. `recordSuccess(key)` resets the streak. Each key is
 * tracked independently — see `createProviderRateLimit` for the key scheme providers use.
 */
export class RateLimitTracker {
  private readonly streaks = new Map<string, number>()

  /**
   * Records a failure for `key`; returns whether the streak just crossed the threshold
   * (i.e. this failure is the one that reached it, not every failure at or beyond it —
   * that keeps the caller's log trigger a one-shot per streak instead of firing on every
   * subsequent failure. Use `isLikelyRateLimited` for an ongoing classification.)
   */
  recordFailure(key: string): boolean {
    const streak = (this.streaks.get(key) ?? 0) + 1
    this.streaks.set(key, streak)
    return streak === RATE_LIMIT_STREAK_THRESHOLD
  }

  /** Records a success for `key`, resetting its consecutive-failure streak. */
  recordSuccess(key: string): void {
    this.streaks.delete(key)
  }

  /** Current classification for `key`, without recording anything. */
  isLikelyRateLimited(key: string): boolean {
    return (this.streaks.get(key) ?? 0) >= RATE_LIMIT_STREAK_THRESHOLD
  }

  /** True if *any* tracked key is currently over the threshold. */
  isAnyLikelyRateLimited(): boolean {
    for (const streak of this.streaks.values()) {
      if (streak >= RATE_LIMIT_STREAK_THRESHOLD) return true
    }
    return false
  }

  /** Drops every streak. */
  clear(): void {
    this.streaks.clear()
  }
}

/**
 * A provider's heuristic rate-limit detector: the streak bookkeeping plus the warning
 * log, bound to one provider name.
 *
 * Two complementary streaks are kept, and a warning fires when *either* crosses the
 * threshold:
 *
 *   - **Per-operation** (`${provider}:${op}`) — catches a throttle concentrated on one
 *     endpoint. Necessary because a provider's calls are not interchangeable in volume:
 *     Yahoo's `search` op backs autocomplete and is deliberately uncached, so it runs
 *     orders of magnitude more often than `quote`. On a provider-wide streak alone, a
 *     single successful keystroke would reset the streak that price failures were
 *     accumulating and the detector would essentially never fire.
 *   - **Provider-wide** (`${provider}`) — catches a throttle spread thinly across several
 *     endpoints, none of which reaches the threshold on its own. This is the normal shape
 *     for SEC EDGAR, where one user request walks `tickers` → `submissions` → document.
 *
 * Neither subsumes the other: the wide streak is the one `search` successes can mask, and
 * the per-op streak is the one a spread-out throttle never trips.
 */
export interface ProviderRateLimit {
  /** Records a successful call to `op`, resetting that op's streak. */
  recordSuccess(op: string): void
  /** Records a failed call to `op`, warning once the streak crosses the threshold. */
  recordFailure(op: string): void
  /** Classification for `op`, or across every op when called with no argument. */
  isLikelyRateLimited(op?: string): boolean
  /** Test-only: drop every streak so tests don't leak state into one another. */
  resetForTests(): void
}

/** Build the `ProviderRateLimit` a provider module holds at module scope. */
export function createProviderRateLimit(provider: string): ProviderRateLimit {
  const tracker = new RateLimitTracker()
  const keyFor = (op: string) => `${provider}:${op}`

  return {
    recordSuccess(op) {
      tracker.recordSuccess(keyFor(op))
      tracker.recordSuccess(provider)
    },
    recordFailure(op) {
      // Both are recorded before branching — `||` would short-circuit the second.
      const opCrossed = tracker.recordFailure(keyFor(op))
      const providerCrossed = tracker.recordFailure(provider)
      if (opCrossed || providerCrossed) {
        logger.warn(
          `${provider}: possible rate limit on ${op} (${RATE_LIMIT_STREAK_THRESHOLD}+ consecutive failures)`,
          { provider, op, scope: opCrossed ? 'op' : 'provider' },
        )
      }
    },
    isLikelyRateLimited(op) {
      return op === undefined
        ? tracker.isAnyLikelyRateLimited()
        : tracker.isLikelyRateLimited(keyFor(op))
    },
    resetForTests() {
      tracker.clear()
    },
  }
}

export interface WithBackoffOptions {
  /** Number of retry attempts beyond the first (bounded, never unlimited). */
  retries: number
  /** Base delay in ms; the Nth retry waits up to `baseDelayMs * 2^N` (see `withBackoff`). */
  baseDelayMs: number
  /** Aborts the wait between retries, so a shutdown isn't held by a sleeping batch. */
  signal?: AbortSignal
}

/**
 * Sleep for `ms`, resolving early if `signal` aborts. Never rejects — an aborted wait is
 * a normal outcome here (`withBackoff` treats it as "stop retrying"), not an error.
 */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ms)
    function finish() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    signal?.addEventListener('abort', finish, { once: true })
  })
}

/**
 * Calls `thunk`, retrying with exponential backoff while `isRateLimited(result)`
 * classifies the result as a rate-limited failure, up to `retries` extra attempts beyond
 * the first. Stops and returns the thunk's last result as soon as `isRateLimited` returns
 * `false` (success or a non-rate-limited failure), once retries are exhausted, or once
 * `opts.signal` aborts — never throws on exhaustion, mirroring the "never throws"
 * contract of the provider calls it wraps around.
 *
 * The delay before retry N is `baseDelayMs * 2^N` scaled by a random factor in [0.5, 1).
 * The jitter matters once a caller retries several keys concurrently: without it every
 * failed key wakes on the same schedule and re-hits the provider in a synchronized burst,
 * which is the condition the backoff exists to avoid.
 */
export async function withBackoff<T>(
  thunk: () => Promise<T>,
  isRateLimited: (result: T) => boolean,
  opts: WithBackoffOptions,
): Promise<T> {
  let attempt = 0
  for (;;) {
    const result = await thunk()
    if (!isRateLimited(result) || attempt >= opts.retries || opts.signal?.aborted) {
      return result
    }
    const ceiling = opts.baseDelayMs * 2 ** attempt
    await delay(ceiling * (0.5 + Math.random() * 0.5), opts.signal)
    attempt++
  }
}
