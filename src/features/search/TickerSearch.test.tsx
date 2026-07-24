import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { zocker } from 'zocker'
import { SymbolSuggestionSchema } from '@/server/schemas'
import TickerSearch from './TickerSearch'
import { searchSymbols } from './api'
import type { SymbolSuggestion } from './api'

vi.mock('./api', async importActual => ({
  ...(await importActual()),
  searchSymbols: vi.fn(),
}))

const mockSearchSymbols = vi.mocked(searchSymbols)

const matches: SymbolSuggestion[] = [
  { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NasdaqGS', type: 'EQUITY' },
  { symbol: 'AAPU', name: 'Direxion Daily AAPL Bull', exchange: 'NGM', type: 'ETF' },
]

// The suggestion request is debounced, so every test drives time forward explicitly
// rather than waiting on wall-clock delays.
beforeEach(() => {
  vi.useFakeTimers()
  mockSearchSymbols.mockResolvedValue(matches)
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

// Types into the input and lets the debounce fire, so suggestions are on screen.
async function openSuggestions(value = 'AAP') {
  const input = screen.getByRole('combobox')
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300)
  })
  return input
}

function renderSearch(onSubmit = vi.fn()) {
  render(<TickerSearch defaultTicker="AAPL" loading={false} onSubmit={onSubmit} />)
  return onSubmit
}

describe('TickerSearch', () => {
  it('submits the typed ticker upper-cased and trimmed', () => {
    const onSubmit = renderSearch()

    fireEvent.change(screen.getByRole('combobox'), { target: { value: '  msft  ' } })
    fireEvent.click(screen.getByRole('button', { name: /load/i }))

    expect(onSubmit).toHaveBeenCalledWith('MSFT')
  })

  it('rejects an empty ticker with a validation message and never submits', () => {
    const onSubmit = renderSearch()

    fireEvent.change(screen.getByRole('combobox'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: /load/i }))

    expect(screen.getByText(/please enter a ticker symbol/i)).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('shows debounced suggestions and selects one on click', async () => {
    const onSubmit = renderSearch()
    await openSuggestions()

    expect(screen.getByRole('listbox')).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(2)

    fireEvent.click(screen.getByText('Direxion Daily AAPL Bull'))

    expect(onSubmit).toHaveBeenCalledWith('AAPU')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('wraps around the list with ArrowDown/ArrowUp and tracks aria-activedescendant', async () => {
    renderSearch()
    const input = await openSuggestions()

    // Nothing is highlighted until the user starts navigating.
    expect(input).not.toHaveAttribute('aria-activedescendant')

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input).toHaveAttribute('aria-activedescendant', 'ticker-option-0')
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input).toHaveAttribute('aria-activedescendant', 'ticker-option-1')

    // Past the end, back to the top.
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input).toHaveAttribute('aria-activedescendant', 'ticker-option-0')

    // And backwards off the top wraps to the bottom.
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input).toHaveAttribute('aria-activedescendant', 'ticker-option-1')
  })

  it('submits the highlighted suggestion on Enter rather than the raw text', async () => {
    const onSubmit = renderSearch()
    const input = await openSuggestions()

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onSubmit).toHaveBeenCalledWith('AAPU')
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('closes the listbox on Escape without submitting', async () => {
    const onSubmit = renderSearch()
    const input = await openSuggestions()

    fireEvent.keyDown(input, { key: 'Escape' })

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('disables the input and button while a load is in flight', () => {
    render(<TickerSearch defaultTicker="AAPL" loading onSubmit={vi.fn()} />)

    expect(screen.getByRole('combobox')).toBeDisabled()
    expect(screen.getByRole('button', { name: /loading/i })).toBeDisabled()
  })
})

describe('TickerSearch data formatting (schema-derived)', () => {
  it('renders a suggestion from a schema-valid symbol-suggestion payload', async () => {
    const suggestion = zocker(SymbolSuggestionSchema)
      .supply(SymbolSuggestionSchema.shape.symbol, 'MSFT')
      .supply(SymbolSuggestionSchema.shape.name, 'Microsoft Corporation')
      .generate()
    mockSearchSymbols.mockResolvedValue([suggestion])

    renderSearch()
    await openSuggestions('micro')

    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByText('MSFT')).toBeInTheDocument()
    expect(screen.getByText('Microsoft Corporation')).toBeInTheDocument()
  })
})
