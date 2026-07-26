// Deterministic SEC EDGAR fixtures for MOCK_PROVIDERS=true (see e2e/README.md).
//
// secEdgar.ts's `_internal` already isolates every network call behind `httpGetJson` /
// `httpGetText` (the same seam secEdgar.test.ts spies on), so mocking here means the real
// XBRL-normalization logic (buildTable, periodsFromEntries, section trimming) still runs
// against these payloads — only the transport is fake.
import { findMockCompanyByCik, MOCK_COMPANIES, type MockCompany } from './constants'

// One duration (income/cash-flow) fact series per company: two annual (10-K) years plus
// one partial quarter (10-Q), `filed` in chronological order like a real EDGAR series.
function durationEntries(company: MockCompany, base: number, growth = 0.1) {
  const scale = company.symbol === 'AAPL' ? 1 : 0.6
  const y1 = Math.round(base * scale)
  const y2 = Math.round(base * scale * (1 + growth))
  const q1 = Math.round(y2 * 0.27)
  return [
    { start: '2022-01-01', end: '2022-12-31', val: y1, form: '10-K', filed: '2023-02-01' },
    { start: '2023-01-01', end: '2023-12-31', val: y2, form: '10-K', filed: '2024-02-01' },
    { start: '2024-01-01', end: '2024-03-31', val: q1, form: '10-Q', filed: '2024-04-15' },
  ]
}

// One instant (balance-sheet) fact series: two annual snapshots plus one quarterly one.
function instantEntries(company: MockCompany, base: number, growth = 0.1) {
  const scale = company.symbol === 'AAPL' ? 1 : 0.6
  const y1 = Math.round(base * scale)
  const y2 = Math.round(base * scale * (1 + growth))
  const q1 = Math.round(y2 * 1.02)
  return [
    { end: '2022-12-31', val: y1, form: '10-K', filed: '2023-02-01' },
    { end: '2023-12-31', val: y2, form: '10-K', filed: '2024-02-01' },
    { end: '2024-03-31', val: q1, form: '10-Q', filed: '2024-04-15' },
  ]
}

/** A `companyfacts` payload covering every concept the app's statement tables read. */
function companyFactsFor(company: MockCompany) {
  return {
    cik: company.cikInt,
    entityName: company.name,
    facts: {
      'us-gaap': {
        // Income statement.
        RevenueFromContractWithCustomerExcludingAssessedTax: {
          units: { USD: durationEntries(company, 1_000_000) },
        },
        CostOfRevenue: { units: { USD: durationEntries(company, 400_000) } },
        GrossProfit: { units: { USD: durationEntries(company, 600_000) } },
        ResearchAndDevelopmentExpense: { units: { USD: durationEntries(company, 80_000) } },
        OperatingIncomeLoss: { units: { USD: durationEntries(company, 200_000) } },
        IncomeTaxExpenseBenefit: { units: { USD: durationEntries(company, 40_000) } },
        NetIncomeLoss: { units: { USD: durationEntries(company, 150_000) } },
        EarningsPerShareDiluted: { units: { 'USD/shares': durationEntries(company, 2.5, 0.08) } },

        // Balance sheet.
        Assets: { units: { USD: instantEntries(company, 2_000_000) } },
        AssetsCurrent: { units: { USD: instantEntries(company, 900_000) } },
        CashAndCashEquivalentsAtCarryingValue: { units: { USD: instantEntries(company, 300_000) } },
        Liabilities: { units: { USD: instantEntries(company, 1_200_000) } },
        LiabilitiesCurrent: { units: { USD: instantEntries(company, 500_000) } },
        StockholdersEquity: { units: { USD: instantEntries(company, 800_000) } },
        RetainedEarningsAccumulatedDeficit: { units: { USD: instantEntries(company, 400_000) } },

        // Cash flow.
        NetCashProvidedByUsedInOperatingActivities: {
          units: { USD: durationEntries(company, 220_000) },
        },
        NetCashProvidedByUsedInInvestingActivities: {
          units: { USD: durationEntries(company, -90_000, -0.1) },
        },
        NetCashProvidedByUsedInFinancingActivities: {
          units: { USD: durationEntries(company, -60_000, -0.1) },
        },
        PaymentsToAcquirePropertyPlantAndEquipment: {
          units: { USD: durationEntries(company, 70_000) },
        },
        PaymentsOfDividendsCommonStock: { units: { USD: durationEntries(company, 30_000) } },
      },
    },
  }
}

const MOCK_ACCESSIONS: Record<
  string,
  { form: string; date: string; accession: string; document: string }[]
> = {
  AAPL: [
    {
      form: '10-K',
      date: '2024-02-01',
      accession: '0000000001-24-000001',
      document: 'aapl-mock-10k.htm',
    },
    {
      form: '10-Q',
      date: '2024-04-15',
      accession: '0000000001-24-000002',
      document: 'aapl-mock-10q.htm',
    },
  ],
  MSFT: [
    {
      form: '10-K',
      date: '2024-01-25',
      accession: '0000000002-24-000001',
      document: 'msft-mock-10k.htm',
    },
    {
      form: '10-Q',
      date: '2024-04-24',
      accession: '0000000002-24-000002',
      document: 'msft-mock-10q.htm',
    },
  ],
}

function submissionsFor(company: MockCompany) {
  const filings = MOCK_ACCESSIONS[company.symbol] ?? []
  return {
    cik: company.cikInt,
    filings: {
      recent: {
        form: filings.map((f) => f.form),
        filingDate: filings.map((f) => f.date),
        accessionNumber: filings.map((f) => f.accession),
        primaryDocument: filings.map((f) => f.document),
      },
    },
  }
}

// Mixed positive/negative/uncertain vocabulary (Loughran-McDonald terms like "growth",
// "strong", "loss", "decline", "uncertain" all appear in src/data/lm/*) so scoreText()
// (real algorithm, real word lists) computes a genuine non-trivial score against this
// fixture instead of a hand-picked number.
const MOCK_FILING_HTML = `<html><body>
<p>The Company reported strong revenue growth and improved profit margins this year.
Management remains confident about continued expansion, efficiency, and innovation.</p>
<p>However, certain segments saw a decline, one division recorded a modest loss, and the
Company continues to face uncertain macroeconomic conditions and risk.</p>
</body></html>`

const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json'

function tickersPayload() {
  return Object.fromEntries(
    MOCK_COMPANIES.map((company, index) => [
      String(index),
      { cik_str: company.cikInt, ticker: company.symbol, title: company.name },
    ]),
  )
}

async function mockHttpGetJson(url: string): Promise<unknown | null> {
  if (url === TICKERS_URL) return tickersPayload()

  if (url.includes('/companyfacts/')) {
    const cikMatch = url.match(/CIK(\d{10})/)
    const company = cikMatch ? findMockCompanyByCik(cikMatch[1]) : undefined
    return company ? companyFactsFor(company) : null
  }

  if (url.includes('/submissions/')) {
    const cikMatch = url.match(/CIK(\d{10})/)
    const company = cikMatch ? findMockCompanyByCik(cikMatch[1]) : undefined
    return company ? submissionsFor(company) : null
  }

  return null
}

async function mockHttpGetText(url: string): Promise<string | null> {
  // Every mock filing document lives under /Archives/edgar/data/{cikInt}/...
  const cikMatch = url.match(/\/Archives\/edgar\/data\/(\d+)\//)
  const company = cikMatch
    ? MOCK_COMPANIES.find((c) => String(c.cikInt) === cikMatch[1])
    : undefined
  return company ? MOCK_FILING_HTML : null
}

export interface SecEdgarInternal {
  httpGetJson: (url: string) => Promise<unknown | null>
  httpGetText: (url: string) => Promise<string | null>
}

export function installSecEdgarMocks(internal: SecEdgarInternal): void {
  internal.httpGetJson = mockHttpGetJson
  internal.httpGetText = mockHttpGetText
}
