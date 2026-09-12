// Finnhub provider client — ports backend/providers/finnhub_client.py.
//
// Finnhub's free tier is the source for recent, ticker-tagged company news
// (https://finnhub.io/docs/api/company-news). Like the other providers, network calls
// are **best-effort**: a missing API key or any transport/parse failure returns `null`
// rather than throwing, so a flaky Finnhub call degrades the news feature instead of
// 500-ing the app.
//
// The `company-news` endpoint takes a symbol and a from/to date range (YYYY-MM-DD) and
// returns every article Finnhub has tagged to that symbol in the range — there is no
// relevance ranking and no pagination. Each item is normalized to the essentials the
// frontend lists (headline, source, url, published time), malformed items are dropped,
// duplicates (same url) are collapsed keeping the newest, and the result is sorted
// newest-first.
import { settings } from '../config'
import { fetchJsonWithStatus } from '../httpClient'
import { installFinnhubMocks } from '../mock-data/finnhub'
import { logger, logProviderError } from '../logger'
import { createProviderRateLimit, isRateLimitStatus } from '../rateLimit'

const PROVIDER = 'finnhub'
const COMPANY_NEWS_URL = 'https://finnhub.io/api/v1/company-news'

// Default look-back window for the recent-news feed, in days.
const DEFAULT_DAYS = 30

const OP_COMPANY_NEWS = 'company-news'

// Explicit rate-limit tracking (REQ-pcrl-005/009): Finnhub documents 429 on its free
// tier, so unlike Yahoo/SEC EDGAR's heuristic streak this classification is driven
// directly off the 429 status rather than inferred from repeated failures. Routed
// through the same `createProviderRateLimit` shared module so every provider's
// classification is queryable the same way.
const rateLimit = createProviderRateLimit(PROVIDER)

/** Whether Finnhub currently looks rate-limited — for `op` if given, else across every op. */
export function isFinnhubLikelyRateLimited(op?: string): boolean {
  return rateLimit.isLikelyRateLimited(op)
}

/** Test-only: reset the in-process rate-limit streaks so tests don't leak state. */
export function resetFinnhubRateLimitTrackerForTests(): void {
  rateLimit.resetForTests()
}

export interface NewsArticle {
  headline: string // article title
  source: string // publisher, e.g. "Reuters"
  url: string // link to the original article
  published: string // publication time, ISO-8601 UTC with a "Z" suffix
}

/** An explicit `company-news` window; both ends are `YYYY-MM-DD` (#79 / NEWS-12). */
export interface NewsRange {
  from: string
  to: string
}

async function httpGetJson(url: string): Promise<{ status: number | null; data: unknown | null }> {
  return fetchJsonWithStatus(url)
}

// The single network choke point this module calls through, held on a mutable object so
// tests can replace it (mirrors the other providers' `_internal` convention).
export const _internal = { httpGetJson }

if (settings.mockProviders) {
  installFinnhubMocks(_internal)
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

interface RawItem {
  headline?: unknown
  source?: unknown
  url?: unknown
  datetime?: unknown
}

/**
 * Convert one Finnhub item to a `NewsArticle`, or `null` if it's malformed.
 *
 * Requires a headline, an http(s) url, and a numeric unix timestamp. The url scheme is
 * checked here so a hostile/malformed value (e.g. a `javascript:` link) can never reach
 * the frontend as an href — defense-in-depth alongside the link's
 * `rel="noopener noreferrer"`.
 */
function toArticle(item: unknown): NewsArticle | null {
  if (typeof item !== 'object' || item === null) return null
  const { headline, source, url, datetime } = item as RawItem

  const urlOk = typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))
  const tsOk = typeof datetime === 'number' && Number.isFinite(datetime)
  if (!headline || !urlOk || !tsOk) return null

  const published = new Date((datetime as number) * 1000)
  if (Number.isNaN(published.getTime())) return null

  return {
    headline: String(headline),
    source: source ? String(source) : '',
    url: url as string,
    published: published.toISOString().replace('.000Z', 'Z'),
  }
}

/** Map Finnhub items to NewsArticle: skip malformed, de-dupe by url, newest-first. */
function normalize(raw: unknown[]): NewsArticle[] {
  const byUrl = new Map<string, NewsArticle>()
  for (const item of raw) {
    const article = toArticle(item)
    if (!article) continue
    const existing = byUrl.get(article.url)
    if (!existing || article.published > existing.published) {
      byUrl.set(article.url, article)
    }
  }
  return [...byUrl.values()].sort((a, b) =>
    a.published < b.published ? 1 : a.published > b.published ? -1 : 0,
  )
}

/** The default feed's window: the last `DEFAULT_DAYS` days, ending today. */
function defaultRange(): NewsRange {
  const to = new Date()
  return { from: isoDate(new Date(to.getTime() - DEFAULT_DAYS * 86_400_000)), to: isoDate(to) }
}

/**
 * Return `symbol`'s company news for a window, newest-first, or `null` on failure.
 *
 * `range` is the explicit `[from, to]` window a custom browsing query asks for (#79);
 * omitting it keeps the default feed's last-`DEFAULT_DAYS`-days window. The caller is
 * responsible for having validated and clamped the range (see `server/newsQuery.ts`) —
 * this function passes it to Finnhub as given.
 *
 * Best-effort: a missing `FINNHUB_API_KEY` or any transport/parse failure returns `null`
 * (never throws) — the caller treats `null` as "unavailable", which is distinct from an
 * empty list (a successful fetch that found no articles).
 */
export async function fetchCompanyNews(
  symbol: string,
  range?: NewsRange,
): Promise<NewsArticle[] | null> {
  if (!settings.finnhubApiKey) {
    return null
  }

  const { from, to } = range ?? defaultRange()
  const params = new URLSearchParams({
    symbol,
    from,
    to,
    token: settings.finnhubApiKey,
  })

  let status: number | null
  let raw: unknown | null
  try {
    const result = await _internal.httpGetJson(`${COMPANY_NEWS_URL}?${params.toString()}`)
    status = result.status
    raw = result.data
  } catch (err) {
    logProviderError(PROVIDER, 'fetchCompanyNews failed', err)
    return null
  }

  if (isRateLimitStatus(status)) {
    logger.warn(`finnhub: rate limited (429) fetching company-news for ${symbol}`, {
      provider: PROVIDER,
    })
    rateLimit.recordFailure(OP_COMPANY_NEWS)
    return null
  }
  if (raw === null || !Array.isArray(raw)) return null

  rateLimit.recordSuccess(OP_COMPANY_NEWS)
  return normalize(raw)
}
