// GET /api/news/{symbol} — ports backend/main.py's get_news (API-09).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchCompanyNews } from '@/server/providers/finnhub'
import { withApiErrors } from '@/server/http-errors'
import { NewsResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { cachedFetch } from '@/server/cacheAside'

// Company news is time-sensitive but Finnhub's free tier is rate-limited, so each
// symbol's feed is cached briefly rather than hitting the provider every request.
const NEWS_TTL_MS = 30 * 60 * 1000

// Max news items returned per response (the newest N of the fetched window).
const NEWS_LIMIT = 20

/**
 * Return a symbol's recent company news (headline, source, url, datetime), newest-first.
 *
 * Cache-aside (`NEWS_TTL_MS`); the newest `NEWS_LIMIT` items are returned. News is
 * global (not US-only), so an unknown or quiet symbol is a normal empty result —
 * `200 {news: []}`, never a 404. Best-effort: if the provider fails or is unconfigured,
 * a stale cache is served when present, otherwise an empty feed — never a 500. A failed
 * fetch (the absent sentinel) never overwrites the cache — only a successful fetch does.
 */
export async function getNews(symbolParam: string): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbolParam)

    const body = await cachedFetch({
      db,
      symbol: sym,
      payloadType: 'news',
      ttlMs: NEWS_TTL_MS,
      noDataDetail: '', // unreachable: onMiss below runs instead of the 404 path
      source: 'finnhub',
      schema: NewsResponseSchema,
      fetch: () => fetchCompanyNews(sym),
      build: (articles) => ({
        symbol: sym,
        news: articles.slice(0, NEWS_LIMIT).map((a) => ({
          headline: a.headline,
          source: a.source,
          url: a.url,
          datetime: a.published,
        })),
      }),
      onMiss: () => NewsResponseSchema.parse({ symbol: sym, news: [] }),
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/news/$symbol')({
  server: {
    handlers: {
      GET: async ({ params }) => getNews(params.symbol),
    },
  },
})
