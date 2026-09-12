// Query-mode parsing for GET /api/news/{symbol} (#79 — NEWS-11, NEWS-13, NEWS-14).
//
// The news endpoint serves two modes from one URL. With no query params it serves the
// default cached feed (AD-002's 30-minute cache-aside, unchanged since #38). As soon as
// any of `from` / `to` / `count` is supplied it becomes a *custom* query, fetched live and
// never cached (AD-008) — caching arbitrary windows would either explode the store's
// `(symbol, payload_type)` cardinality or let one visitor's historical window overwrite
// the default feed everyone else sees.
//
// Parsing lives here rather than in the route so each rule below is a cheap unit test and
// the route stays a dispatch. Two rules are easy to conflate: an over-cap `count` is
// **clamped** (it's a soft cap), while a `count` below 1 is **rejected** — NEWS-14 asks for
// exactly that asymmetry.
import { ApiError } from './http-errors'

/** Upper bound on a custom query's item count; over-cap values clamp to this (NEWS-14). */
export const NEWS_COUNT_CAP = 200

/** Finnhub's free tier serves roughly a year of history, so the window clamps to it. */
export const NEWS_HISTORY_DAYS = 365

/** Items returned by the *default* (cached) feed — AD-004. */
export const NEWS_DEFAULT_LIMIT = 20

/** Look-back window for the default feed, reused when a query gives `count` but no range. */
export const NEWS_DEFAULT_WINDOW_DAYS = 30

const DAY_MS = 86_400_000
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const POSITIVE_INTEGER = /^\d+$/

export type NewsQueryMode =
  | { mode: 'default' }
  /** `from`/`to` are `YYYY-MM-DD`, already clamped into the provider's history window. */
  | { mode: 'custom'; from: string; to: string; count: number }

/** Treat a missing param and a blank one (`?count=`) alike — neither states an intent. */
function present(value: string | null): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

/** Midnight-UTC epoch ms → `YYYY-MM-DD`. */
function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * Parse a `YYYY-MM-DD` param to midnight-UTC epoch ms, or throw 422.
 *
 * The round-trip check rejects a well-formed but non-existent date (`2026-02-30`) even on
 * an engine whose `Date.parse` is lenient about ISO range.
 */
function parseIsoDate(value: string, name: string): number {
  const ms = ISO_DATE.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN
  if (Number.isNaN(ms) || toIsoDate(ms) !== value) {
    throw new ApiError(422, `Invalid '${name}' date '${value}'. Expected YYYY-MM-DD.`)
  }
  return ms
}

/** Parse `count` to a positive integer, clamped to `NEWS_COUNT_CAP`; throw 422 below 1. */
function parseCount(value: string): number {
  if (!POSITIVE_INTEGER.test(value) || Number(value) < 1) {
    throw new ApiError(422, `Invalid 'count' '${value}'. Expected a positive integer.`)
  }
  return Math.min(Number(value), NEWS_COUNT_CAP)
}

/**
 * Resolve `?from=&to=&count=` into a query mode.
 *
 * No params at all → `{ mode: 'default' }` (the cached feed). Otherwise a custom query:
 * `from`/`to` must arrive together (Finnhub's `company-news` has no single-date mode) and
 * are clamped into `[today − NEWS_HISTORY_DAYS, today]`; a `count`-only query falls back to
 * the default look-back window. `now` is injectable so the clamps are testable.
 *
 * The window is clamped server-side even though the picker already disables out-of-range
 * days (NEWS-11): the picker is an affordance, not a boundary, and a hand-crafted URL
 * asking for 2019 would otherwise spend a provider quota call on a request Finnhub cannot
 * serve.
 *
 * @throws ApiError 422 — a half range, a malformed date, `from` after `to`, or `count < 1`.
 */
export function parseNewsQuery(params: URLSearchParams, now: Date = new Date()): NewsQueryMode {
  const fromRaw = present(params.get('from'))
  const toRaw = present(params.get('to'))
  const countRaw = present(params.get('count'))

  if (fromRaw === null && toRaw === null && countRaw === null) {
    return { mode: 'default' }
  }

  if ((fromRaw === null) !== (toRaw === null)) {
    throw new ApiError(
      422,
      "Both 'from' and 'to' must be provided together (company-news always needs a full range).",
    )
  }

  // A range with no count means "as much of this window as allowed" — the cap bounds it
  // rather than standing in as a display preference.
  const count = countRaw === null ? NEWS_COUNT_CAP : parseCount(countRaw)

  // Date-only arithmetic in UTC, so the clamps don't drift with the server's timezone.
  const todayMs = Date.parse(`${toIsoDate(now.getTime())}T00:00:00Z`)
  const earliestMs = todayMs - NEWS_HISTORY_DAYS * DAY_MS

  let fromMs: number
  let toMs: number
  if (fromRaw === null || toRaw === null) {
    // count-only query: keep the default feed's window (AD-004), just a different depth.
    fromMs = todayMs - NEWS_DEFAULT_WINDOW_DAYS * DAY_MS
    toMs = todayMs
  } else {
    fromMs = parseIsoDate(fromRaw, 'from')
    toMs = parseIsoDate(toRaw, 'to')
    if (fromMs > toMs) {
      throw new ApiError(422, `'from' (${fromRaw}) must not be after 'to' (${toRaw}).`)
    }
  }

  // Clamping both ends is monotonic, so `from <= to` (checked above) still holds after it —
  // including for an entirely-future range, where both ends collapse onto today.
  const clamp = (ms: number) => Math.min(Math.max(ms, earliestMs), todayMs)

  return { mode: 'custom', from: toIsoDate(clamp(fromMs)), to: toIsoDate(clamp(toMs)), count }
}
