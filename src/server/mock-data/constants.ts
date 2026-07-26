// Shared identifiers for the E2E mock-data fixtures (MOCK_PROVIDERS=true — see
// e2e/README.md). Every provider's mock module keys off these so a symbol resolves to
// the same fake company across price/history/overview/statements/filings/news.
//
// Company names match the real ones so the UI reads naturally, but every number below is
// invented — these are not live Apple/Microsoft financials.
export interface MockCompany {
  symbol: string
  name: string
  exchange: string
  cik: string // 10-digit zero-padded, EDGAR's format
  cikInt: number // same value, as EDGAR's Archives URLs use it (no leading zeros)
}

export const MOCK_DEFAULT: MockCompany = {
  symbol: 'AAPL',
  name: 'Apple Inc.',
  exchange: 'NMS',
  cik: '0000000001',
  cikInt: 1,
}

export const MOCK_SEARCH_TARGET: MockCompany = {
  symbol: 'MSFT',
  name: 'Microsoft Corporation',
  exchange: 'NMS',
  cikInt: 2,
  cik: '0000000002',
}

export const MOCK_COMPANIES: readonly MockCompany[] = [MOCK_DEFAULT, MOCK_SEARCH_TARGET]

// Deliberately absent from every mock provider below, so tests can exercise the
// not-found/empty-state UI without any special-casing in the mocks themselves.
export const MOCK_NOT_FOUND_SYMBOL = 'ZZZZ'

export function findMockCompany(symbol: string): MockCompany | undefined {
  const upper = symbol.trim().toUpperCase()
  return MOCK_COMPANIES.find((company) => company.symbol === upper)
}

export function findMockCompanyByCik(cik: string): MockCompany | undefined {
  return MOCK_COMPANIES.find((company) => company.cik === cik)
}
