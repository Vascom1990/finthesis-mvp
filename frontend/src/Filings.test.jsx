import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import Filings from './Filings'

const sample = {
  symbol: 'AAPL',
  cik: '0000320193',
  filings: [
    { form: '10-Q', filed_date: '2024-08-02', url: 'https://sec.gov/a.htm' },
    { form: '8-K', filed_date: '2024-07-15', url: 'https://sec.gov/b.htm' },
    { form: '10-Q', filed_date: '2024-05-02', url: 'https://sec.gov/c.htm' },
  ],
}

describe('Filings', () => {
  it('shows a loading state', () => {
    render(<Filings filings={null} loading error={null} />)
    expect(screen.getByText(/loading filings/i)).toBeInTheDocument()
  })

  it('shows the backend error (e.g. unsupported non-US symbol)', () => {
    render(
      <Filings
        filings={null}
        loading={false}
        error="SEC filings are available for US-listed symbols only; 'NESN.SW' was not found in SEC EDGAR."
      />,
    )
    expect(screen.getByText(/US-listed symbols only/i)).toBeInTheDocument()
  })

  it('lists filings with external document links', () => {
    render(<Filings filings={sample} loading={false} error={null} />)

    const links = screen.getAllByRole('link', { name: /view/i })
    expect(links).toHaveLength(3)
    expect(links[0]).toHaveAttribute('href', 'https://sec.gov/a.htm')
    expect(links[0]).toHaveAttribute('target', '_blank')
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('filters by form type', () => {
    render(<Filings filings={sample} loading={false} error={null} />)

    fireEvent.change(screen.getByRole('combobox', { name: /form type/i }), {
      target: { value: '8-K' },
    })

    const rows = screen.getAllByRole('row').slice(1) // drop the header row
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByText('8-K')).toBeInTheDocument()
  })

  it('offers each distinct form type once in the filter', () => {
    render(<Filings filings={sample} loading={false} error={null} />)

    const options = within(screen.getByRole('combobox', { name: /form type/i })).getAllByRole('option')
    expect(options.map(o => o.textContent)).toEqual(['All', '10-Q', '8-K'])
  })

  it('shows an empty message when there are no filings', () => {
    render(<Filings filings={{ symbol: 'AAPL', cik: '0', filings: [] }} loading={false} error={null} />)
    expect(screen.getByText(/no recent filings/i)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /form type/i })).not.toBeInTheDocument()
  })
})
