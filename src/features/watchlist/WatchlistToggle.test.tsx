// Derived from spec.md AC12 (star shortcut beside the search adds/removes the symbol on
// screen without retyping it) and its normalization clause.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { WatchlistToggle } from './WatchlistToggle'
import type { Watchlist } from './useWatchlist'

const add = vi.fn()
const remove = vi.fn()

function watchlistWith(symbols: string[]): Watchlist {
  return { symbols, loading: false, loadError: null, loaded: true, add, remove }
}

beforeEach(() => {
  vi.clearAllMocks()
  add.mockResolvedValue(undefined)
  remove.mockResolvedValue(undefined)
})

describe('WatchlistToggle', () => {
  it('adds the symbol on screen without it being retyped (AC12)', () => {
    render(<WatchlistToggle watchlist={watchlistWith([])} symbol="MSFT" />)

    fireEvent.click(screen.getByRole('button', { name: 'Add MSFT to the watchlist' }))

    expect(add).toHaveBeenCalledWith('MSFT')
    expect(remove).not.toHaveBeenCalled()
  })

  it('removes the symbol when it is already tracked (AC12)', () => {
    render(<WatchlistToggle watchlist={watchlistWith(['AAPL', 'MSFT'])} symbol="MSFT" />)

    fireEvent.click(screen.getByRole('button', { name: 'Remove MSFT from the watchlist' }))

    expect(remove).toHaveBeenCalledWith('MSFT')
    expect(add).not.toHaveBeenCalled()
  })

  it('reports the untracked state as an unpressed toggle', () => {
    render(<WatchlistToggle watchlist={watchlistWith(['AAPL'])} symbol="MSFT" />)

    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'false')
  })

  it('reports the tracked state as a pressed toggle', () => {
    render(<WatchlistToggle watchlist={watchlistWith(['MSFT'])} symbol="MSFT" />)

    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  })

  it('recognises an already-tracked symbol typed in mixed case or padded (AC12)', () => {
    // The search takes free text; the watchlist stores it normalized. Without normalizing
    // the comparison, a tracked symbol would offer to add itself again.
    render(<WatchlistToggle watchlist={watchlistWith(['AAPL'])} symbol=" aapl " />)

    const button = screen.getByRole('button')
    expect(button).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(button)
    expect(remove).toHaveBeenCalledWith('AAPL')
  })

  it('adds the normalized symbol rather than the raw input (AC12)', () => {
    render(<WatchlistToggle watchlist={watchlistWith([])} symbol=" msft " />)

    fireEvent.click(screen.getByRole('button'))

    expect(add).toHaveBeenCalledWith('MSFT')
  })
})
