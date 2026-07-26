// GET /api/filings/{symbol}?forms= — ports backend/main.py's get_filings (API-08).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import { fetchFilings, type Filing } from '@/server/providers/secEdgar'
import { withApiErrors } from '@/server/http-errors'
import { FilingsResponseSchema, type FilingsResponse } from '@/server/schemas'
import { db } from '@/server/db'
import { edgarCached } from '@/server/edgarCache'

// Filings appear more often than statements (e.g. 8-Ks land any day), so the cached list
// is refreshed more eagerly.
const FILINGS_TTL_MS = 6 * 60 * 60 * 1000

// Max filings returned per response (after any form filter).
const FILINGS_LIMIT = 50

/**
 * True if `form` is one of the `wanted` types, treating amendments as their base form.
 *
 * EDGAR appends "/A" to amendments (e.g. "10-K/A"); those match under "10-K" so a filter
 * on the report forms includes their amendments. `wanted` is upper-cased.
 */
function formMatches(form: string, wanted: Set<string>): boolean {
  const base = form.split('/')[0].toUpperCase()
  return wanted.has(base) || wanted.has(form.toUpperCase())
}

/**
 * Return a US-listed symbol's recent SEC filings (form, filed date, document URL).
 *
 * The whole recent block is fetched from SEC EDGAR `submissions` and cached; this
 * filters that cached set by `forms` (if given) and returns the most recent
 * `FILINGS_LIMIT`. US-listed only: a symbol absent from EDGAR yields a friendly 404.
 */
export async function getFilings(
  symbolParam: string,
  formsParam: string | null,
): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbolParam)
    const full = await edgarCached<Filing[], FilingsResponse>({
      db,
      symbol: sym,
      payloadType: 'filings',
      ttlMs: FILINGS_TTL_MS,
      label: 'SEC filings',
      noDataDetail: (s) => `No filings available for '${s}'.`,
      fetch: fetchFilings,
      build: (s, cik, filings) => ({
        symbol: s,
        cik,
        filings: filings.map((f) => ({
          form: f.form,
          filed_date: f.filedDate,
          url: f.url,
          accession: f.accession,
        })),
      }),
      schema: FilingsResponseSchema,
      source: 'sec_edgar',
    })

    let items = full.filings
    const wanted = formsParam
      ? new Set(
          formsParam
            .split(',')
            .map((f) => f.trim().toUpperCase())
            .filter((f) => f.length > 0),
        )
      : null
    if (wanted && wanted.size > 0) {
      items = items.filter((item) => formMatches(item.form, wanted))
    }

    const body = FilingsResponseSchema.parse({
      symbol: full.symbol,
      cik: full.cik,
      filings: items.slice(0, FILINGS_LIMIT),
    })
    return Response.json(body)
  })
}

export const Route = createFileRoute('/api/filings/$symbol')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const url = new URL(request.url)
        return getFilings(params.symbol, url.searchParams.get('forms'))
      },
    },
  },
})
