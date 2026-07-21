import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useStatements } from './useStatements'
import { getStatements } from './api'

// Mock only the network call; keep the real toErrorMessage/NoDataError.
vi.mock('./api', async importActual => ({
  ...(await importActual()),
  getStatements: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useStatements', () => {
  it('starts in loading, then resolves with the statements', async () => {
    getStatements.mockResolvedValue({ symbol: 'AAPL', cik: '0000320193' })

    const { result } = renderHook(() => useStatements('AAPL'))

    expect(result.current.loading).toBe(true)
    expect(result.current.statements).toBeNull()

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.statements).toEqual({ symbol: 'AAPL', cik: '0000320193' })
    expect(result.current.error).toBeNull()
  })

  it('re-enters loading and hides stale data when the symbol changes', async () => {
    getStatements.mockImplementation(symbol => Promise.resolve({ symbol }))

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
    getStatements.mockRejectedValue({
      response: { data: { detail: "Financial statements are available for US-listed symbols only; 'NESN.SW' was not found in SEC EDGAR." } },
    })

    const { result } = renderHook(() => useStatements('NESN.SW'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toMatch(/US-listed symbols only/)
    expect(result.current.statements).toBeNull()
  })
})
