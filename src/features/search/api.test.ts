import { describe, it, expect, vi, beforeEach } from 'vitest'
import { searchSymbols } from './api'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function jsonResponse(data: unknown) {
  return { ok: true, status: 200, statusText: 'OK', json: async () => data }
}

const suggestion = { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NMS', type: 'EQUITY' }

beforeEach(() => {
  mockFetch.mockReset()
  mockFetch.mockResolvedValue(jsonResponse([suggestion]))
})

describe('searchSymbols', () => {
  it('sends the query and returns the suggestions', async () => {
    await expect(searchSymbols('appl')).resolves.toEqual([suggestion])

    const [url] = mockFetch.mock.calls[0]
    expect(url).toMatch(/\/api\/search\?q=appl$/)
  })

  it('trims the query before sending it', async () => {
    await searchSymbols('  aapl  ')

    expect(mockFetch.mock.calls[0][0]).toMatch(/\?q=aapl$/)
  })

  it.each([
    ['an empty query', ''],
    ['a whitespace-only query', '   '],
  ])('resolves to an empty list without a request for %s', async (_label, query) => {
    await expect(searchSymbols(query)).resolves.toEqual([])
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('forwards the abort signal so a stale keystroke can be cancelled', async () => {
    const controller = new AbortController()

    await searchSymbols('aapl', { signal: controller.signal })

    expect(mockFetch.mock.calls[0][1]).toMatchObject({ signal: controller.signal })
  })

  it('returns an empty list when the body is not an array', async () => {
    // Guards the caller's .map(): an unexpected body shouldn't crash the dropdown.
    mockFetch.mockResolvedValue(jsonResponse({ detail: 'unexpected' }))

    await expect(searchSymbols('aapl')).resolves.toEqual([])
  })
})
