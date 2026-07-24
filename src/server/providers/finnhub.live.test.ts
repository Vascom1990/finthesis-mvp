// Live-network integration check: proves the real Finnhub response shape still matches
// what `src/routes/api/news.$symbol.ts` composes and validates against
// `src/server/schemas.ts`. Not run in CI, not run by `npm test` (see vite.config.ts's
// `test.exclude` and `npm run test:live` in package.json) — real network.
import { describe, it, expect } from 'vitest'
import { fetchCompanyNews } from './finnhub'
import { NewsResponseSchema } from '../schemas'
import { settings } from '../config'

const TICKER = 'AAPL'

// FINNHUB_API_KEY is optional repo-wide (.env's placeholder) — skip cleanly rather than
// fail when nobody's configured one locally.
describe.skipIf(!settings.finnhubApiKey)('finnhub (live)', () => {
  it('fetchCompanyNews resolves articles matching NewsResponseSchema', async () => {
    const articles = await fetchCompanyNews(TICKER)
    expect(articles).not.toBeNull()
    const body = {
      symbol: TICKER,
      news: articles!.map((a) => ({
        headline: a.headline,
        source: a.source,
        url: a.url,
        datetime: a.published,
      })),
    }
    expect(NewsResponseSchema.safeParse(body).success).toBe(true)
  })
})
