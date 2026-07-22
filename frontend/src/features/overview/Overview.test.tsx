import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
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
