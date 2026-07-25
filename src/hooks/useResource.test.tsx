import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useResource } from './useResource'
import { ApiRequestError } from '@/lib/http'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useResource', () => {
  it('derives loading from whether the result matches the requested key', async () => {
    const fetcher = vi.fn(async (key: string) => `data:${key}`)

    const { result } = renderHook(() => useResource(fetcher, 'AAPL'))

    expect(result.current.loading).toBe(true)
    expect(result.current.data).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.data).toBe('data:AAPL')
    expect(result.current.error).toBeNull()
  })

  it("hides the previous key's data immediately when the key changes", async () => {
    const fetcher = vi.fn(async (key: string) => `data:${key}`)

    const { result, rerender } = renderHook(({ key }) => useResource(fetcher, key), {
      initialProps: { key: 'AAPL' },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))

    rerender({ key: 'MSFT' })

    // Synchronously stale — the caller never sees AAPL's data under the MSFT key.
    expect(result.current.loading).toBe(true)
    expect(result.current.data).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.data).toBe('data:MSFT')
  })

  it('maps a rejection to a user-facing message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetcher = vi.fn(() => Promise.reject(new ApiRequestError(404, 'Unsupported symbol.')))

    const { result } = renderHook(() => useResource(fetcher, 'NESN.SW'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('Unsupported symbol.')
    expect(result.current.data).toBeNull()
  })

  it('falls back to a generic message when the rejection carries no detail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetcher = vi.fn(() => Promise.reject(new Error('socket hang up')))

    const { result } = renderHook(() => useResource(fetcher, 'AAPL'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('Could not connect to the backend.')
  })

  it('ignores a resolution that arrives after the key moved on', async () => {
    // First request resolves slowly, second quickly — the slow one must not win.
    const fetcher = vi.fn((key: string) =>
      key === 'SLOW'
        ? new Promise<string>((resolve) => setTimeout(() => resolve('data:SLOW'), 50))
        : Promise.resolve(`data:${key}`),
    )

    const { result, rerender } = renderHook(({ key }) => useResource(fetcher, key), {
      initialProps: { key: 'SLOW' },
    })

    rerender({ key: 'FAST' })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.data).toBe('data:FAST')

    // Give the superseded request time to land; it must be discarded.
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(result.current.data).toBe('data:FAST')
  })
})
