import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchJson, fetchJsonWithStatus, fetchWithStatus, fetchWithTimeout } from './httpClient'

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

describe('fetchWithStatus', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the response and its status on a 2xx', async () => {
    const response = new Response('ok', { status: 200 })
    mockFetch.mockResolvedValue(response)

    await expect(fetchWithStatus('https://example.test')).resolves.toEqual({
      status: 200,
      response,
    })
  })

  it('surfaces a 429 status distinctly from other non-2xx failures', async () => {
    const response = new Response('too many requests', { status: 429 })
    mockFetch.mockResolvedValue(response)

    await expect(fetchWithStatus('https://example.test')).resolves.toEqual({
      status: 429,
      response,
    })
  })

  it('surfaces a 500 status, distinguishable from a 429', async () => {
    const response = new Response('server error', { status: 500 })
    mockFetch.mockResolvedValue(response)

    await expect(fetchWithStatus('https://example.test')).resolves.toEqual({
      status: 500,
      response,
    })
  })

  it('returns status: null on a transport failure (no HTTP response exists)', async () => {
    mockFetch.mockRejectedValue(new Error('ECONNRESET'))

    await expect(fetchWithStatus('https://example.test')).resolves.toEqual({
      status: null,
      response: null,
    })
  })

  it('returns status: null once the timeout elapses', async () => {
    mockFetch.mockImplementation((_url: string, init: { signal: AbortSignal }) => {
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    })

    await expect(fetchWithStatus('https://example.test', {}, 5)).resolves.toEqual({
      status: null,
      response: null,
    })
  })
})

describe('fetchJsonWithStatus', () => {
  const mockFetch = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch)
    mockFetch.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the parsed JSON body and status on a 2xx', async () => {
    mockFetch.mockResolvedValue(Response.json({ hello: 'world' }))

    await expect(fetchJsonWithStatus('https://example.test')).resolves.toEqual({
      status: 200,
      data: { hello: 'world' },
    })
  })

  it('surfaces a 429 status with data: null', async () => {
    mockFetch.mockResolvedValue(new Response('too many requests', { status: 429 }))

    await expect(fetchJsonWithStatus('https://example.test')).resolves.toEqual({
      status: 429,
      data: null,
    })
  })

  it('returns status: null and data: null on a transport failure', async () => {
    mockFetch.mockRejectedValue(new Error('ECONNRESET'))

    await expect(fetchJsonWithStatus('https://example.test')).resolves.toEqual({
      status: null,
      data: null,
    })
  })
})
