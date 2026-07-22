import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import Filings from './Filings'
import type { SentimentMap } from './useFilingSentiments'
import type { FilingSentiment } from './api'

const sample = {
  symbol: 'AAPL',
  cik: '0000320193',
  filings: [
    { form: '10-Q', filed_date: '2024-08-02', url: 'https://sec.gov/a.htm', accession: '0000320193-24-000081' },
    { form: '8-K', filed_date: '2024-07-15', url: 'https://sec.gov/b.htm', accession: '0000320193-24-000075' },
    { form: '10-Q', filed_date: '2024-05-02', url: 'https://sec.gov/c.htm', accession: '0000320193-24-000060' },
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

  it('falls back to All when the selected form is absent after a symbol change', () => {
    const { rerender } = render(<Filings filings={sample} loading={false} error={null} />)

    // Filter to 8-K on the first symbol.
    fireEvent.change(screen.getByRole('combobox', { name: /form type/i }), {
      target: { value: '8-K' },
    })
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1)

    // Switch to a symbol whose filings contain no 8-K.
    const other = {
      symbol: 'MSFT',
      cik: '1',
      filings: [
        { form: '10-K', filed_date: '2024-01-01', url: 'https://sec.gov/x.htm', accession: 'a-1' },
        { form: '10-Q', filed_date: '2023-10-01', url: 'https://sec.gov/y.htm', accession: 'a-2' },
      ],
    }
    rerender(<Filings filings={other} loading={false} error={null} />)

    // The stale 8-K filter falls back to All: all rows show and the select reflects All,
    // instead of an empty table with a dropdown pointing at a non-existent option.
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(2)
    expect(screen.getByRole('combobox', { name: /form type/i })).toHaveValue('ALL')
  })

  it('offers each distinct form type once in the filter', () => {
    render(<Filings filings={sample} loading={false} error={null} />)

    const options = within(screen.getByRole('combobox', { name: /form type/i })).getAllByRole('option')
    expect(options.map(o => o.textContent)).toEqual(['All', '10-Q', '8-K'])
  })

  it('explains the sentiment score and its range', () => {
    render(<Filings filings={sample} loading={false} error={null} />)
    expect(screen.getByText(/loughran–mcdonald score from −1 .* to \+1/i)).toBeInTheDocument()
  })

  it('shows an empty message when there are no filings', () => {
    render(<Filings filings={{ symbol: 'AAPL', cik: '0', filings: [] }} loading={false} error={null} />)
    expect(screen.getByText(/no recent filings/i)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /form type/i })).not.toBeInTheDocument()
  })

  it('renders a sentiment badge for a scored filing', () => {
    const sentiments: SentimentMap = {
      '0000320193-24-000081': {
        status: 'done',
        data: {
          symbol: 'AAPL',
          accession: '0000320193-24-000081',
          form: '10-Q',
          score: -0.5,
          positive: 10,
          negative: 30,
          uncertainty: 5,
          total_words: 100,
        },
      },
    }
    render(<Filings filings={sample} loading={false} error={null} sentiments={sentiments} />)

    expect(screen.getByText(/Negative -0\.50/)).toBeInTheDocument()
  })

  it('shows loading, error and unscored sentiment states', () => {
    const sentiments: SentimentMap = {
      '0000320193-24-000081': { status: 'loading' },
      '0000320193-24-000075': { status: 'error' },
      // 3rd filing has no entry -> not scored yet
    }
    render(<Filings filings={sample} loading={false} error={null} sentiments={sentiments} />)

    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('…')).toBeInTheDocument()
    expect(within(rows[1]).getByText('n/a')).toBeInTheDocument()
    expect(within(rows[2]).getByText('—')).toBeInTheDocument()
  })

  it('degrades to n/a for a malformed (non-finite) score instead of crashing', () => {
    // Cast past the typed payload on purpose: the guard exists for a backend/cache that
    // hands back something the type says can't happen.
    const sentiments: SentimentMap = {
      '0000320193-24-000081': {
        status: 'done',
        data: { score: null, positive: 0, negative: 0, uncertainty: 0 } as unknown as FilingSentiment,
      },
    }
    render(<Filings filings={sample} loading={false} error={null} sentiments={sentiments} />)

    const row = screen.getAllByRole('row').slice(1)[0]
    expect(within(row).getByText('n/a')).toBeInTheDocument()
  })

  it('marks non-narrative forms as not applicable', () => {
    const withOwnershipForm = {
      symbol: 'AAPL',
      cik: '0',
      filings: [
        { form: '4', filed_date: '2024-08-01', url: 'https://sec.gov/f4.xml', accession: 'a-4' },
      ],
    }
    render(<Filings filings={withOwnershipForm} loading={false} error={null} />)

    const row = screen.getAllByRole('row').slice(1)[0]
    expect(within(row).getByText('—')).toBeInTheDocument()
  })

  it('shows a Score all button and invokes the callback', () => {
    const onScoreAll = vi.fn()
    render(
      <Filings filings={sample} loading={false} error={null} onScoreAll={onScoreAll} remainingCount={2} />,
    )

    const button = screen.getByRole('button', { name: /score all \(2\)/i })
    fireEvent.click(button)
    expect(onScoreAll).toHaveBeenCalledTimes(1)
  })

  it('shows a scoring-in-progress state and disables the button', () => {
    const onScoreAll = vi.fn()
    render(
      <Filings filings={sample} loading={false} error={null} onScoreAll={onScoreAll} scoringAll remainingCount={2} />,
    )

    const button = screen.getByRole('button', { name: /scoring/i })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(onScoreAll).not.toHaveBeenCalled()
  })

  it('hides the Score all button when nothing remains', () => {
    render(
      <Filings filings={sample} loading={false} error={null} onScoreAll={() => {}} remainingCount={0} />,
    )
    expect(screen.queryByRole('button', { name: /score all/i })).not.toBeInTheDocument()
  })
})
