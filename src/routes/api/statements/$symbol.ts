// GET /api/statements/{symbol} — ports backend/main.py's get_statements (API-07).
import { createFileRoute } from '@tanstack/react-router'
import { normalizeTicker } from '@/server/providers'
import {
  fetchStatements,
  type StatementSection,
  type Statements,
  type StatementTable,
} from '@/server/providers/secEdgar'
import { withApiErrors } from '@/server/http-errors'
import {
  StatementsResponseSchema,
  type StatementSectionResponse,
  type StatementTableResponse,
} from '@/server/schemas'
import { db } from '@/server/db'
import { edgarCached } from '@/server/edgarCache'

// Statements change at most quarterly and each EDGAR companyfacts payload is large, so
// the normalized result is served from the cache store and only refetched when older
// than this.
const STATEMENTS_TTL_MS = 24 * 60 * 60 * 1000

function mapSection(section: StatementSection): StatementSectionResponse {
  return {
    periods: section.periods,
    line_items: section.lineItems.map((item) => ({
      label: item.label,
      concept: item.concept,
      unit: item.unit,
      values: item.values,
    })),
  }
}

function mapTable(table: StatementTable): StatementTableResponse {
  return { annual: mapSection(table.annual), quarterly: mapSection(table.quarterly) }
}

/**
 * Return normalized income / balance / cash-flow statements for a US-listed symbol.
 *
 * Sourced from SEC EDGAR `companyfacts` (XBRL) and cached in the normalized store; a
 * fresh cache is served directly, otherwise refetched, normalized, and cached. US-listed
 * only: a symbol absent from EDGAR yields a friendly 404 rather than an error.
 */
export async function getStatements(symbolParam: string): Promise<Response> {
  return withApiErrors(async () => {
    const sym = normalizeTicker(symbolParam)
    const response = await edgarCached<Statements, unknown>({
      db,
      symbol: sym,
      payloadType: 'statements',
      ttlMs: STATEMENTS_TTL_MS,
      label: 'Financial statements',
      noDataDetail: (s) => `No statement data available for '${s}'.`,
      fetch: fetchStatements,
      build: (s, cik, data) => ({
        symbol: s,
        cik,
        income: mapTable(data.income),
        balance: mapTable(data.balance),
        cash_flow: mapTable(data.cashFlow),
      }),
      schema: StatementsResponseSchema,
      source: 'sec_edgar',
    })
    return Response.json(response)
  })
}

export const Route = createFileRoute('/api/statements/$symbol')({
  server: {
    handlers: {
      GET: async ({ params }) => getStatements(params.symbol),
    },
  },
})
