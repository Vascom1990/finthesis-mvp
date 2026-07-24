import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchStatements, lookupCik } from '@/server/providers/secEdgar'
import { readPayload, writePayload } from '@/server/store'
import { getStatements } from './statements.$symbol'

vi.mock('@/server/providers/secEdgar', () => ({
  lookupCik: vi.fn(),
  fetchStatements: vi.fn(),
}))
vi.mock('@/server/store', () => ({
  readPayload: vi.fn(),
  writePayload: vi.fn(),
}))
vi.mock('@/server/db', () => ({ db: {} }))

const SAMPLE_STATEMENTS = {
  income: {
    annual: {
      periods: ['2023-12-31'],
      lineItems: [
        { label: 'Revenue', concept: 'Revenues', unit: 'USD', values: { '2023-12-31': 120.0 } },
      ],
    },
    quarterly: { periods: [], lineItems: [] },
  },
  balance: { annual: { periods: [], lineItems: [] }, quarterly: { periods: [], lineItems: [] } },
  cashFlow: { annual: { periods: [], lineItems: [] }, quarterly: { periods: [], lineItems: [] } },
}

describe('GET /api/statements/{symbol} (ports test_api.py statements cases)', () => {
  beforeEach(() => {
    vi.mocked(lookupCik).mockReset()
    vi.mocked(fetchStatements).mockReset()
    vi.mocked(readPayload).mockReset().mockResolvedValue(null)
    vi.mocked(writePayload).mockReset()
  })

  it('returns normalized statements and caches them through the store', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(fetchStatements).mockResolvedValue(SAMPLE_STATEMENTS)

    const response = await getStatements('aapl')

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.symbol).toBe('AAPL')
    expect(body.cik).toBe('0000320193')
    expect(body.income.annual.line_items[0]).toEqual({
      label: 'Revenue',
      concept: 'Revenues',
      unit: 'USD',
      values: { '2023-12-31': 120.0 },
    })

    expect(writePayload).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ symbol: 'AAPL', source: 'sec_edgar', payloadType: 'statements' }),
    )
  })

  it('returns a friendly 404 for a non-US symbol (no CIK)', async () => {
    vi.mocked(lookupCik).mockResolvedValue(null)

    const response = await getStatements('nesn.sw')

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.detail).toContain('US-listed')
    expect(body.detail).toContain('NESN.SW')
  })

  it('serves a fresh cache without refetching', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    const cachedBody = {
      symbol: 'AAPL',
      cik: '0000320193',
      income: {
        annual: { periods: [], line_items: [] },
        quarterly: { periods: [], line_items: [] },
      },
      balance: {
        annual: { periods: [], line_items: [] },
        quarterly: { periods: [], line_items: [] },
      },
      cash_flow: {
        annual: { periods: [], line_items: [] },
        quarterly: { periods: [], line_items: [] },
      },
    }
    vi.mocked(readPayload).mockResolvedValue({
      id: 1,
      symbol: 'AAPL',
      source: 'sec_edgar',
      payloadType: 'statements',
      asOf: new Date(),
      data: cachedBody,
    })

    const response = await getStatements('aapl')

    expect(response.status).toBe(200)
    expect((await response.json()).cik).toBe('0000320193')
    expect(fetchStatements).not.toHaveBeenCalled()
  })

  it('returns 404 with "No statement data" when EDGAR has nothing usable', async () => {
    vi.mocked(lookupCik).mockResolvedValue('0000320193')
    vi.mocked(fetchStatements).mockResolvedValue(null)

    const response = await getStatements('aapl')

    expect(response.status).toBe(404)
    expect((await response.json()).detail).toContain('No statement data')
  })
})
