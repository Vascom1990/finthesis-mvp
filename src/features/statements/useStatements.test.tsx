import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useStatements } from './useStatements'
import { getStatements } from './api'
import type { StatementsResponse } from './api'
import { ApiRequestError } from '@/lib/http'

// Mock only the network call; keep the real toErrorMessage/NoDataError.
vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getStatements: vi.fn(),
}))

// The tests below build minimal payloads on purpose, so each is cast to StatementsResponse
// rather than spelled out in full — the hook only passes the value through.
const mockGetStatements = vi.mocked(getStatements)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useStatements', () => {
  it('starts in loading, then resolves with the statements', async () => {
    mockGetStatements.mockResolvedValue({ symbol: 'AAPL', cik: '0000320193' } as StatementsResponse)

    const { result } = renderHook(() => useStatements('AAPL'))

    expect(result.current.loading).toBe(true)
    expect(result.current.statements).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.statements).toEqual({ symbol: 'AAPL', cik: '0000320193' })
    expect(result.current.error).toBeNull()
  })

  it('re-enters loading and hides stale data when the symbol changes', async () => {
    mockGetStatements.mockImplementation((symbol: string) =>
      Promise.resolve({ symbol } as StatementsResponse),
    )

    const { result, rerender } = renderHook(({ symbol }) => useStatements(symbol), {
      initialProps: { symbol: 'AAPL' },
    })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.statements).toEqual({ symbol: 'AAPL' })

    rerender({ symbol: 'MSFT' })

    expect(result.current.loading).toBe(true)
    expect(result.current.statements).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.statements).toEqual({ symbol: 'MSFT' })
  })

  it('reports the backend message when the symbol is unsupported', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetStatements.mockRejectedValue(
      new ApiRequestError(
        404,
        "Financial statements are available for US-listed symbols only; 'NESN.SW' was not found in SEC EDGAR.",
      ),
    )

    const { result } = renderHook(() => useStatements('NESN.SW'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toMatch(/US-listed symbols only/)
    expect(result.current.statements).toBeNull()
  })
})
