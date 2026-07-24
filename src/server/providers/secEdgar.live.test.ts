// Live-network integration check: proves the real SEC EDGAR fetch + cheerio-parsing
// pipeline's shape still matches what `src/routes/api/*.ts` composes and validates
// against `src/server/schemas.ts`. Not run in CI, not run by `npm test` (see
// vite.config.ts's `test.exclude` and `npm run test:live` in package.json) — real
// network, real SEC EDGAR rate limits.
import { describe, it, expect, beforeAll } from 'vitest'
import {
  lookupCik,
  fetchStatements,
  fetchFilings,
  fetchFilingText,
  resetCikCacheForTests,
  type StatementSection,
  type StatementTable,
} from './secEdgar'
import {
  FilingsResponseSchema,
  StatementsResponseSchema,
  type StatementSectionResponse,
  type StatementTableResponse,
} from '../schemas'

const TICKER = 'AAPL'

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

describe('secEdgar (live)', () => {
  beforeAll(() => {
    resetCikCacheForTests()
  })

  it('lookupCik resolves a real CIK for a well-known US-listed symbol', async () => {
    const cik = await lookupCik(TICKER)
    expect(cik).toMatch(/^\d{10}$/)
  })

  it('fetchStatements + fetchFilings resolve real data matching their schemas', async () => {
    const cik = await lookupCik(TICKER)
    expect(cik).not.toBeNull()

    const statements = await fetchStatements(cik!)
    expect(statements).not.toBeNull()
    const statementsBody = {
      symbol: TICKER,
      cik: cik!,
      income: mapTable(statements!.income),
      balance: mapTable(statements!.balance),
      cash_flow: mapTable(statements!.cashFlow),
    }
    expect(StatementsResponseSchema.safeParse(statementsBody).success).toBe(true)

    const filings = await fetchFilings(cik!)
    expect(filings).not.toBeNull()
    expect(filings!.length).toBeGreaterThan(0)
    const filingsBody = {
      symbol: TICKER,
      cik: cik!,
      filings: filings!.map((f) => ({
        form: f.form,
        filed_date: f.filedDate,
        url: f.url,
        accession: f.accession,
      })),
    }
    expect(FilingsResponseSchema.safeParse(filingsBody).success).toBe(true)

    // fetchFilingText is the cheerio-scraping path — the actual motivation for keeping a
    // live check at all. Exercise it against one real filing document.
    const text = await fetchFilingText(filings![0].url)
    expect(text).not.toBeNull()
    expect(text!.length).toBeGreaterThan(0)
  })
})
