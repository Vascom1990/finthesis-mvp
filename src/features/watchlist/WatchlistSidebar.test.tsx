// Derived from spec.md AC7 (list + empty state), AC8 (add reflects), AC9 (remove reflects),
// AC10 (selecting reports the symbol) and the "API unreachable" edge case.
//
// 88-2: driven through the REAL useWatchlist hook with only the network layer (`./api`)
// mocked, rather than a hand-built `Watchlist`-shaped prop. A static prop whose `error`
// field never changes can assert on branches the real hook can never produce — that's
// exactly what hid finding 88-1 (see docs/bug-patterns.md #2).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { WatchlistSidebar } from './WatchlistSidebar'
import { useWatchlist } from './useWatchlist'
import { addWatchlist, getWatchlist, removeWatchlist } from './api'
import { ApiRequestError } from '@/lib/http'

vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getWatchlist: vi.fn(),
  addWatchlist: vi.fn(),
  removeWatchlist: vi.fn(),
}))

interface HostProps {
  onSelect?: (symbol: string) => void
  activeTicker?: string | null
}

function Host({ onSelect = vi.fn(), activeTicker = null }: HostProps) {
  const watchlist = useWatchlist()
  return <WatchlistSidebar watchlist={watchlist} activeTicker={activeTicker} onSelect={onSelect} />
}

function typeSymbol(value: string) {
  const input = screen.getByLabelText('Add a symbol')
  fireEvent.change(input, { target: { value } })
  return input
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getWatchlist).mockResolvedValue({ symbols: [] })
  vi.mocked(addWatchlist).mockResolvedValue({ symbols: [] })
  vi.mocked(removeWatchlist).mockResolvedValue({ symbols: [] })
})

describe('WatchlistSidebar', () => {
  it('lists the tracked symbols (AC7)', async () => {
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['MSFT', 'AAPL'] })

    render(<Host activeTicker="MSFT" />)

    expect(await screen.findByRole('button', { name: 'MSFT' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AAPL' })).toBeInTheDocument()
  })

  it('shows an empty-state message instead of an empty list (AC7)', async () => {
    render(<Host />)

    expect(await screen.findByText(/no symbols tracked yet/i)).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('adds the typed symbol and clears the input on success (AC8)', async () => {
    render(<Host />)
    await screen.findByText(/no symbols tracked yet/i)

    vi.mocked(addWatchlist).mockResolvedValue({ symbols: ['AAPL'] })
    const input = typeSymbol('aapl')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(addWatchlist).toHaveBeenCalledWith('aapl')
    await waitFor(() => expect(input).toHaveValue(''))
    expect(await screen.findByRole('button', { name: 'AAPL' })).toBeInTheDocument()
  })

  it('keeps the list and add form mounted, and shows the failure inline, when an add is rejected (88-1)', async () => {
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['AAPL'] })
    vi.mocked(addWatchlist).mockRejectedValue(
      new ApiRequestError('The watchlist is limited to 50 symbols'),
    )

    render(<Host />)
    await screen.findByRole('button', { name: 'AAPL' })

    const input = typeSymbol('MSFT')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The watchlist is limited to 50 symbols',
    )
    // Cleared only on success, so the rejected symbol stays available to correct.
    expect(input).toHaveValue('MSFT')
    // The list and the add form must still be usable — this is the part 88-1's shared
    // `error` state used to wipe out.
    expect(screen.getByRole('button', { name: 'AAPL' })).toBeInTheDocument()
    expect(screen.getByLabelText('Add a symbol')).toBeInTheDocument()
  })

  it('does not call add for a blank submit', async () => {
    render(<Host />)
    await screen.findByText(/no symbols tracked yet/i)

    typeSymbol('   ')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(addWatchlist).not.toHaveBeenCalled()
  })

  it('removes the symbol for the row whose remove control is clicked (AC9)', async () => {
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['MSFT', 'AAPL'] })
    vi.mocked(removeWatchlist).mockResolvedValue({ symbols: ['MSFT'] })

    render(<Host />)
    await screen.findByRole('button', { name: 'AAPL' })
    fireEvent.click(screen.getByRole('button', { name: 'Remove AAPL' }))

    expect(removeWatchlist).toHaveBeenCalledWith('AAPL')
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'AAPL' })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'MSFT' })).toBeInTheDocument()
  })

  it('reports the clicked symbol to the dashboard (AC10)', async () => {
    const onSelect = vi.fn()
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['MSFT', 'AAPL'] })

    render(<Host activeTicker="MSFT" onSelect={onSelect} />)
    fireEvent.click(await screen.findByRole('button', { name: 'AAPL' }))

    expect(onSelect).toHaveBeenCalledWith('AAPL')
  })

  it('marks the active row and only that row', async () => {
    vi.mocked(getWatchlist).mockResolvedValue({ symbols: ['MSFT', 'AAPL'] })

    render(<Host activeTicker="AAPL" />)

    expect(await screen.findByRole('button', { name: 'AAPL' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(screen.getByRole('button', { name: 'MSFT' })).not.toHaveAttribute('aria-current')
  })

  it('surfaces an error state when the watchlist cannot be loaded (edge case)', async () => {
    vi.mocked(getWatchlist).mockRejectedValue(
      new ApiRequestError('Could not connect to the backend.'),
    )

    render(<Host />)

    expect(await screen.findByText('Could not connect to the backend.')).toBeInTheDocument()
  })
})
