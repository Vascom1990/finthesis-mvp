import { describe, it, expect, vi, beforeEach } from 'vitest'
import axios from 'axios'
import { searchSymbols } from './api'

vi.mock('axios')

const mockGet = vi.mocked(axios.get)

const suggestion = { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NMS', type: 'EQUITY' }

beforeEach(() => {
  vi.clearAllMocks()
  mockGet.mockResolvedValue({ data: [suggestion] })
})

describe('searchSymbols', () => {
  it('sends the query and returns the suggestions', async () => {
    await expect(searchSymbols('appl')).resolves.toEqual([suggestion])

    const [url, config] = mockGet.mock.calls[0]
    expect(url).toMatch(/\/api\/search$/)
    expect(config).toMatchObject({ params: { q: 'appl' } })
  })

  it('trims the query before sending it', async () => {
    await searchSymbols('  aapl  ')

    expect(mockGet.mock.calls[0][1]).toMatchObject({ params: { q: 'aapl' } })
  })

  it.each([['an empty query', ''], ['a whitespace-only query', '   ']])(
    'resolves to an empty list without a request for %s',
    async (_label, query) => {
      await expect(searchSymbols(query)).resolves.toEqual([])
      expect(mockGet).not.toHaveBeenCalled()
    },
  )

  it('forwards the abort signal so a stale keystroke can be cancelled', async () => {
    const controller = new AbortController()

    await searchSymbols('aapl', { signal: controller.signal })

    expect(mockGet.mock.calls[0][1]).toMatchObject({ signal: controller.signal })
  })

  it('returns an empty list when the body is not an array', async () => {
    // Guards the caller's .map(): an unexpected body shouldn't crash the dropdown.
    mockGet.mockResolvedValue({ data: { detail: 'unexpected' } })

    await expect(searchSymbols('aapl')).resolves.toEqual([])
  })
})
