// GET /api/news/{symbol} — ports backend/main.py's get_news (API-09), plus the #79
// browsing query (`?from=&to=&count=`).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchCompanyNews, type NewsArticle } from '@/server/providers/finnhub'
import { withApiErrors } from '@/server/http-errors'
import { NewsResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { cachedFetch } from '@/server/cacheAside'
import { NEWS_DEFAULT_LIMIT, parseNewsQuery } from '@/server/newsQuery'

// Company news is time-sensitive but Finnhub's free tier is rate-limited, so each
// symbol's feed is cached briefly rather than hitting the provider every request.
const NEWS_TTL_MS = 30 * 60 * 1000

/** Shape the provider's articles into response items, newest `limit` first. */
function toItems(articles: NewsArticle[], limit: number) {
  return articles.slice(0, limit).map((a) => ({
    headline: a.headline,
    source: a.source,
    url: a.url,
    datetime: a.published,
  }))
}

/**
 * Return a symbol's company news (headline, source, url, datetime), newest-first.
 *
 * Two modes, chosen by the query string (see `server/newsQuery.ts`):
 *
 * - **Default** (no params) — the cached feed. Cache-aside (`NEWS_TTL_MS`), the newest
 *   `NEWS_DEFAULT_LIMIT` items of the last 30 days. Unchanged since #38.
 * - **Custom** (`from`/`to`/`count`) — fetched live and **never cached** (AD-008): caching
 *   arbitrary windows would either multiply the store's `(symbol, payload_type)`
 *   cardinality without bound or let one visitor's historical window overwrite the default
 *   feed everyone else sees. There is deliberately no stale-cache fallback here either — a
 *   custom query never populates the cache, so falling back to it would answer a question
 *   nobody asked.
 *
 * News is global (not US-only), so an unknown or quiet symbol is a normal empty result —
 * `200 {news: []}`, never a 404. Best-effort in both modes: if the provider fails or is
 * unconfigured the response degrades to a stale cache (default mode) or an empty feed,
 * never a 500. A failed fetch (the absent sentinel) never overwrites the cache — only a
 * successful fetch does.
 */
export async function getNews(
  symbolParam: string,
  searchParams?: URLSearchParams,
): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbolParam)
    const query = parseNewsQuery(searchParams ?? new URLSearchParams())

    if (query.mode === 'custom') {
      const articles = await fetchCompanyNews(sym, { from: query.from, to: query.to })
      const body = NewsResponseSchema.parse({
        symbol: sym,
        news: articles === null ? [] : toItems(articles, query.count),
        // A failed/unconfigured provider call must not be indistinguishable from a
        // genuine empty result (docs/bug-patterns.md #3 / finding 90-2).
        unavailable: articles === null,
        // `query.from`/`query.to` are already clamped into the supported window by
        // `parseNewsQuery` — echo them back so an out-of-window request (still a 200, per
        // AD — bookmarked links must keep working) doesn't silently answer a different
        // range than the one asked for (90-3).
        effectiveFrom: query.from,
        effectiveTo: query.to,
      })
      return Response.json(body)
    }

    const body = await cachedFetch({
      db,
      symbol: sym,
      payloadType: 'news',
      ttlMs: NEWS_TTL_MS,
      source: 'finnhub',
      schema: NewsResponseSchema,
      fetch: () => fetchCompanyNews(sym),
      build: (articles) => ({
        symbol: sym,
        news: toItems(articles, NEWS_DEFAULT_LIMIT),
        unavailable: false,
      }),
      // Reached only when the fetch failed AND no usable cache exists — the one shape,
      // across both modes, that means "we don't know, the provider is down" rather than
      // "we checked and there's nothing".
      onMiss: () => NewsResponseSchema.parse({ symbol: sym, news: [], unavailable: true }),
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/news/$symbol')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const url = new URL(request.url)
        return getNews(params.symbol, url.searchParams)
      },
    },
  },
})
