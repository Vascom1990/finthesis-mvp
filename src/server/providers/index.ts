// Data-provider shared helpers — ports backend/providers/__init__.py.
//
// Each external data source is isolated behind its own module (secEdgar.ts,
// yahooFinance.ts, finnhub.ts), so a broken or rate-limited source degrades one feature
// rather than the whole app, and swapping a provider stays a backend-only change.

/**
 * Canonical ticker form used for lookups and storage.
 *
 * Provider-neutral on purpose: every source normalizes input the same way, so this
 * lives at the package level rather than inside any one provider's client.
 */
export function normalizeTicker(ticker: string): string {
  return ticker.trim().toUpperCase()
}
