import { describe, it, expect } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import Dividends from './Dividends'

const sample = {
  symbol: 'AAPL',
  dividends: [
    { ex_date: '2023-02-10', amount: 0.23 },
    { ex_date: '2023-05-12', amount: 0.24 },
    { ex_date: '2023-08-11', amount: 0.24 },
  ],
}

describe('Dividends', () => {
  it('shows a loading state', () => {
    render(<Dividends dividends={null} loading error={null} />)
    expect(screen.getByText(/loading dividends/i)).toBeInTheDocument()
  })

  it('shows a backend/network error', () => {
    render(<Dividends dividends={null} loading={false} error="Could not connect to the backend." />)
    expect(screen.getByText(/could not connect/i)).toBeInTheDocument()
  })

  it('renders the history list most-recent first', () => {
    render(<Dividends dividends={sample} loading={false} error={null} />)

    const rows = screen.getAllByRole('row').slice(1) // drop the header row
    expect(within(rows[0]).getByText('2023-08-11')).toBeInTheDocument()
    expect(within(rows[2]).getByText('2023-02-10')).toBeInTheDocument()
    // Amounts are formatted to two decimals.
    expect(screen.getByText('0.23')).toBeInTheDocument()
  })

  it('renders the mini bar chart', async () => {
    const { container } = render(<Dividends dividends={sample} loading={false} error={null} />)

    // The chart is lazy-loaded, so it arrives after the Suspense boundary resolves.
    expect(await screen.findByRole('img', { name: /recent dividend amounts/i })).toBeInTheDocument()
    // One bar per event — guards against the chart mounting but plotting nothing.
    await waitFor(() =>
      expect(container.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(
        sample.dividends.length,
      ),
    )
  })

  it('labels the amount column with the currency when provided', () => {
    render(<Dividends dividends={sample} loading={false} error={null} currency="USD" />)
    expect(screen.getByRole('columnheader', { name: /amount \(usd\)/i })).toBeInTheDocument()
  })

  it('omits the currency label when none is provided', () => {
    render(<Dividends dividends={sample} loading={false} error={null} />)
    expect(screen.getByRole('columnheader', { name: /^amount$/i })).toBeInTheDocument()
  })

  it('shows an empty message when the company pays no dividends', () => {
    render(<Dividends dividends={{ symbol: 'GOOG', dividends: [] }} loading={false} error={null} />)
    expect(screen.getByText(/no dividend history/i)).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /recent dividend amounts/i })).not.toBeInTheDocument()
  })
})
