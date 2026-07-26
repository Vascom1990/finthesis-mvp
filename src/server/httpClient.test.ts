import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchJson, fetchWithTimeout } from './httpClient'

describe('fetchWithTimeout', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the response on a 2xx', async () => {
    const response = new Response('ok', { status: 200 })
    mockFetch.mockResolvedValue(response)

    await expect(fetchWithTimeout('https://example.test')).resolves.toBe(response)
  })

  it('returns null on a non-2xx response', async () => {
    mockFetch.mockResolvedValue(new Response('nope', { status: 500 }))

    await expect(fetchWithTimeout('https://example.test')).resolves.toBeNull()
  })

  it('returns null when fetch throws (network failure)', async () => {
    mockFetch.mockRejectedValue(new Error('ECONNRESET'))

    await expect(fetchWithTimeout('https://example.test')).resolves.toBeNull()
  })

  it('aborts and returns null once the timeout elapses', async () => {
    mockFetch.mockImplementation((_url: string, init: { signal: AbortSignal }) => {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    })

    await expect(fetchWithTimeout('https://example.test', {}, 5)).resolves.toBeNull()
  })

  it('passes through the given headers', async () => {
    mockFetch.mockResolvedValue(new Response('ok', { status: 200 }))

    await fetchWithTimeout('https://example.test', { headers: { Accept: 'text/html' } })

    expect(mockFetch).toHaveBeenCalledWith(
      'https://example.test',
      expect.objectContaining({ headers: { Accept: 'text/html' } }),
    )
  })
})

describe('fetchJson', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the parsed JSON body on a 2xx', async () => {
    mockFetch.mockResolvedValue(Response.json({ hello: 'world' }))

    await expect(fetchJson('https://example.test')).resolves.toEqual({ hello: 'world' })
  })

  it('returns null on a non-2xx response', async () => {
    mockFetch.mockResolvedValue(new Response('nope', { status: 404 }))

    await expect(fetchJson('https://example.test')).resolves.toBeNull()
  })

  it('returns null when the body is not valid JSON', async () => {
    mockFetch.mockResolvedValue(new Response('not json', { status: 200 }))

    await expect(fetchJson('https://example.test')).resolves.toBeNull()
  })

  it('returns null when fetch throws (network failure)', async () => {
    mockFetch.mockRejectedValue(new Error('ECONNRESET'))

    await expect(fetchJson('https://example.test')).resolves.toBeNull()
  })
})
