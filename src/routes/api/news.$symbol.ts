// GET /api/news/{symbol} — ports backend/main.py's get_news (API-09).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchCompanyNews } from '@/server/providers/finnhub'
import { withApiErrors } from '@/server/http-errors'
import { NewsResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { settings } from '@/server/config'
import { readPayload, writePayload } from '@/server/store'
import { cacheIsFresh } from '@/server/edgarCache'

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

    // In mock mode, bypass any pre-existing cached rows so the fixture data always wins
    // (see e2e/README.md's "stale cache shadows mock data" note).
    const cached = settings.mockProviders ? null : await readPayload(db, sym, 'news')
    if (cached !== null && cacheIsFresh(cached.asOf, NEWS_TTL_MS)) {
      const rehydrated = NewsResponseSchema.safeParse(cached.data)
      if (rehydrated.success) return Response.json(rehydrated.data)
    }

    const articles = await fetchCompanyNews(sym)
    if (articles === null) {
      if (cached !== null) {
        const rehydrated = NewsResponseSchema.safeParse(cached.data)
        if (rehydrated.success) return Response.json(rehydrated.data)
      }
      return Response.json(NewsResponseSchema.parse({ symbol: sym, news: [] }))
    }

    const body = NewsResponseSchema.parse({
      symbol: sym,
      news: articles.slice(0, NEWS_LIMIT).map((a) => ({
        headline: a.headline,
        source: a.source,
        url: a.url,
        datetime: a.published,
      })),
    })
    await writePayload(db, { symbol: sym, source: 'finnhub', payloadType: 'news', data: body })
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
