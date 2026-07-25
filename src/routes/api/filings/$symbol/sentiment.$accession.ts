// GET /api/filings/{symbol}/sentiment/{accession} — ports backend/main.py's
// get_filing_sentiment (API-10).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchFilingText, fetchFilings, lookupCik } from '@/server/providers/secEdgar'
import { scoreText, type Sentiment } from '@/server/sentiment'
import { ApiError, withApiErrors } from '@/server/http-errors'
import { SentimentResponseSchema, type SentimentResponse } from '@/server/schemas'
import { db } from '@/server/db'
import { cachedFetch, readCachedUnlessMock } from '@/server/cacheAside'
import { edgarNotFoundMessage } from '@/server/edgarCache'
import type { StoreDb } from '@/server/store'
import type { Filing } from '@/server/providers/secEdgar'

// EDGAR accession numbers look like 0000320193-24-000081 (10-2-6 digits). Validating the
// shape rejects junk before any DB/network work.
const ACCESSION_RE = /^\d{10}-\d{2}-\d{6}$/

interface ResolvedFiling {
  form: string
  url: string
  accession: string
}

/** Find `accession` in an unvalidated cached filings array, or `null` if absent/malformed. */
function matchCachedFiling(filings: unknown[], accession: string): ResolvedFiling | null {
  for (const filing of filings) {
    if (
      typeof filing === 'object' &&
      filing !== null &&
      (filing as { accession?: unknown }).accession === accession
    ) {
      const f = filing as { form?: unknown; url?: unknown }
      if (typeof f.form === 'string' && typeof f.url === 'string') {
        return { form: f.form, url: f.url, accession }
      }
    }
  }
  return null
}

/** Find `accession` in a freshly-fetched, schema-typed filings array, or `null` if absent. */
function matchFetchedFiling(filings: Filing[], accession: string): ResolvedFiling | null {
  for (const filing of filings) {
    if (filing.accession === accession) {
      return { form: filing.form, url: filing.url, accession: filing.accession }
    }
  }
  return null
}

/**
 * Return the cached/fetched filing dict for `accession`, or `null` if not found.
 *
 * Prefers the symbol's cached filings list (populated by /api/filings); on a miss it
 * fetches fresh from EDGAR.
 */
async function resolveFiling(
  storeDb: StoreDb,
  sym: string,
  cik: string,
  accession: string,
): Promise<ResolvedFiling | null> {
  const cached = await readCachedUnlessMock(storeDb, sym, 'filings')
  if (cached !== null) {
    const data = cached.data as { filings?: unknown }
    const cachedFilings = Array.isArray(data.filings) ? data.filings : []
    const match = matchCachedFiling(cachedFilings, accession)
    if (match !== null) return match
  }

  const fetchedFilings = await fetchFilings(cik)
  if (fetchedFilings) {
    const match = matchFetchedFiling(fetchedFilings, accession)
    if (match !== null) return match
  }
  return null
}

/**
 * Return self-computed Loughran-McDonald sentiment for one filing.
 *
 * A filed document never changes, so a computed score is cached indefinitely (keyed per
 * accession). US-listed only, mirroring the other EDGAR endpoints.
 */
export async function getFilingSentiment(
  symbolParam: string,
  accession: string,
): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbolParam)

    if (!ACCESSION_RE.test(accession)) {
      throw new ApiError(404, `'${accession}' is not a valid accession number.`)
    }

    const cik = await lookupCik(sym)
    if (cik === null) {
      throw new ApiError(404, edgarNotFoundMessage('SEC filings', sym))
    }

    const payloadType = `sentiment:${accession}`
    // Routed through the shared cache-aside seam (like the other EDGAR-backed routes) so
    // this endpoint also gets a stale-cache fallback if a later fetch fails; cached with
    // no TTL since a filed document — and its computed score — never changes.
    const body = await cachedFetch<
      { filing: ResolvedFiling; result: Sentiment },
      SentimentResponse
    >({
      db,
      symbol: sym,
      payloadType,
      ttlMs: null,
      noDataDetail: `Filing '${accession}' not found for '${sym}'.`,
      source: 'sec_edgar+lm',
      schema: SentimentResponseSchema,
      fetch: async () => {
        const filing = await resolveFiling(db, sym, cik, accession)
        if (filing === null) return null

        // A document-less filing resolves to its index-folder URL (trailing slash).
        // Scoring that would score the directory listing, not the filing — refuse
        // rather than cache a meaningless score.
        if (filing.url.endsWith('/')) {
          throw new ApiError(404, `Filing '${accession}' has no scorable document.`)
        }

        const text = await fetchFilingText(filing.url)
        if (text === null) {
          throw new ApiError(502, `Could not retrieve filing text for '${accession}'.`)
        }

        return { filing, result: scoreText(text) }
      },
      build: ({ filing, result }) => ({
        symbol: sym,
        accession,
        form: filing.form,
        score: result.score,
        positive: result.positive,
        negative: result.negative,
        uncertainty: result.uncertainty,
        total_words: result.totalWords,
      }),
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/filings/$symbol/sentiment/$accession')({
  server: {
    handlers: {
      GET: async ({ params }) => getFilingSentiment(params.symbol, params.accession),
    },
  },
})
