import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { zocker } from 'zocker'
import { FilingsResponseSchema, SentimentResponseSchema } from '@/server/schemas'
import Filings from './Filings'
import type { SentimentMap } from './useFilingSentiments'
import type { FilingSentiment } from './api'

const sample = {
  symbol: 'AAPL',
  cik: '0000320193',
  filings: [
    {
      form: '10-Q',
      filed_date: '2024-08-02',
      url: 'https://sec.gov/a.htm',
      accession: '0000320193-24-000081',
    },
    {
      form: '8-K',
      filed_date: '2024-07-15',
      url: 'https://sec.gov/b.htm',
      accession: '0000320193-24-000075',
    },
    {
      form: '10-Q',
      filed_date: '2024-05-02',
      url: 'https://sec.gov/c.htm',
      accession: '0000320193-24-000060',
    },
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

  it('offers the fixed server-side form filters', () => {
    render(<Filings filings={sample} loading={false} error={null} onFormFilterChange={() => {}} />)

    const options = within(screen.getByRole('combobox', { name: /form type/i })).getAllByRole(
      'option',
    )
    expect(options.map((o) => o.textContent)).toEqual([
      'All filings',
      'Key reports',
      '10-K (annual)',
      '10-Q (quarterly)',
      '8-K (events)',
    ])
  })

  it('reflects the controlled formFilter value and reports changes', () => {
    const onFormFilterChange = vi.fn()
    render(
      <Filings
        filings={sample}
        loading={false}
        error={null}
        formFilter="10-K"
        onFormFilterChange={onFormFilterChange}
      />,
    )

    const select = screen.getByRole('combobox', { name: /form type/i })
    expect(select).toHaveValue('10-K')

    fireEvent.change(select, { target: { value: '10-K,10-Q,8-K' } })
    expect(onFormFilterChange).toHaveBeenCalledWith('10-K,10-Q,8-K')
  })

  it('keeps showing the previous table (dimmed) while a same-symbol filter change refetches', () => {
    const { rerender } = render(
      <Filings
        filings={sample}
        loading={false}
        error={null}
        symbol="AAPL"
        formFilter=""
        onFormFilterChange={() => {}}
      />,
    )
    expect(screen.getAllByRole('link', { name: /view/i })).toHaveLength(3)

    // Selecting a different form filter refetches: useFilings reports `filings: null`
    // immediately, but the same symbol means the old rows should stay on screen (dimmed),
    // not collapse to a bare "Loading filings…" line.
    rerender(
      <Filings
        filings={null}
        loading
        error={null}
        symbol="AAPL"
        formFilter="10-K"
        onFormFilterChange={() => {}}
      />,
    )

    expect(screen.queryByText(/loading filings/i)).not.toBeInTheDocument()
    const rows = screen.getAllByRole('link', { name: /view/i })
    expect(rows).toHaveLength(3)
    expect(rows[0].closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')
  })

  it('does not leak the previous symbol filings when the symbol itself changes', () => {
    const { rerender } = render(
      <Filings filings={sample} loading={false} error={null} symbol="AAPL" formFilter="" />,
    )
    expect(screen.getAllByRole('link', { name: /view/i })).toHaveLength(3)

    rerender(<Filings filings={null} loading error={null} symbol="MSFT" formFilter="" />)

    expect(screen.queryByRole('link', { name: /view/i })).not.toBeInTheDocument()
    expect(screen.getByText(/loading filings/i)).toBeInTheDocument()
  })

  it('keeps the form selector visible while a filter change refetches', () => {
    // loading with no data yet (mid-refetch) must still show the controls, not just a spinner.
    render(
      <Filings
        filings={null}
        loading
        error={null}
        onFormFilterChange={() => {}}
        formFilter="8-K"
      />,
    )
    expect(screen.getByRole('combobox', { name: /form type/i })).toBeInTheDocument()
    expect(screen.getByText(/loading filings/i)).toBeInTheDocument()
  })

  it('shows an all-forms empty message when there are no filings', () => {
    render(
      <Filings
        filings={{ symbol: 'AAPL', cik: '0', filings: [] }}
        loading={false}
        error={null}
        onFormFilterChange={() => {}}
      />,
    )
    expect(screen.getByText(/no recent filings for this symbol/i)).toBeInTheDocument()
  })

  it('shows a filter-specific empty message when a form filter matches nothing', () => {
    render(
      <Filings
        filings={{ symbol: 'AAPL', cik: '0', filings: [] }}
        loading={false}
        error={null}
        formFilter="8-K"
        onFormFilterChange={() => {}}
      />,
    )
    expect(screen.getByText(/no filings of this type/i)).toBeInTheDocument()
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
        data: {
          score: null,
          positive: 0,
          negative: 0,
          uncertainty: 0,
        } as unknown as FilingSentiment,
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
      <Filings
        filings={sample}
        loading={false}
        error={null}
        onScoreAll={onScoreAll}
        remainingCount={2}
      />,
    )

    const button = screen.getByRole('button', { name: /score all \(2\)/i })
    fireEvent.click(button)
    expect(onScoreAll).toHaveBeenCalledTimes(1)
  })

  it('shows a scoring-in-progress state and disables the button', () => {
    const onScoreAll = vi.fn()
    render(
      <Filings
        filings={sample}
        loading={false}
        error={null}
        onScoreAll={onScoreAll}
        scoringAll
        remainingCount={2}
      />,
    )

    const button = screen.getByRole('button', { name: /scoring/i })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(onScoreAll).not.toHaveBeenCalled()
  })

  it('hides the Score all button when nothing remains', () => {
    render(
      <Filings
        filings={sample}
        loading={false}
        error={null}
        onScoreAll={() => {}}
        remainingCount={0}
      />,
    )
    expect(screen.queryByRole('button', { name: /score all/i })).not.toBeInTheDocument()
  })

  it('explains the sentiment score and its range', () => {
    render(<Filings filings={sample} loading={false} error={null} />)
    expect(screen.getByText(/loughran–mcdonald score from −1 .* to \+1/i)).toBeInTheDocument()
  })
})

describe('Filings data formatting (schema-derived)', () => {
  it('renders 10-K and 10-Q rows from a schema-valid filings payload', () => {
    const base = zocker(FilingsResponseSchema).generate()
    const filings = {
      ...base,
      filings: [
        { ...(base.filings[0] ?? sample.filings[0]), form: '10-K' },
        { ...(base.filings[1] ?? sample.filings[1]), form: '10-Q' },
      ],
    }

    render(<Filings filings={filings} loading={false} error={null} />)

    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('10-K')).toBeInTheDocument()
    expect(within(rows[1]).getByText('10-Q')).toBeInTheDocument()
  })

  it('renders the sentiment badge and title attribute from a schema-valid sentiment response', () => {
    const sentimentData = {
      ...zocker(SentimentResponseSchema).generate(),
      score: 0.43,
      positive: 5,
      negative: 2,
      uncertainty: 2,
    }
    const sentiments: SentimentMap = {
      [sample.filings[0].accession]: { status: 'done', data: sentimentData },
    }

    render(<Filings filings={sample} loading={false} error={null} sentiments={sentiments} />)

    const badge = screen.getByText('Positive 0.43')
    expect(badge).toBeInTheDocument()
    expect(badge.getAttribute('title')).toMatch(/positive: 5, negative: 2, uncertainty: 2/)
  })
})
