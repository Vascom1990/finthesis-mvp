import { afterEach, describe, it, expect, vi } from 'vitest'
import { ApiRequestError, NoDataError, deleteJson, postJson, toErrorMessage } from './http'

describe('toErrorMessage', () => {
  it('passes a NoDataError message through verbatim', () => {
    const message = 'The backend returned no historical data for this stock.'
    expect(toErrorMessage(new NoDataError(message))).toBe(message)
  })

  it("surfaces the backend's detail from an ApiRequestError", () => {
    const err = new ApiRequestError('SEC filings are available for US-listed symbols only.')
    expect(toErrorMessage(err)).toBe('SEC filings are available for US-listed symbols only.')
  })

  it('falls back to a connection message when there is no response body', () => {
    // What a network failure or CORS rejection looks like: an Error with no response.
    expect(toErrorMessage(new Error('Network Error'))).toBe('Could not connect to the backend.')
  })

  it.each([
    ['null', null],
    ['a string', 'boom'],
    ['a plain object', { response: {} }],
  ])('falls back for %s rather than rendering a non-message', (_label, err) => {
    // The message goes straight into the UI, so anything that isn't a recognized error
    // type must not reach it — an object would render as "[object Object]".
    expect(toErrorMessage(err)).toBe('Could not connect to the backend.')
  })
})

// Mutation helpers backing the watchlist's add/remove (spec.md AC2/AC6 client plumbing).
describe('postJson / deleteJson', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubFetch(response: Partial<Response> & { json: () => Promise<unknown> }) {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, statusText: 'OK', ...response })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('postJson sends a JSON body and returns the parsed response', async () => {
    const fetchMock = stubFetch({ json: async () => ({ symbols: ['AAPL'] }) })

    const result = await postJson<{ symbols: string[] }>('/api/watchlist', { symbol: 'AAPL' })

    expect(result).toEqual({ symbols: ['AAPL'] })
    expect(fetchMock).toHaveBeenCalledWith('/api/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'AAPL' }),
    })
  })

  it('deleteJson sends a DELETE and returns the parsed response', async () => {
    const fetchMock = stubFetch({ json: async () => ({ symbols: [] }) })

    const result = await deleteJson<{ symbols: string[] }>('/api/watchlist/AAPL')

    expect(result).toEqual({ symbols: [] })
    expect(fetchMock).toHaveBeenCalledWith('/api/watchlist/AAPL', { method: 'DELETE' })
  })

  it("postJson rejects with the backend's detail on a non-2xx response", async () => {
    stubFetch({
      ok: false,
      statusText: 'Unprocessable Entity',
      json: async () => ({ detail: 'Symbol must not be empty' }),
    })

    await expect(postJson('/api/watchlist', { symbol: '' })).rejects.toThrow(
      new ApiRequestError('Symbol must not be empty'),
    )
  })

  it("deleteJson rejects with the backend's detail on a non-2xx response", async () => {
    stubFetch({
      ok: false,
      statusText: 'Internal Server Error',
      json: async () => ({ detail: 'Internal server error' }),
    })

    await expect(deleteJson('/api/watchlist/AAPL')).rejects.toThrow(
      new ApiRequestError('Internal server error'),
    )
  })

  it('falls back to statusText when the error body is not JSON', async () => {
    stubFetch({
      ok: false,
      statusText: 'Bad Gateway',
      json: async () => {
        throw new Error('not json')
      },
    })

    await expect(postJson('/api/watchlist', { symbol: 'AAPL' })).rejects.toThrow(
      new ApiRequestError('Bad Gateway'),
    )
  })
})

describe('NoDataError', () => {
  it('is an Error with a recognisable name', () => {
    const err = new NoDataError('nothing here')
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('NoDataError')
    expect(err.message).toBe('nothing here')
  })
})
