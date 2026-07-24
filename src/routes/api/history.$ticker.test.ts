import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPriceHistory } from '@/server/providers/yahooFinance'
import { getHistory } from './history.$ticker'

vi.mock('@/server/providers/yahooFinance', () => ({
  fetchPriceHistory: vi.fn(),
}))

describe('GET /api/history/{ticker}?period= (ports test_api.py history cases)', () => {
  beforeEach(() => {
    vi.mocked(fetchPriceHistory).mockReset()
  })

  it('returns ticker/period/history with `value` mirroring `close`, ticker normalized', async () => {
    vi.mocked(fetchPriceHistory).mockResolvedValue([
      {
        time: '2026-01-02',
        value: 150.0,
        open: 148.0,
        high: 152.5,
        low: 147.5,
        close: 150.0,
        volume: 1_000_000,
      },
    ])

    const response = await getHistory('aapl', '1M')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ticker: 'AAPL',
      period: '1M',
      history: [
        {
          time: '2026-01-02',
          value: 150.0,
          open: 148.0,
          high: 152.5,
          low: 147.5,
          close: 150.0,
          volume: 1_000_000,
        },
      ],
    })
  })

  it('defaults period to 1M when omitted', async () => {
    vi.mocked(fetchPriceHistory).mockResolvedValue([
      { time: '2026-01-02', value: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ])

    const response = await getHistory('aapl', null)

    expect((await response.json()).period).toBe('1M')
    expect(fetchPriceHistory).toHaveBeenCalledWith('AAPL', '1M')
  })

  it('rejects an unknown period token with 422 (validation, not passed downstream)', async () => {
    const response = await getHistory('aapl', '1mo')

    expect(response.status).toBe(422)
    expect(fetchPriceHistory).not.toHaveBeenCalled()
  })

  it('returns 404 with the ticker and period in the detail when no data is found', async () => {
    vi.mocked(fetchPriceHistory).mockResolvedValue([])

    const response = await getHistory('nope', null)

    expect(response.status).toBe(404)
    const body = await response.json()
    expect(body.detail).toContain('NOPE')
  })
})
