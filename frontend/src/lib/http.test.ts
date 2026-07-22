import { describe, it, expect } from 'vitest'
import { NoDataError, toErrorMessage } from './http'

describe('toErrorMessage', () => {
  it('passes a NoDataError message through verbatim', () => {
    const message = 'The backend returned no historical data for this stock.'
    expect(toErrorMessage(new NoDataError(message))).toBe(message)
  })

  it("surfaces the backend's detail from a FastAPI error response", () => {
    const err = {
      response: { data: { detail: "SEC filings are available for US-listed symbols only." } },
    }
    expect(toErrorMessage(err)).toBe('SEC filings are available for US-listed symbols only.')
  })

  it('falls back to a connection message when there is no response body', () => {
    // What a network failure or CORS rejection looks like: an Error with no response.
    expect(toErrorMessage(new Error('Network Error'))).toBe('Could not connect to the backend.')
  })

  it.each([
    ['null', null],
    ['a string', 'boom'],
    ['a response without data', { response: {} }],
    ['a detail that is not a string', { response: { data: { detail: { msg: 'nope' } } } }],
    ['a validation-style detail array', { response: { data: { detail: [{ msg: 'nope' }] } } }],
  ])('falls back for %s rather than rendering a non-message', (_label, err) => {
    // The message goes straight into the UI, so anything that isn't a string must not
    // reach it — an object would render as "[object Object]".
    expect(toErrorMessage(err)).toBe('Could not connect to the backend.')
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
