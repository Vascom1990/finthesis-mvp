import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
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

  it('renders the mini bar chart', () => {
    render(<Dividends dividends={sample} loading={false} error={null} />)
    expect(screen.getByRole('img', { name: /recent dividend amounts/i })).toBeInTheDocument()
  })

  it('shows an empty message when the company pays no dividends', () => {
    render(<Dividends dividends={{ symbol: 'GOOG', dividends: [] }} loading={false} error={null} />)
    expect(screen.getByText(/no dividend history/i)).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /recent dividend amounts/i })).not.toBeInTheDocument()
  })
})
