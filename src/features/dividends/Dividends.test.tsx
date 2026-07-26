import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { zocker } from 'zocker'
import { DividendsResponseSchema } from '@/server/schemas'
import Dividends from './Dividends'

// ISO date `days` before "now", so the trailing-12-month stat is exercised deterministically
// regardless of when the suite actually runs.
function isoDaysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

const sample = {
  symbol: 'AAPL',
  dividends: [
    { ex_date: isoDaysAgo(400), amount: 0.23 }, // outside the trailing 12 months
    { ex_date: isoDaysAgo(200), amount: 0.24 },
    { ex_date: isoDaysAgo(10), amount: 0.25 },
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
    expect(within(rows[0]).getByText(sample.dividends[2].ex_date)).toBeInTheDocument()
    expect(within(rows[2]).getByText(sample.dividends[0].ex_date)).toBeInTheDocument()
    // Amounts are formatted to two decimals.
    expect(screen.getByText('0.23')).toBeInTheDocument()
  })

  it('summarizes the trailing-12-month total and the latest payment', () => {
    render(<Dividends dividends={sample} loading={false} error={null} currency="USD" />)

    // Only the two events within the trailing 12 months (0.24 + 0.25) count toward the total.
    expect(screen.getByText('0.49 USD')).toBeInTheDocument()
    expect(screen.getByText(`0.25 USD (${sample.dividends[2].ex_date})`)).toBeInTheDocument()
  })

  it('omits the currency suffix from the stats when none is provided', () => {
    render(<Dividends dividends={sample} loading={false} error={null} />)

    expect(screen.getByText('0.49')).toBeInTheDocument()
    expect(screen.getByText(`0.25 (${sample.dividends[2].ex_date})`)).toBeInTheDocument()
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
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

describe('Dividends data formatting (schema-derived)', () => {
  it('formats a pinned dividend amount from a schema-valid payload', () => {
    const dividends = {
      ...zocker(DividendsResponseSchema).generate(),
      dividends: [{ ex_date: isoDaysAgo(10), amount: 0.24 }],
    }

    render(<Dividends dividends={dividends} loading={false} error={null} />)

    // Scoped to the table: with a single event, "0.24" also appears in the stats row above.
    expect(within(screen.getByRole('table')).getByText('0.24')).toBeInTheDocument()
  })
})
