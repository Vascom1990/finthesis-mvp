import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getHistory, PERIODS } from './api'
import { NoDataError } from '@/lib/http'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function jsonResponse(data: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    statusText: 'Error',
    json: async () => data,
  }
}

beforeEach(() => {
  mockFetch.mockReset()
})

describe('getHistory', () => {
  it('requests the period as a query parameter and returns the points', async () => {
    const history = [
      { time: '2024-01-01', value: 180 },
      { time: '2024-01-02', value: 183.5 },
    ]
    mockFetch.mockResolvedValue(jsonResponse({ history }))

    await expect(getHistory('AAPL', '6M')).resolves.toEqual(history)

    const [url] = mockFetch.mock.calls[0]
    expect(url).toMatch(/\/api\/history\/AAPL\?period=6M$/)
  })

  it.each([
    ['an empty series', { history: [] }],
    ['a missing history key', {}],
    ['a non-array history', { history: 'nope' }],
    ['a null body', null],
  ])('rejects with NoDataError for %s', async (_label, data) => {
    // A 200 with nothing usable is the shape the UI has to explain, so it must not
    // reach the chart as an empty array.
    mockFetch.mockResolvedValue(jsonResponse(data))

    await expect(getHistory('AAPL', '1M')).rejects.toBeInstanceOf(NoDataError)
  })

  it('surfaces a non-2xx response as an ApiRequestError with the backend detail', async () => {
    mockFetch.mockResolvedValue(
      jsonResponse({ detail: "No data found for 'ZZZZ'." }, { ok: false, status: 404 }),
    )

    await expect(getHistory('ZZZZ', '1M')).rejects.toMatchObject({
      status: 404,
      detail: "No data found for 'ZZZZ'.",
    })
  })
})

describe('PERIODS', () => {
  it('lists the ranges the backend accepts, shortest first', () => {
    expect([...PERIODS]).toEqual(['1D', '1W', '1M', '6M', '1Y', 'YTD', 'MAX'])
  })
})
