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

/** True if `status` is Finnhub's documented rate-limit status code. */
export function isRateLimitStatus(status: number | null): boolean {
  return status === 429
}

// Consecutive failures for a provider that cross this streak are classified as a
// possible rate limit — a soft signal for logging/backoff decisions, not a hard
// circuit breaker. No persistence: state resets on process restart.
const RATE_LIMIT_STREAK_THRESHOLD = 3

/**
 * Per-provider consecutive-failure counter. `recordFailure(provider)` returns `true`
 * once the streak reaches `RATE_LIMIT_STREAK_THRESHOLD`, classifying it as a possible
 * rate limit distinct from a one-off failure. `recordSuccess(provider)` resets the
 * streak. Each provider key (e.g. `'yahooFinance'`, `'secEdgar'`) is tracked
 * independently.
 */
export class RateLimitTracker {
  private readonly streaks = new Map<string, number>()

  /** Records a failure for `provider`; returns whether the streak crossed the threshold. */
  recordFailure(provider: string): boolean {
    const streak = (this.streaks.get(provider) ?? 0) + 1
    this.streaks.set(provider, streak)
    return streak >= RATE_LIMIT_STREAK_THRESHOLD
  }

  /** Records a success for `provider`, resetting its consecutive-failure streak. */
  recordSuccess(provider: string): void {
    this.streaks.delete(provider)
  }
}

export interface WithBackoffOptions {
  /** Number of retry attempts beyond the first (bounded, never unlimited). */
  retries: number
  /** Base delay in ms; the Nth retry waits `baseDelayMs * 2^N`. */
  baseDelayMs: number
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Calls `thunk`, retrying with exponential backoff (`baseDelayMs * 2^attempt`) while
 * `isRateLimited(result)` classifies the result as a rate-limited failure, up to
 * `retries` extra attempts beyond the first. Stops and returns the thunk's last result
 * as soon as `isRateLimited` returns `false` (success or a non-rate-limited failure) or
 * once retries are exhausted — never throws on exhaustion, mirroring the "never throws"
 * contract of the provider calls it wraps around.
 */
export async function withBackoff<T>(
  thunk: () => Promise<T>,
  isRateLimited: (result: T) => boolean,
  opts: WithBackoffOptions,
): Promise<T> {
  let attempt = 0
  for (;;) {
    const result = await thunk()
    if (!isRateLimited(result) || attempt >= opts.retries) {
      return result
    }
    await delay(opts.baseDelayMs * 2 ** attempt)
    attempt++
  }
}
