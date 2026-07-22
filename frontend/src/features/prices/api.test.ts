import { describe, it, expect, vi, beforeEach } from 'vitest'
import axios from 'axios'
import { getHistory, PERIODS } from './api'
import { NoDataError } from '@/lib/http'

vi.mock('axios')

const mockGet = vi.mocked(axios.get)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getHistory', () => {
  it('requests the period as a query parameter and returns the points', async () => {
    const history = [
      { time: '2024-01-01', value: 180 },
      { time: '2024-01-02', value: 183.5 },
    ]
    mockGet.mockResolvedValue({ data: { history } })

    await expect(getHistory('AAPL', '6M')).resolves.toEqual(history)

    const [url, config] = mockGet.mock.calls[0]
    expect(url).toMatch(/\/api\/history\/AAPL$/)
    expect(config).toMatchObject({ params: { period: '6M' } })
  })

  it.each([
    ['an empty series', { history: [] }],
    ['a missing history key', {}],
    ['a non-array history', { history: 'nope' }],
    ['a null body', null],
  ])('rejects with NoDataError for %s', async (_label, data) => {
    // A 200 with nothing usable is the shape the UI has to explain, so it must not
    // reach the chart as an empty array.
    mockGet.mockResolvedValue({ data })

    await expect(getHistory('AAPL', '1M')).rejects.toBeInstanceOf(NoDataError)
  })

  it('lets a transport failure propagate untouched', async () => {
    // The 404 detail is mapped for display by toErrorMessage, not here.
    const err = { response: { data: { detail: "No data found for 'ZZZZ'." } } }
    mockGet.mockRejectedValue(err)

    await expect(getHistory('ZZZZ', '1M')).rejects.toBe(err)
  })
})

describe('PERIODS', () => {
  it('lists the ranges the backend accepts, shortest first', () => {
    expect([...PERIODS]).toEqual(['1D', '1W', '1M', '6M', '1Y', 'YTD', 'MAX'])
  })
})
