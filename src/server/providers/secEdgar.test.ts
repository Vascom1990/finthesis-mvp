// Ported from backend/tests/test_sec_edgar.py's CIK-lookup cases (EDGAR-03).
//
// Every test patches `httpGetJson` (the single choke point for network access, mirroring
// the Python suite's `sec_edgar._http_get_json` patch) and resets the in-process CIK-map
// cache so tests don't leak state.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TICKERS } from './__fixtures__/secEdgar.fixtures'
import * as secEdgar from './secEdgar'

beforeEach(() => {
  secEdgar.resetCikCacheForTests()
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
