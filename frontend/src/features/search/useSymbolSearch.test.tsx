import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSymbolSearch } from './useSymbolSearch'
import { searchSymbols } from './api'

vi.mock('./api', async importActual => ({
  ...(await importActual<typeof import('./api')>()),
  searchSymbols: vi.fn(),
}))

const mockSearchSymbols = vi.mocked(searchSymbols)

const apple = { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NMS', type: 'EQUITY' }

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mockSearchSymbols.mockResolvedValue([apple])
})

afterEach(() => {
  vi.useRealTimers()
})

// Advances past the debounce window and lets the resolved promise settle.
async function flushDebounce() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300)
  })
}

describe('useSymbolSearch', () => {
  it('waits for the debounce before searching', async () => {
    const { result } = renderHook(() => useSymbolSearch('aapl'))

    // Before the timer fires: no request, nothing to show.
    expect(searchSymbols).not.toHaveBeenCalled()
    expect(result.current.suggestions).toEqual([])

    await flushDebounce()

    expect(searchSymbols).toHaveBeenCalledTimes(1)
    expect(result.current.suggestions).toEqual([apple])
    expect(result.current.loading).toBe(false)
  })

  it('issues one request for a burst of keystrokes', async () => {
    const { rerender } = renderHook(({ q }) => useSymbolSearch(q), {
      initialProps: { q: 'a' },
    })

    // Each keystroke lands inside the debounce window, cancelling the pending timer.
    for (const q of ['aa', 'aap', 'aapl']) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50)
      })
      rerender({ q })
    }
    await flushDebounce()

    expect(searchSymbols).toHaveBeenCalledTimes(1)
    expect(mockSearchSymbols.mock.calls[0][0]).toBe('aapl')
  })

  it.each([['an empty query', ''], ['a whitespace-only query', '  ']])(
    'clears the suggestions without searching for %s',
    async (_label, query) => {
      const { result, rerender } = renderHook(({ q }) => useSymbolSearch(q), {
        initialProps: { q: 'aapl' },
      })
      await flushDebounce()
      expect(result.current.suggestions).toEqual([apple])

      rerender({ q: query })
      await flushDebounce()

      expect(searchSymbols).toHaveBeenCalledTimes(1) // still just the first query
      expect(result.current.suggestions).toEqual([])
      expect(result.current.loading).toBe(false)
    },
  )

  it('aborts the in-flight request when the query changes', async () => {
    const { rerender } = renderHook(({ q }) => useSymbolSearch(q), {
      initialProps: { q: 'aapl' },
    })
    await flushDebounce()

    const signal = mockSearchSymbols.mock.calls[0][1]?.signal
    expect(signal?.aborted).toBe(false)

    rerender({ q: 'msft' })

    // The cleanup aborts the previous request rather than letting a stale response land.
    expect(signal?.aborted).toBe(true)
  })

  it('drops the suggestions when the search fails', async () => {
    const { result, rerender } = renderHook(({ q }) => useSymbolSearch(q), {
      initialProps: { q: 'aapl' },
    })
    await flushDebounce()
    expect(result.current.suggestions).toEqual([apple])

    mockSearchSymbols.mockRejectedValueOnce(new Error('Network Error'))
    rerender({ q: 'msft' })
    await flushDebounce()

    expect(result.current.suggestions).toEqual([])
    expect(result.current.loading).toBe(false)
  })

  it('keeps the current suggestions when a request is merely cancelled', async () => {
    const { result, rerender } = renderHook(({ q }) => useSymbolSearch(q), {
      initialProps: { q: 'aapl' },
    })
    await flushDebounce()

    // A superseded keystroke rejects with CanceledError; clearing the list on that would
    // make the dropdown flicker empty between keystrokes.
    const canceled = Object.assign(new Error('canceled'), { name: 'CanceledError' })
    mockSearchSymbols.mockRejectedValueOnce(canceled)
    rerender({ q: 'msft' })
    await flushDebounce()

    expect(result.current.suggestions).toEqual([apple])
  })

  it('reports loading while the request is in flight', async () => {
    let resolve: (value: typeof apple[]) => void = () => {}
    mockSearchSymbols.mockReturnValueOnce(
      new Promise(r => {
        resolve = r
      }),
    )

    const { result } = renderHook(() => useSymbolSearch('aapl'))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(result.current.loading).toBe(true)

    await act(async () => {
      resolve([apple])
    })
    expect(result.current.loading).toBe(false)
    expect(result.current.suggestions).toEqual([apple])
  })
})
