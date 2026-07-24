// Ported verbatim (values unchanged) from backend/tests/test_sec_edgar.py's module-level
// fixture constants (TICKERS / FACTS / SUBMISSIONS) — the parity oracle for the TS EDGAR
// provider tests (tasks.md T8–T10, Phase 1). Kept here, ahead of Phase 1, so the fixtures
// exist before any test imports them (tasks.md T7).

// A tiny company_tickers.json stand-in: {index: {cik_str, ticker, title}}.
export const TICKERS = {
  '0': { cik_str: 320193, ticker: 'AAPL', title: 'Apple Inc.' },
  '1': { cik_str: 789019, ticker: 'MSFT', title: 'Microsoft Corp.' },
}

// A minimal companyfacts payload exercising annual (10-K), quarterly (10-Q), a restated
// value (later `filed` wins), an instant balance-sheet concept, and EPS (USD/shares).
export const FACTS = {
  cik: 320193,
  entityName: 'Apple Inc.',
  facts: {
    'us-gaap': {
      Revenues: {
        units: {
          USD: [
            // Annual (full-year 10-K spans).
            { start: '2022-01-01', end: '2022-12-31', val: 100, form: '10-K', filed: '2023-02-01' },
            { start: '2023-01-01', end: '2023-12-31', val: 120, form: '10-K', filed: '2024-02-01' },
            // A quarter (10-Q, ~90 days).
            { start: '2023-01-01', end: '2023-03-31', val: 30, form: '10-Q', filed: '2023-04-15' },
            // An earlier filing of the same quarter, later restated below.
            { start: '2023-01-01', end: '2023-03-31', val: 28, form: '10-Q', filed: '2023-04-10' },
          ],
        },
      },
      NetIncomeLoss: {
        units: {
          USD: [
            { start: '2023-01-01', end: '2023-12-31', val: 40, form: '10-K', filed: '2024-02-01' },
          ],
        },
      },
      EarningsPerShareDiluted: {
        units: {
          'USD/shares': [
            {
              start: '2023-01-01',
              end: '2023-12-31',
              val: 6.13,
              form: '10-K',
              filed: '2024-02-01',
            },
          ],
        },
      },
      Assets: {
        units: {
          USD: [
            { end: '2023-12-31', val: 500, form: '10-K', filed: '2024-02-01' },
            { end: '2023-03-31', val: 480, form: '10-Q', filed: '2023-04-15' },
          ],
        },
      },
    },
  },
}

// A minimal submissions payload: `filings.recent` stores each field as a parallel array.
export const SUBMISSIONS = {
  cik: 320193,
  filings: {
    recent: {
      form: ['10-Q', '8-K'],
      filingDate: ['2024-08-02', '2024-07-15'],
      accessionNumber: ['0000320193-24-000081', '0000320193-24-000075'],
      primaryDocument: ['aapl-20240629.htm', ''],
    },
  },
}
