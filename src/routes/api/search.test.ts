import { beforeEach, describe, expect, it, vi } from 'vitest'
import { searchSymbols } from '@/server/providers/yahooFinance'
import { getSearch } from './search'

vi.mock('@/server/providers/yahooFinance', () => ({
  searchSymbols: vi.fn(),
}))

describe('GET /api/search?q= (ports test_api.py search cases)', () => {
  beforeEach(() => {
    vi.mocked(searchSymbols).mockReset()
  })

  it('maps matches to {symbol, name, exchange, type}', async () => {
    vi.mocked(searchSymbols).mockResolvedValue([
      { symbol: 'BTC-USD', name: 'Bitcoin USD', exchange: 'CCC', type: 'CRYPTOCURRENCY' },
    ])

    const response = await getSearch('bitcoin')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      { symbol: 'BTC-USD', name: 'Bitcoin USD', exchange: 'CCC', type: 'CRYPTOCURRENCY' },
    ])
  })

  it('downgrades an upstream provider failure to 200 []', async () => {
    vi.mocked(searchSymbols).mockRejectedValue(new Error('provider unavailable'))
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await getSearch('x')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([])
    consoleSpy.mockRestore()
  })
})
