import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { lookupCik } from './providers/secEdgar'
import { readPayload, writePayload } from './store'
import { edgarCached, edgarNotFoundMessage } from './edgarCache'

vi.mock('./providers/secEdgar', () => ({
  lookupCik: vi.fn(),
}))
vi.mock('./store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('./config', () => ({ settings: { mockProviders: false } }))

const schema = z.object({ value: z.string() })
const DB = {} as never

describe('edgarNotFoundMessage', () => {
  it('names the feature and the rejected symbol', () => {
    expect(edgarNotFoundMessage('SEC filings', 'NESN.SW')).toBe(
      "SEC filings are available for US-listed symbols only; 'NESN.SW' was not found in SEC EDGAR.",
    )
  })

  it('produces the identical wording regardless of the calling route', () => {
    // Regression for review #6: the message used to be duplicated verbatim in two
    // routes and could drift; both call sites now share this one function.
    const a = edgarNotFoundMessage('Financial statements', 'NESN.SW')
    const b = edgarNotFoundMessage('SEC filings', 'NESN.SW')
    expect(a.replace('Financial statements', 'SEC filings')).toBe(b)
  })
})

describe('edgarCached', () => {
  beforeEach(() => {
    vi.mocked(lookupCik).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  it('rejects an unlisted symbol with the shared not-found message', async () => {
    vi.mocked(lookupCik).mockResolvedValue(null)

    await expect(
      edgarCached({
        db: DB,
        symbol: 'NESN.SW',
        payloadType: 'thing',
        ttlMs: 60_000,
        label: 'SEC filings',
        noDataDetail: (s) => `No data for '${s}'.`,
        source: 'sec_edgar',
        schema,
        fetch: vi.fn(),
        build: vi.fn(),
      }),
    ).rejects.toMatchObject({
      status: 404,
      detail: edgarNotFoundMessage('SEC filings', 'NESN.SW'),
    })
  })

  it('resolves the CIK once and threads it into fetch/build', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    const fetchFn = vi.fn().mockResolvedValue({ value: 'raw' })
    const buildFn = vi.fn((sym: string, cik: string, data: { value: string }) => ({
      symbol: sym,
      cik,
      value: data.value,
    }))

    const result = await edgarCached({
      db: DB,
      symbol: 'AAPL',
      payloadType: 'thing',
      ttlMs: 60_000,
      label: 'SEC filings',
      noDataDetail: (s) => `No data for '${s}'.`,
      source: 'sec_edgar',
      schema: z.object({ symbol: z.string(), cik: z.string(), value: z.string() }),
      fetch: fetchFn,
      build: buildFn,
    })

    expect(fetchFn).toHaveBeenCalledWith('0000320193')
    expect(buildFn).toHaveBeenCalledWith('AAPL', '0000320193', { value: 'raw' })
    expect(result).toEqual({ symbol: 'AAPL', cik: '0000320193', value: 'raw' })
  })
})
