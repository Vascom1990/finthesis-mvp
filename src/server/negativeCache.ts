// Negative caching for failed provider lookups (finding 87-5).
//
// A failed lookup is otherwise never remembered: the store only ever holds successful
// payloads, and `cacheAside`'s single-flight entry releases as soon as the failing call
// settles. So a client polling `/api/price/ZZZZ` at 10 req/s produces 10 Yahoo calls/s —
// exactly the burst the caching work exists to prevent. Remembering "this key just
// failed" for a short window collapses that back to one provider call per window.
//
// **Process-local by design.** This is a plain in-memory Map, not a row in the shared
// cache table: a failure is a transient, instance-local observation, and writing
// tombstones into the payload table would leak non-payload rows into data every other
// reader (and the ingestion scheduler) treats as cached content. The consequence is that
// multiple app instances — and the ingestion scheduler, which calls providers directly —
// each keep their own view. That matches the single-instance deployment the scheduler
// already assumes, and the worst case of a missed entry is one extra provider call.

/** How long a failed lookup is remembered. Short: an outage or a typo'd symbol should
 *  stop hammering the provider, but a symbol that comes back must recover quickly. */
export const NEGATIVE_CACHE_TTL_MS = 30 * 1000

/** Hard cap on tracked keys, so arbitrary symbols hitting the API (a crawler, a scanner)
 *  cannot grow the map without bound between expiries. */
export const NEGATIVE_CACHE_MAX_ENTRIES = 500

/** key → epoch ms at which the entry stops counting as a negative hit. Insertion-ordered,
 *  which is what makes the oldest-first eviction below a plain `keys().next()`. */
const failures = new Map<string, number>()

function purgeExpired(now: number): void {
  for (const [key, expiresAt] of failures) {
    if (now >= expiresAt) failures.delete(key)
  }
}

/** True if `key` failed recently enough that the provider should not be called again. */
export function isNegativelyCached(key: string): boolean {
  const expiresAt = failures.get(key)
  if (expiresAt === undefined) return false
  if (Date.now() >= expiresAt) {
    // Expired entries are dropped lazily on read as well as in bulk on write, so a key
    // that is polled and then abandoned doesn't linger until the next eviction sweep.
    failures.delete(key)
    return false
  }
  return true
}

/** Remember that `key` just failed, for `ttlMs`. Re-recording refreshes the window. */
export function recordNegative(key: string, ttlMs: number = NEGATIVE_CACHE_TTL_MS): void {
  const now = Date.now()
  // Delete-then-set so a refreshed key moves to the back of the eviction queue.
  failures.delete(key)
  if (failures.size >= NEGATIVE_CACHE_MAX_ENTRIES) purgeExpired(now)
  // Still full even after purging — every entry is live, so evict oldest-first.
  while (failures.size >= NEGATIVE_CACHE_MAX_ENTRIES) {
    const oldest = failures.keys().next().value
    if (oldest === undefined) break
    failures.delete(oldest)
  }
  failures.set(key, now + ttlMs)
}

/** Forget `key` immediately — e.g. a later fetch for it succeeded. */
export function clearNegative(key: string): void {
  failures.delete(key)
}

/** Test seam: drop every entry. */
export function resetNegativeCache(): void {
  failures.clear()
}

/** Test seam: number of tracked keys, expired-but-unswept ones included. */
export function negativeCacheSize(): number {
  return failures.size
}
