import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useFilingSentiments, isNarrative } from './useFilingSentiments'
import { getFilingSentiment } from './api'
import type { FilingSentiment, FilingsResponse } from './api'

vi.mock('./api', async (importActual) => ({
  ...(await importActual<typeof import('./api')>()),
  getFilingSentiment: vi.fn(),
}))

const mockGetFilingSentiment = vi.mocked(getFilingSentiment)

beforeEach(() => {
  vi.clearAllMocks()
  mockGetFilingSentiment.mockImplementation((symbol, accession) =>
    Promise.resolve({
      symbol,
      accession,
      form: '10-Q',
      score: 0.1,
      positive: 5,
      negative: 3,
      uncertainty: 1,
      total_words: 50,
    }),
  )
})

function makeFilings(n: number, form = '10-Q'): FilingsResponse {
  return {
    symbol: 'AAPL',
    cik: '0',
    filings: Array.from({ length: n }, (_, i) => ({
      form,
      filed_date: '2024-01-01',
      url: `https://sec.gov/${i}.htm`,
      accession: `acc-${i}`,
    })),
  }
}

describe('isNarrative', () => {
  it('accepts prose forms and rejects ownership/other forms', () => {
    expect(isNarrative('10-K')).toBe(true)
    expect(isNarrative('10-Q')).toBe(true)
    expect(isNarrative('8-K')).toBe(true)
    expect(isNarrative('4')).toBe(false)
    expect(isNarrative('SC 13G')).toBe(false)
    expect(isNarrative(undefined)).toBe(false)
  })
})

describe('useFilingSentiments', () => {
  it('auto-scores the most recent five narrative filings', async () => {
    const filings = makeFilings(7)
    const { result } = renderHook(() => useFilingSentiments('AAPL', filings))

    await waitFor(() => {
      expect(Object.keys(result.current.sentiments)).toHaveLength(5)
    })
    // Five scored, two still to go.
    expect(result.current.remaining).toBe(2)
    expect(getFilingSentiment).toHaveBeenCalledTimes(5)
  })

  it('scoreAll fills in the remaining filings', async () => {
    const filings = makeFilings(7)
    const { result } = renderHook(() => useFilingSentiments('AAPL', filings))
    await waitFor(() => expect(result.current.remaining).toBe(2))

    act(() => result.current.scoreAll())

    await waitFor(() => expect(result.current.remaining).toBe(0))
    expect(Object.keys(result.current.sentiments)).toHaveLength(7)
    expect(getFilingSentiment).toHaveBeenCalledTimes(7) // no filing scored twice
  })

  it('ignores non-narrative filings entirely', async () => {
    const filings = makeFilings(3, '4') // ownership forms
    const { result } = renderHook(() => useFilingSentiments('AAPL', filings))

    // Give any (unwanted) async work a chance to run.
    await waitFor(() => expect(result.current.remaining).toBe(0))
    expect(getFilingSentiment).not.toHaveBeenCalled()
    expect(Object.keys(result.current.sentiments)).toHaveLength(0)
  })

  it('ignores an in-flight result from a previous symbol after a switch', async () => {
    // Hand back promises we resolve manually, so we can leave symbol A's request pending
    // across the switch to B and then resolve it late.
    const resolvers: Record<string, (value: FilingSentiment) => void> = {}
    mockGetFilingSentiment.mockImplementation(
      (sym, accession) =>
        new Promise((resolve) => {
          resolvers[`${sym}:${accession}`] = resolve
        }),
    )

    const aFilings: FilingsResponse = {
      symbol: 'AAA',
      cik: '1',
      filings: [{ form: '10-K', filed_date: '2024-01-01', url: 'ua', accession: 'acc-A' }],
    }
    const bFilings: FilingsResponse = {
      symbol: 'BBB',
      cik: '2',
      filings: [{ form: '10-K', filed_date: '2024-01-01', url: 'ub', accession: 'acc-B' }],
    }

    const { result, rerender } = renderHook(({ s, f }) => useFilingSentiments(s, f), {
      initialProps: { s: 'AAA', f: aFilings },
    })
    await waitFor(() => expect(result.current.sentiments['acc-A']?.status).toBe('loading'))

    rerender({ s: 'BBB', f: bFilings })
    await waitFor(() => expect(result.current.sentiments['acc-B']?.status).toBe('loading'))

    // Resolve symbol A's now-stale request; the run-id guard must drop it.
    await act(async () => {
      resolvers['AAA:acc-A']({
        symbol: 'AAA',
        accession: 'acc-A',
        form: '10-K',
        score: 0.9,
        positive: 1,
        negative: 0,
        uncertainty: 0,
        total_words: 1,
      })
    })

    expect(result.current.sentiments['acc-A']).toBeUndefined() // reset + stale result ignored
    expect(result.current.sentiments['acc-B']?.status).toBe('loading')
  })

  it('marks a filing as error when scoring fails, keeping it retryable', async () => {
    mockGetFilingSentiment.mockRejectedValueOnce(new Error('boom'))
    const filings = makeFilings(1)
    const { result } = renderHook(() => useFilingSentiments('AAPL', filings))

    await waitFor(() => expect(result.current.sentiments['acc-0']?.status).toBe('error'))
    // A failed filing still counts as remaining so "Score all" can retry it.
    expect(result.current.remaining).toBe(1)
  })
})
