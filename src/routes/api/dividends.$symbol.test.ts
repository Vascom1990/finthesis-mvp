import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchDividends } from '@/server/providers/yahooFinance'
import { getDividends } from './dividends.$symbol'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchDividends: vi.fn(),
}))

describe('GET /api/dividends/{symbol} (ports test_api.py dividends cases)', () => {
  beforeEach(() => {
    vi.mocked(fetchDividends).mockReset()
  })

  it('returns oldest-first {ex_date, amount} events, symbol upper-cased', async () => {
    vi.mocked(fetchDividends).mockResolvedValue([
      { exDate: '2023-02-10', amount: 0.23 },
      { exDate: '2023-05-12', amount: 0.24 },
    ])

    const response = await getDividends('aapl')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      symbol: 'AAPL',
      dividends: [
        { ex_date: '2023-02-10', amount: 0.23 },
        { ex_date: '2023-05-12', amount: 0.24 },
      ],
    })
  })

  it('returns 200 {dividends: []} rather than 404 for a non-paying/unknown symbol', async () => {
    vi.mocked(fetchDividends).mockResolvedValue([])

    const response = await getDividends('goog')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ symbol: 'GOOG', dividends: [] })
  })
})
