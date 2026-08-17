// Derived from spec.md AC7 (list + empty state), AC8 (add reflects), AC9 (remove reflects),
// AC10 (selecting reports the symbol) and the "API unreachable" edge case.
// The watchlist is handed in as a prop — the hook's own behaviour is covered in
// useWatchlist.test.tsx.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { WatchlistSidebar } from './WatchlistSidebar'
import type { Watchlist } from './useWatchlist'
import { ApiRequestError } from '@/lib/http'

const add = vi.fn()
const remove = vi.fn()

// The sidebar is presentational — the dashboard owns the hook, so tests hand it one
// directly rather than mocking the module.
let watchlist: Watchlist

function mockWatchlist(overrides: Partial<Watchlist> = {}) {
  watchlist = {
    symbols: [],
    loading: false,
    error: null,
    loaded: true,
    add,
    remove,
    ...overrides,
  }
}

function typeSymbol(value: string) {
  const input = screen.getByLabelText('Add a symbol')
  fireEvent.change(input, { target: { value } })
  return input
}

beforeEach(() => {
  vi.clearAllMocks()
  add.mockResolvedValue(undefined)
  remove.mockResolvedValue(undefined)
  mockWatchlist()
})

describe('WatchlistSidebar', () => {
  it('lists the tracked symbols (AC7)', () => {
    mockWatchlist({ symbols: ['MSFT', 'AAPL'] })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker="MSFT" onSelect={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'MSFT' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AAPL' })).toBeInTheDocument()
  })

  it('shows an empty-state message instead of an empty list (AC7)', () => {
    mockWatchlist({ symbols: [] })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker={null} onSelect={vi.fn()} />)

    expect(screen.getByText(/no symbols tracked yet/i)).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('adds the typed symbol and clears the input on success (AC8)', async () => {
    mockWatchlist({ symbols: [] })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker={null} onSelect={vi.fn()} />)
    const input = typeSymbol('aapl')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(add).toHaveBeenCalledWith('aapl')
    await waitFor(() => expect(input).toHaveValue(''))
  })

  it('shows the failure inline and keeps the typed symbol when an add is rejected', async () => {
    add.mockRejectedValue(new ApiRequestError('The watchlist is limited to 50 symbols'))
    mockWatchlist({ symbols: [] })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker={null} onSelect={vi.fn()} />)
    const input = typeSymbol('MSFT')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The watchlist is limited to 50 symbols',
    )
    expect(input).toHaveValue('MSFT')
  })

  it('does not call add for a blank submit', () => {
    mockWatchlist({ symbols: [] })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker={null} onSelect={vi.fn()} />)
    typeSymbol('   ')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(add).not.toHaveBeenCalled()
  })

  it('removes the symbol for the row whose remove control is clicked (AC9)', () => {
    mockWatchlist({ symbols: ['MSFT', 'AAPL'] })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker={null} onSelect={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove AAPL' }))

    expect(remove).toHaveBeenCalledWith('AAPL')
  })

  it('reports the clicked symbol to the dashboard (AC10)', () => {
    const onSelect = vi.fn()
    mockWatchlist({ symbols: ['MSFT', 'AAPL'] })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker="MSFT" onSelect={onSelect} />)
    fireEvent.click(screen.getByRole('button', { name: 'AAPL' }))

    expect(onSelect).toHaveBeenCalledWith('AAPL')
  })

  it('marks the active row and only that row', () => {
    mockWatchlist({ symbols: ['MSFT', 'AAPL'] })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker="AAPL" onSelect={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'AAPL' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: 'MSFT' })).not.toHaveAttribute('aria-current')
  })

  it('surfaces an error state when the watchlist cannot be loaded (edge case)', () => {
    mockWatchlist({ error: 'Could not connect to the backend.' })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker={null} onSelect={vi.fn()} />)

    expect(screen.getByText('Could not connect to the backend.')).toBeInTheDocument()
  })
})
