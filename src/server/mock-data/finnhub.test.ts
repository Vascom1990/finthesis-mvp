// Finding 87-1: the MOCK_PROVIDERS seam for Finnhub returned the raw article array
// directly instead of the `{ status, data }` shape `_internal.httpGetJson` is typed to
// return. fetchCompanyNews destructures `.status`/`.data` off that result, so under the
// mock seam both were `undefined` and the "not an array" guard turned every mocked call
// into a `null` — the opposite of what MOCK_PROVIDERS=true is supposed to produce.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { settings } from '../config'
import { _internal, fetchCompanyNews } from '../providers/finnhub'
import { MOCK_DEFAULT, MOCK_NOT_FOUND_SYMBOL } from './constants'
import { installFinnhubMocks } from './finnhub'

const originalHttpGetJson = _internal.httpGetJson
let originalKey: string | null

beforeEach(() => {
  originalKey = settings.finnhubApiKey
  settings.finnhubApiKey = 'mock-providers-key'
  installFinnhubMocks(_internal)
})

afterEach(() => {
  settings.finnhubApiKey = originalKey
  _internal.httpGetJson = originalHttpGetJson
})

describe('installFinnhubMocks (finding 87-1)', () => {
  it('returns articles for a known mock company, not null', async () => {
    const articles = await fetchCompanyNews(MOCK_DEFAULT.symbol)

    expect(articles).not.toBeNull()
    expect(articles!.length).toBeGreaterThan(0)
    expect(articles![0].headline).toContain(MOCK_DEFAULT.symbol)
  })

  it('returns an empty (not null) list for a symbol with no mock company', async () => {
    await expect(fetchCompanyNews(MOCK_NOT_FOUND_SYMBOL)).resolves.toEqual([])
  })
})
