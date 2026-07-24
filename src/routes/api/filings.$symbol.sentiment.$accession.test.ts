import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchFilingText, fetchFilings, lookupCik } from '@/server/providers/secEdgar'
import { readPayload, writePayload } from '@/server/store'
import { getFilingSentiment } from './filings.$symbol.sentiment.$accession'

vi.mock('@/server/providers/secEdgar', () => ({
  lookupCik: vi.fn(),
  fetchFilings: vi.fn(),
  fetchFilingText: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

const ACCESSION = '0000320193-24-000081'

function seedFilingsCache(url = 'https://sec.gov/aapl-20240629.htm', form = '10-Q') {
  vi.mocked(readPayload).mockImplementation(async (_db, _sym, payloadType: string) => {
    if (payloadType === 'filings') {
      return {
        id: 1,
        symbol: 'AAPL',
        source: 'sec_edgar',
        payloadType: 'filings',
        asOf: new Date(),
        data: { symbol: 'AAPL', cik: '0000320193', filings: [{ form, url, accession: ACCESSION }] },
      }
    }
    return null
  })
}

describe('GET /api/filings/{symbol}/sentiment/{accession} (ports test_api.py sentiment cases)', () => {
  beforeEach(() => {
    vi.mocked(lookupCik).mockReset()
    vi.mocked(fetchFilings).mockReset()
    vi.mocked(fetchFilingText).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  it('computes real LM sentiment from filing text and caches it per-accession', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    seedFilingsCache()
    // "able"/"abundant" are LM-positive, "abandon" is LM-negative.
    vi.mocked(fetchFilingText).mockResolvedValue('Able and abundant, not abandon.')

    const response = await getFilingSentiment('aapl', ACCESSION)

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.symbol).toBe('AAPL')
    expect(body.accession).toBe(ACCESSION)
    expect(body.form).toBe('10-Q')
    expect(body.positive).toBe(2)
    expect(body.negative).toBe(1)
    expect(Math.round(body.score * 1000) / 1000).toBe(Math.round(((2 - 1) / 3) * 1000) / 1000)

    expect(writePayload).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        symbol: 'AAPL',
        source: 'sec_edgar+lm',
        payloadType: `sentiment:${ACCESSION}`,
      }),
    )
  })

  it('serves the cached score without refetching the filing text', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(readPayload).mockImplementation(async (_db, _sym, payloadType: string) => {
      if (payloadType === `sentiment:${ACCESSION}`) {
        return {
          id: 1,
          symbol: 'AAPL',
          source: 'sec_edgar+lm',
          payloadType: `sentiment:${ACCESSION}`,
          asOf: new Date(),
          data: {
            symbol: 'AAPL',
            accession: ACCESSION,
            form: '10-Q',
            score: 0.33,
            positive: 2,
            negative: 1,
            uncertainty: 0,
            total_words: 5,
          },
        }
      }
      return null
    })

    const response = await getFilingSentiment('aapl', ACCESSION)

    expect(response.status).toBe(200)
    expect((await response.json()).score).toBe(0.33)
    expect(fetchFilingText).not.toHaveBeenCalled()
  })

  it('returns a friendly 404 for a non-US symbol (no CIK)', async () => {
    vi.mocked(lookupCik).mockResolvedValue(null)

    const response = await getFilingSentiment('nesn.sw', ACCESSION)

    expect(response.status).toBe(404)
    expect((await response.json()).detail).toContain('US-listed')
  })

  it('returns 404 "not found" when the accession cannot be resolved to a filing', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(fetchFilings).mockResolvedValue([])

    const response = await getFilingSentiment('aapl', '9999999999-99-999999')

    expect(response.status).toBe(404)
    expect((await response.json()).detail).toContain('not found')
  })

  it('returns 502 (distinct from the 404s) when filing text is unfetchable', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    seedFilingsCache()
    vi.mocked(fetchFilingText).mockResolvedValue(null)

    const response = await getFilingSentiment('aapl', ACCESSION)

    expect(response.status).toBe(502)
    expect((await response.json()).detail).toContain('Could not retrieve')
  })

  it('rejects a malformed accession with 404 before any lookup/DB work', async () => {
    const response = await getFilingSentiment('aapl', 'not-an-accession')

    expect(response.status).toBe(404)
    expect((await response.json()).detail).toContain('not a valid accession')
    expect(lookupCik).not.toHaveBeenCalled()
  })

  it('returns 404 "no scorable document" for a document-less (index-folder, trailing-slash) filing', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    seedFilingsCache('https://www.sec.gov/Archives/edgar/data/320193/000032019324000081/', '8-K')

    const response = await getFilingSentiment('aapl', ACCESSION)

    expect(response.status).toBe(404)
    expect((await response.json()).detail).toContain('no scorable document')
    expect(fetchFilingText).not.toHaveBeenCalled()
  })
})
