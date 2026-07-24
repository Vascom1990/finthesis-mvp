import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchFilings, lookupCik } from '@/server/providers/secEdgar'
import { readPayload, writePayload } from '@/server/store'
import { getFilings } from './filings.$symbol'

vi.mock('@/server/providers/secEdgar', () => ({
  lookupCik: vi.fn(),
  fetchFilings: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

const SAMPLE_FILING = {
  form: '10-Q',
  filedDate: '2024-08-02',
  url: 'https://www.sec.gov/Archives/edgar/data/320193/000032019324000081/aapl-20240629.htm',
  accession: '0000320193-24-000081',
}

function mixedFilings() {
  const forms = ['4', '10-Q', '4', '8-K', '4', '10-K', '4', '10-K/A', '4', 'DEF 14A']
  return forms.map((form, i) => ({
    form,
    filedDate: '2024-01-01',
    url: `https://sec.gov/${i}.htm`,
    accession: `0000320193-24-${String(i).padStart(6, '0')}`,
  }))
}

describe('GET /api/filings/{symbol}?forms= (ports test_api.py filings cases)', () => {
  beforeEach(() => {
    vi.mocked(lookupCik).mockReset()
    vi.mocked(fetchFilings).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  it('returns normalized filings and caches them through the store', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(fetchFilings).mockResolvedValue([SAMPLE_FILING])

    const response = await getFilings('aapl', null)

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.symbol).toBe('AAPL')
    expect(body.cik).toBe('0000320193')
    expect(body.filings[0]).toEqual({
      form: '10-Q',
      filed_date: '2024-08-02',
      url: SAMPLE_FILING.url,
      accession: '0000320193-24-000081',
    })
    expect(writePayload).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ symbol: 'AAPL', source: 'sec_edgar', payloadType: 'filings' }),
    )
  })

  it('returns a friendly 404 for a non-US symbol (no CIK)', async () => {
    vi.mocked(lookupCik).mockResolvedValue(null)

    const response = await getFilings('nesn.sw', null)

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.detail).toContain('US-listed')
    expect(body.detail).toContain('NESN.SW')
  })

  it('serves a fresh cache without refetching', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'sec_edgar',
      payloadType: 'filings',
      asOf: new Date(),
      data: {
        symbol: 'AAPL',
        cik: '0000320193',
        filings: [
          {
            form: '10-Q',
            filed_date: '2024-08-02',
            url: SAMPLE_FILING.url,
            accession: SAMPLE_FILING.accession,
          },
        ],
      },
    })

    const response = await getFilings('aapl', null)

    expect(response.status).toBe(200)
    expect((await response.json()).filings[0].form).toBe('10-Q')
    expect(fetchFilings).not.toHaveBeenCalled()
  })

  it('returns 404 with "No filings available" when EDGAR has nothing usable', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(fetchFilings).mockResolvedValue(null)

    const response = await getFilings('aapl', null)

    expect(response.status).toBe(404)
    expect((await response.json()).detail).toContain('No filings available')
  })

  it('filters by forms, preserving order, dropping non-matches, keeping amendments under their base form', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(fetchFilings).mockResolvedValue(mixedFilings())

    const response = await getFilings('aapl', '10-K,10-Q,8-K')

    expect(response.status).toBe(200)
    const forms = (await response.json()).filings.map((f: { form: string }) => f.form)
    expect(forms).toEqual(['10-Q', '8-K', '10-K', '10-K/A'])
  })

  it('caps both the default (unfiltered) and filtered results at 50', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    const many = Array.from({ length: 60 }, (_, i) => ({
      form: '8-K',
      filedDate: '2024-01-01',
      url: `https://sec.gov/${i}.htm`,
      accession: `0000320193-24-${String(i).padStart(6, '0')}`,
    }))
    vi.mocked(fetchFilings).mockResolvedValue(many)

    const defaultResponse = await getFilings('aapl', null)
    vi.mocked(readPayload).mockResolvedValueOnce(null) // second call must also refetch since no cache is written by the mock
    const filteredResponse = await getFilings('aapl', '8-K')

    expect((await defaultResponse.json()).filings).toHaveLength(50)
    expect((await filteredResponse.json()).filings).toHaveLength(50)
  })

  it('discards a stale-schema cached payload (predates `accession`) and refetches', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'sec_edgar',
      payloadType: 'filings',
      asOf: new Date(),
      data: {
        symbol: 'AAPL',
        cik: '0000320193',
        filings: [{ form: '10-Q', filed_date: '2024-08-02', url: 'https://sec.gov/a.htm' }], // missing `accession`
      },
    })
    vi.mocked(fetchFilings).mockResolvedValue([SAMPLE_FILING])

    const response = await getFilings('aapl', null)

    expect(response.status).toBe(200)
    expect((await response.json()).filings[0].accession).toBe('0000320193-24-000081')
  })
})
