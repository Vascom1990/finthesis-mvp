import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { zocker } from 'zocker'
import { StatementsResponseSchema } from '@/server/schemas'
import Statements from './Statements'

const sample = {
  symbol: 'AAPL',
  cik: '0000320193',
  income: {
    annual: {
      periods: ['2023-12-31', '2022-12-31'],
      line_items: [
        {
          label: 'Revenue',
          concept: 'Revenues',
          unit: 'USD',
          values: { '2023-12-31': 383285000000, '2022-12-31': 365817000000 },
        },
        {
          label: 'EPS (Diluted)',
          concept: 'EarningsPerShareDiluted',
          unit: 'USD/shares',
          values: { '2023-12-31': 6.13 },
        },
      ],
    },
    quarterly: {
      periods: ['2024-03-31'],
      line_items: [
        {
          label: 'Revenue',
          concept: 'Revenues',
          unit: 'USD',
          values: { '2024-03-31': 90753000000 },
        },
      ],
    },
  },
  balance: {
    annual: { periods: [], line_items: [] },
    quarterly: { periods: [], line_items: [] },
  },
  cash_flow: {
    annual: { periods: [], line_items: [] },
    quarterly: { periods: [], line_items: [] },
  },
}

describe('Statements', () => {
  it('shows a loading state', () => {
    render(<Statements statements={null} loading error={null} />)
    expect(screen.getByText(/loading statements/i)).toBeInTheDocument()
  })

  it('shows the backend error (e.g. unsupported non-US symbol)', () => {
    render(
      <Statements
        statements={null}
        loading={false}
        error="Financial statements are available for US-listed symbols only; 'NESN.SW' was not found in SEC EDGAR."
      />,
    )
    expect(screen.getByText(/US-listed symbols only/i)).toBeInTheDocument()
  })

  it('renders the income table with compact values by default', () => {
    render(<Statements statements={sample} loading={false} error={null} />)

    expect(screen.getByText('2023-12-31')).toBeInTheDocument()
    // Large USD amounts are compacted; EPS keeps two decimals.
    expect(screen.getByText('383.29B')).toBeInTheDocument()
    expect(screen.getByText('6.13')).toBeInTheDocument()
  })

  it('switches to the quarterly period', () => {
    render(<Statements statements={sample} loading={false} error={null} />)

    fireEvent.click(screen.getByRole('button', { name: /quarterly/i }))

    expect(screen.getByText('2024-03-31')).toBeInTheDocument()
    expect(screen.getByText('90.75B')).toBeInTheDocument()
  })

  it('shows an empty message for a statement with no data', () => {
    render(<Statements statements={sample} loading={false} error={null} />)

    fireEvent.click(screen.getByRole('button', { name: /balance/i }))

    expect(screen.getByText(/no data available for this statement/i)).toBeInTheDocument()
  })

  it('marks the active tab and period with aria-pressed', () => {
    render(<Statements statements={sample} loading={false} error={null} />)

    expect(screen.getByRole('button', { name: /income/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /annual/i })).toHaveAttribute('aria-pressed', 'true')
  })

  it('renders missing per-period values as an em dash', () => {
    render(<Statements statements={sample} loading={false} error={null} />)

    // EPS has no 2022 value, so its second column is a dash.
    const epsRow = screen.getByText('EPS (Diluted)').closest('tr')
    expect(epsRow).not.toBeNull()
    expect(within(epsRow!).getByText('—')).toBeInTheDocument()
  })
})

describe('Statements data formatting (schema-derived)', () => {
  it('renders exact period columns and a pinned line item from a schema-valid payload', () => {
    // `annual` and `quarterly` share the same StatementSectionSchema instance in
    // schemas.ts, so zocker's reference-based .supply() can't tell them apart — it
    // matches every occurrence of that schema, not just the one at this path. Generate a
    // full object instead and override the two sections directly.
    const revenueLineItem = {
      label: 'Revenue',
      concept: 'Revenues',
      unit: 'USD',
      values: { '2023-12-31': 383285000000, '2022-12-31': 365817000000 },
    }
    const base = zocker(StatementsResponseSchema).generate()
    const statements = {
      ...base,
      income: {
        ...base.income,
        annual: { periods: ['2023-12-31', '2022-12-31'], line_items: [revenueLineItem] },
        quarterly: {
          periods: ['2024-03-31'],
          line_items: [{ ...revenueLineItem, values: { '2024-03-31': 90753000000 } }],
        },
      },
    }

    render(<Statements statements={statements} loading={false} error={null} />)

    expect(screen.getByText('2023-12-31')).toBeInTheDocument()
    expect(screen.getByText('2022-12-31')).toBeInTheDocument()
    expect(screen.getByText('383.29B')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /quarterly/i }))
    expect(screen.getByText('2024-03-31')).toBeInTheDocument()
  })
})
