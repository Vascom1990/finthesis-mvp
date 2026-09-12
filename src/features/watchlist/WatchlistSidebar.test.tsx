// Derived from spec.md AC7 (list + empty state), AC8 (add reflects), AC9 (remove reflects),
// AC10 (selecting reports the symbol) and the "API unreachable" edge case.
// The watchlist is handed in as a prop — the hook's own behaviour is covered in
// useWatchlist.test.tsx.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { WatchlistSidebar } from './WatchlistSidebar'
import { useWatchlist, type Watchlist } from './useWatchlist'
import { addWatchlist, getWatchlist } from './api'
import { ApiRequestError } from '@/lib/http'

// Only the network layer is mocked here — the 88-1 regression test below drives the
// component through the real hook, since a hand-built `Watchlist` prop can't reproduce a
// bug in how the hook itself manages state (see docs/bug-patterns.md #2).
vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getWatchlist: vi.fn(),
  addWatchlist: vi.fn(),
  removeWatchlist: vi.fn(),
}))

const add = vi.fn()
const remove = vi.fn()

function RealHost({ onSelect }: { onSelect: (symbol: string) => void }) {
  const watchlist = useWatchlist()
  return <WatchlistSidebar watchlist={watchlist} activeTicker={null} onSelect={onSelect} />
}

// The sidebar is presentational — the dashboard owns the hook, so tests hand it one
// directly rather than mocking the module.
let watchlist: Watchlist

function mockWatchlist(overrides: Partial<Watchlist> = {}) {
  watchlist = {
    symbols: [],
    loading: false,
    loadError: null,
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
  vi.mocked(getWatchlist).mockResolvedValue({ symbols: [] })
})

describe('WatchlistSidebar', () => {
  // 88-1: a rejected mutation must not unmount the list/add-form — only the initial load
  // failure may take over the whole panel. Driven through the real hook (see docs/bug-
  // patterns.md #2) because a hand-built `Watchlist` prop can't reproduce the hook's own
  // (buggy) error handling.
  it('keeps the list and add form mounted when a real add is rejected (88-1)', async () => {
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['AAPL'] })
    vi.mocked(addWatchlist).mockRejectedValue(
      new ApiRequestError('The watchlist is limited to 50 symbols'),
    )

    render(<RealHost onSelect={vi.fn()} />)
    await screen.findByRole('button', { name: 'AAPL' })

    fireEvent.change(screen.getByLabelText('Add a symbol'), { target: { value: 'MSFT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The watchlist is limited to 50 symbols',
    )
    // The list and the add form must still be usable — this is the part 88-1's shared
    // `error` state used to wipe out.
    expect(screen.getByRole('button', { name: 'AAPL' })).toBeInTheDocument()
    expect(screen.getByLabelText('Add a symbol')).toBeInTheDocument()
  })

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
    mockWatchlist({ loadError: 'Could not connect to the backend.' })

    render(<WatchlistSidebar watchlist={watchlist} activeTicker={null} onSelect={vi.fn()} />)

    expect(screen.getByText('Could not connect to the backend.')).toBeInTheDocument()
  })
})
