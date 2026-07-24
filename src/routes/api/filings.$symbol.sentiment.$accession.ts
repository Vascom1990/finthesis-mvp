// GET /api/filings/{symbol}/sentiment/{accession} — ports backend/main.py's
// get_filing_sentiment (API-10).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchFilingText, fetchFilings, lookupCik } from '@/server/providers/secEdgar'
import { scoreText } from '@/server/sentiment'
import { ApiError, withApiErrors } from '@/server/http-errors'
import { SentimentResponseSchema } from '@/server/schemas'
import { db } from '@/server/db'
import { settings } from '@/server/config'
import { readPayload, writePayload, type StoreDb } from '@/server/store'

// EDGAR accession numbers look like 0000320193-24-000081 (10-2-6 digits). Validating the
// shape rejects junk before any DB/network work.
const ACCESSION_RE = /^\d{10}-\d{2}-\d{6}$/

interface ResolvedFiling {
  form: string
  url: string
  accession: string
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
  // In mock mode, bypass any pre-existing cached filings list so the fixture set always
  // wins (see e2e/README.md's "stale cache shadows mock data" note).
  const cached = settings.mockProviders ? null : await readPayload(storeDb, sym, 'filings')
  if (cached !== null) {
    const data = cached.data as { filings?: unknown }
    const filings = Array.isArray(data.filings) ? data.filings : []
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
  }

  const filings = await fetchFilings(cik)
  if (filings) {
    for (const filing of filings) {
      if (filing.accession === accession) {
        return { form: filing.form, url: filing.url, accession: filing.accession }
      }
    }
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
      throw new ApiError(
        404,
        `SEC filings are available for US-listed symbols only; '${sym}' was not found in SEC EDGAR.`,
      )
    }

    const payloadType = `sentiment:${accession}`
    // In mock mode, bypass any pre-existing cached score so the fixture's deterministic
    // score always wins (see e2e/README.md's "stale cache shadows mock data" note).
    const cached = settings.mockProviders ? null : await readPayload(db, sym, payloadType)
    if (cached !== null) {
      const rehydrated = SentimentResponseSchema.safeParse(cached.data)
      if (rehydrated.success) return Response.json(rehydrated.data)
    }

    const filing = await resolveFiling(db, sym, cik, accession)
    if (filing === null) {
      throw new ApiError(404, `Filing '${accession}' not found for '${sym}'.`)
    }

    // A document-less filing resolves to its index-folder URL (trailing slash). Scoring
    // that would score the directory listing, not the filing — refuse rather than cache
    // a meaningless score.
    if (filing.url.endsWith('/')) {
      throw new ApiError(404, `Filing '${accession}' has no scorable document.`)
    }

    const text = await fetchFilingText(filing.url)
    if (text === null) {
      throw new ApiError(502, `Could not retrieve filing text for '${accession}'.`)
    }

    const result = scoreText(text)
    const body = SentimentResponseSchema.parse({
      symbol: sym,
      accession,
      form: filing.form,
      score: result.score,
      positive: result.positive,
      negative: result.negative,
      uncertainty: result.uncertainty,
      total_words: result.totalWords,
    })
    // Cached per accession with no TTL: a filed document is immutable.
    await writePayload(db, { symbol: sym, source: 'sec_edgar+lm', payloadType, data: body })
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
