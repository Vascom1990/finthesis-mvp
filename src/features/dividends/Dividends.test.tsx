import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { zocker } from 'zocker'
import { DividendsResponseSchema } from '@/server/schemas'
import Dividends from './Dividends'

// The bar chart is lazy-loaded Recharts, which needs a real layout engine to paint (elements
// measure 0x0 in jsdom) and flaked here under full-suite concurrency while waiting on the lazy
// chunk. Stub it so this unit test asserts the data *contract* (a chart region with one bar per
// event); the real SVG paint is verified in Playwright e2e (see e2e/smoke.spec.ts).
vi.mock('./DividendsChart', () => ({
  default: ({ bars }: { bars: unknown[] }) => (
    <div role="img" aria-label="Recent dividend amounts" data-bar-count={bars.length} />
  ),
}))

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

  it('renders the mini bar chart with one bar per event', async () => {
    render(<Dividends dividends={sample} loading={false} error={null} />)

    // Lazy-loaded behind Suspense; the stub resolves immediately.
    const chart = await screen.findByRole('img', { name: /recent dividend amounts/i })
    // Data contract: one bar per dividend event (real SVG paint is covered in e2e).
    expect(chart).toHaveAttribute('data-bar-count', String(sample.dividends.length))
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

describe('Dividends data formatting (schema-derived)', () => {
  it('formats a pinned dividend amount from a schema-valid payload', () => {
    const dividends = {
      ...zocker(DividendsResponseSchema).generate(),
      dividends: [{ ex_date: '2023-05-12', amount: 0.24 }],
    }

    render(<Dividends dividends={dividends} loading={false} error={null} />)

    expect(screen.getByText('0.24')).toBeInTheDocument()
  })
})
