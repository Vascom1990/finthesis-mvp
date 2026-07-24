import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { zocker } from 'zocker'
import { OverviewResponseSchema } from '@/server/schemas'
import Overview from './Overview'

const sample = {
  symbol: 'AAPL',
  name: 'Apple Inc.',
  exchange: 'NasdaqGS',
  sector: 'Technology',
  currency: 'USD',
  price: 150.0,
  change: 2.0,
  change_percent: 1.35,
  day_low: 147.0,
  day_high: 151.0,
}

describe('Overview', () => {
  it('shows a loading state', () => {
    render(<Overview overview={null} loading error={null} />)
    expect(screen.getByText(/loading overview/i)).toBeInTheDocument()
  })

  it('shows an error state', () => {
    render(<Overview overview={null} loading={false} error="No data found for 'NOPE'." />)
    expect(screen.getByText(/no data found/i)).toBeInTheDocument()
  })

  it('renders quote and profile', () => {
    render(<Overview overview={sample} loading={false} error={null} />)
    expect(screen.getByRole('heading', { name: /apple inc\./i })).toBeInTheDocument()
    expect(screen.getByText('150.00')).toBeInTheDocument()
    expect(screen.getByText(/AAPL · NasdaqGS · Technology/)).toBeInTheDocument()
    expect(screen.getByText(/\+2\.00 \(\+1\.35%\)/)).toBeInTheDocument()
    expect(screen.getByText(/147\.00 – 151\.00/)).toBeInTheDocument()
  })
})

describe('Overview data formatting (schema-derived)', () => {
  it('renders the exact name and price from a schema-valid overview payload', () => {
    // zocker fills every other field with schema-valid noise; only name/price are pinned,
    // since those are what this test cares about. A schema field-name change that broke
    // this component would surface as a type error here, not just a hand-typed drift.
    const overview = zocker(OverviewResponseSchema)
      .supply(OverviewResponseSchema.shape.name, 'Apple Inc.')
      .supply(OverviewResponseSchema.shape.price, 189.5)
      .generate()

    render(<Overview overview={overview} loading={false} error={null} />)

    expect(screen.getByRole('heading', { name: 'Apple Inc.' })).toBeInTheDocument()
    expect(screen.getByText('189.50')).toBeInTheDocument()
  })
})
