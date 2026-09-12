// Ported from backend/tests/test_sec_edgar.py's CIK-lookup and filings/filing-text cases
// (EDGAR-03, EDGAR-04, EDGAR-05).
//
// Every test patches `_internal.httpGetJson`/`_internal.httpGetText` (the single choke
// points for network access, mirroring the Python suite's `sec_edgar._http_get_json` /
// `sec_edgar.requests.get` patches) and resets the in-process CIK-map cache so tests
// don't leak state.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FACTS, SUBMISSIONS, TICKERS } from './__fixtures__/secEdgar.fixtures'
import * as secEdgar from './secEdgar'

beforeEach(() => {
  secEdgar.resetCikCacheForTests()
  secEdgar.resetSecEdgarRateLimitTrackerForTests()
})

afterEach(() => {
  secEdgar.resetCikCacheForTests()
  vi.restoreAllMocks()
})

function mockTickers(payload: unknown = TICKERS) {
  return vi.spyOn(secEdgar._internal, 'httpGetJson').mockImplementation(async (url: string) => {
    if (url === secEdgar.TICKERS_URL) return payload
    throw new Error(`unexpected URL: ${url}`)
  })
}

describe('lookupCik (ports test_sec_edgar.py CIK cases)', () => {
  it('zero-pads and uppercases a known symbol', async () => {
    mockTickers()

    await expect(secEdgar.lookupCik('aapl')).resolves.toBe('0000320193')
    await expect(secEdgar.lookupCik('MSFT')).resolves.toBe('0000789019')
  })

  it('returns null for an unknown (e.g. non-US) symbol', async () => {
    mockTickers()

    await expect(secEdgar.lookupCik('NESN.SW')).resolves.toBeNull()
  })

  it('returns null on a transient failure and does not cache the miss (retries)', async () => {
    const fake = vi.spyOn(secEdgar._internal, 'httpGetJson').mockResolvedValue(null)

    await expect(secEdgar.lookupCik('AAPL')).resolves.toBeNull()
    // A failed load must not be memoized as an empty map: a retry hits the network again.
    await expect(secEdgar.lookupCik('AAPL')).resolves.toBeNull()
    expect(fake).toHaveBeenCalledTimes(2)
  })

  it('caches a successful load — a second lookup does not refetch', async () => {
    const fake = mockTickers()

    await secEdgar.lookupCik('AAPL')
    await secEdgar.lookupCik('MSFT')

    expect(fake).toHaveBeenCalledTimes(1)
  })
})

function mockFacts(payload: unknown = FACTS) {
  return vi.spyOn(secEdgar._internal, 'httpGetJson').mockImplementation(async () => payload)
}

describe('fetchStatements (ports test_sec_edgar.py statement-normalization cases)', () => {
  it('normalizes annual and quarterly income, applying the later-filed restatement', async () => {
    mockFacts()

    const statements = await secEdgar.fetchStatements('0000320193')

    expect(statements).not.toBeNull()
    const incomeAnnual = statements!.income.annual
    // Columns are period ends, most recent first (union across line items).
    expect(incomeAnnual.periods).toEqual(['2023-12-31', '2022-12-31'])

    const byLabel = Object.fromEntries(incomeAnnual.lineItems.map((item) => [item.label, item]))
    expect(byLabel['Revenue'].values).toEqual({ '2023-12-31': 120, '2022-12-31': 100 })
    expect(byLabel['Revenue'].concept).toBe('RevenueFromContractWithCustomerExcludingAssessedTax')
    expect(byLabel['Net Income'].values).toEqual({ '2023-12-31': 40 })
    // EPS carries its own unit.
    expect(byLabel['EPS (Diluted)'].unit).toBe('USD/shares')

    // Quarterly income: the later-filed restatement (30) wins over the earlier (28).
    const incomeQuarterly = statements!.income.quarterly
    const qRevenue = incomeQuarterly.lineItems.find((item) => item.label === 'Revenue')
    expect(qRevenue!.values).toEqual({ '2023-03-31': 30 })
  })

  it('splits the balance sheet by filing form (10-K annual snapshot, 10-Q quarterly snapshot)', async () => {
    mockFacts()

    const statements = await secEdgar.fetchStatements('0000320193')

    const balance = statements!.balance
    const annualAssets = balance.annual.lineItems.find((item) => item.label === 'Total Assets')
    const quarterlyAssets = balance.quarterly.lineItems.find(
      (item) => item.label === 'Total Assets',
    )
    expect(annualAssets!.values).toEqual({ '2023-12-31': 500 }) // 10-K snapshot
    expect(quarterlyAssets!.values).toEqual({ '2023-03-31': 480 }) // 10-Q snapshot
  })

  it('returns null when there is no us-gaap data', async () => {
    mockFacts({ cik: 1, facts: {} })

    await expect(secEdgar.fetchStatements('0000000001')).resolves.toBeNull()
  })

  it('returns null on a transport failure (best-effort, never throws)', async () => {
    vi.spyOn(secEdgar._internal, 'httpGetJson').mockResolvedValue(null)

    await expect(secEdgar.fetchStatements('0000320193')).resolves.toBeNull()
  })
})

function mockSubmissions(payload: unknown = SUBMISSIONS) {
  return vi.spyOn(secEdgar._internal, 'httpGetJson').mockImplementation(async () => payload)
}

describe('fetchFilings (ports test_sec_edgar.py filings cases)', () => {
  it('normalizes filings most-recent-first and builds Archives URLs', async () => {
    mockSubmissions()

    const filings = await secEdgar.fetchFilings('0000320193')

    expect(filings).not.toBeNull()
    expect(filings!.map((f) => f.form)).toEqual(['10-Q', '8-K'])
    expect(filings![0].filedDate).toBe('2024-08-02')
    // Archives URL: CIK loses its zero-padding, accession loses its dashes.
    expect(filings![0].url).toBe(
      'https://www.sec.gov/Archives/edgar/data/320193/000032019324000081/aapl-20240629.htm',
    )
    // A filing with no primary document links to its index folder (trailing slash).
    expect(filings![1].url).toBe(
      'https://www.sec.gov/Archives/edgar/data/320193/000032019324000075/',
    )
  })

  it('caps at MAX_FILINGS', async () => {
    const n = secEdgar.MAX_FILINGS + 10
    mockSubmissions({
      filings: {
        recent: {
          form: Array(n).fill('8-K'),
          filingDate: Array(n).fill('2024-01-02'),
          accessionNumber: Array(n).fill('0000320193-24-000081'),
          primaryDocument: Array(n).fill('doc.htm'),
        },
      },
    })

    const filings = await secEdgar.fetchFilings('0000320193')

    expect(filings).toHaveLength(secEdgar.MAX_FILINGS)
  })

  it('skips malformed dates', async () => {
    mockSubmissions({
      filings: {
        recent: {
          form: ['10-K', '8-K'],
          filingDate: ['not-a-date', '2024-07-15'],
          accessionNumber: ['0000320193-24-000081', '0000320193-24-000075'],
          primaryDocument: ['a.htm', 'b.htm'],
        },
      },
    })

    const filings = await secEdgar.fetchFilings('0000320193')

    // The unparseable row is dropped; the valid one survives.
    expect(filings!.map((f) => f.form)).toEqual(['8-K'])
  })

  it('tolerates mismatched (short) parallel arrays', async () => {
    // A short accession/date array must not throw — the incomplete rows are skipped and
    // the fully-populated one survives.
    mockSubmissions({
      filings: {
        recent: {
          form: ['10-K', '8-K', '4'],
          filingDate: ['2024-08-02'], // only one date present
          accessionNumber: ['0000320193-24-000081'], // only one accession
          primaryDocument: ['a.htm'],
        },
      },
    })

    const filings = await secEdgar.fetchFilings('0000320193')

    expect(filings!.map((f) => f.form)).toEqual(['10-K'])
  })

  it('skips null values in otherwise-full arrays', async () => {
    // A present-but-null value in any required field must skip that row rather than
    // throw — otherwise a null accession/form would 500 the endpoint.
    mockSubmissions({
      filings: {
        recent: {
          form: ['10-K', null, '8-K', '4'],
          filingDate: ['2024-08-02', '2024-07-15', '2024-06-01', '2024-05-01'],
          accessionNumber: [
            '0000320193-24-000081',
            '0000320193-24-000082',
            null, // null accession -> would break filingUrl
            '0000320193-24-000084',
          ],
          // Null primary document must fall back to the index folder, not literal "null".
          primaryDocument: ['a.htm', 'b.htm', 'c.htm', null],
        },
      },
    })

    const filings = await secEdgar.fetchFilings('0000320193')

    // Rows 2 (null form) and 3 (null accession) are dropped; rows 1 and 4 survive.
    expect(filings!.map((f) => f.form)).toEqual(['10-K', '4'])
    // The null-primary-document row links to its index folder (trailing slash).
    expect(filings![1].url).toBe(
      'https://www.sec.gov/Archives/edgar/data/320193/000032019324000084/',
    )
  })

  it('returns null when filings.recent is empty', async () => {
    mockSubmissions({ filings: { recent: {} } })

    await expect(secEdgar.fetchFilings('0000320193')).resolves.toBeNull()
  })

  it('returns null on a transport failure (best-effort, never throws)', async () => {
    vi.spyOn(secEdgar._internal, 'httpGetJson').mockResolvedValue(null)

    await expect(secEdgar.fetchFilings('0000320193')).resolves.toBeNull()
  })
})

describe('fetchFilingText (ports test_sec_edgar.py filing-text cases)', () => {
  it('strips HTML and drops script/style contents', async () => {
    const html =
      '<html><head><style>.x{color:red}</style></head>' +
      '<body><p>Revenue grew strongly</p>' +
      "<script>trackMe('secret')</script></body></html>"
    vi.spyOn(secEdgar._internal, 'httpGetText').mockResolvedValue(html)

    const text = await secEdgar.fetchFilingText('https://www.sec.gov/x.htm')

    expect(text).toContain('Revenue grew strongly')
    // Script and style contents must not leak into the text we score.
    expect(text).not.toContain('secret')
    expect(text).not.toContain('color:red')
  })

  it('returns null on a transport failure (best-effort, never throws)', async () => {
    vi.spyOn(secEdgar._internal, 'httpGetText').mockResolvedValue(null)

    await expect(secEdgar.fetchFilingText('https://www.sec.gov/x.htm')).resolves.toBeNull()
  })
})

describe('SEC EDGAR rate-limit heuristic (REQ-pcrl-006, shared module proof)', () => {
  it('classifies the 3rd consecutive failure across different functions as a possible rate limit', async () => {
    vi.spyOn(secEdgar._internal, 'httpGetJson').mockResolvedValue(null)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await secEdgar.fetchStatements('0000320193')
    await secEdgar.fetchFilings('0000320193')
    expect(warnSpy).not.toHaveBeenCalled()

    await secEdgar.lookupCik('AAPL')

    expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/rate.?limit/i))
  })

  it('resets the streak on a success, so a single subsequent failure is not flagged', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(secEdgar._internal, 'httpGetJson')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(FACTS)
      .mockResolvedValueOnce(null)

    await secEdgar.fetchStatements('0000320193')
    await secEdgar.fetchStatements('0000320193')
    await secEdgar.fetchStatements('0000320193')
    await secEdgar.fetchStatements('0000320193')

    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('tracks independently from the yahooFinance provider key', async () => {
    // Sanity: the module doesn't crash / misattribute when only secEdgar fails.
    vi.spyOn(secEdgar._internal, 'httpGetJson').mockResolvedValue(null)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await secEdgar.fetchStatements('0000320193')
    await secEdgar.fetchStatements('0000320193')
    await secEdgar.fetchStatements('0000320193')

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('secEdgar'))
  })
})
