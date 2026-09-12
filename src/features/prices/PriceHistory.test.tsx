import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PriceHistory from './PriceHistory'
import type { HistoryPoint } from './api'
import { makeCandle } from './fixtures'

// PriceChart is lazy-loaded (Recharts is code-split); stub it so these tests assert the
// section's own structure rather than waiting on a dynamic import.
vi.mock('./PriceChart', () => ({
  default: ({ history, mode }: { history: HistoryPoint[]; mode: string }) => (
    <div data-testid="price-chart">
      {history.length} points, {mode}
    </div>
  ),
}))

const history: HistoryPoint[] = [makeCandle('2024-01-01', 180), makeCandle('2024-01-02', 183.5)]

function renderSection(overrides: Partial<React.ComponentProps<typeof PriceHistory>> = {}) {
  const onSelectPeriod = vi.fn()
  const result = render(
    <PriceHistory
      ticker="AAPL"
      period="1M"
      history={history}
      loading={false}
      error={null}
      onSelectPeriod={onSelectPeriod}
      {...overrides}
    />,
  )
  return { ...result, onSelectPeriod }
}

describe('PriceHistory', () => {
  it('captions the chart with the ticker and point count, and reflects the range in the selector', async () => {
    renderSection()

    expect(await screen.findByTestId('price-chart')).toHaveTextContent('2 points, candles')
    expect(screen.getByText(/2 days/)).toBeInTheDocument()
    expect(screen.getByText('AAPL')).toBeInTheDocument()
    // The period isn't repeated in the title — the selector right next to it already shows it.
    expect(screen.queryByText(/\(1M\)/)).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /chart range/i })).toHaveValue('1M')
  })

  it('reports the error as an alert instead of the chart', () => {
    renderSection({ error: 'Could not connect to the backend.', history: null })

    expect(screen.getByRole('alert')).toHaveTextContent('Could not connect to the backend.')
    expect(screen.queryByTestId('price-chart')).not.toBeInTheDocument()
  })

  it('keeps showing the range selector while an error is on screen', () => {
    // The selector is how the user recovers from a bad range, so it must not disappear
    // with the chart.
    renderSection({ error: 'Could not connect to the backend.', history: null })

    expect(screen.getByRole('combobox', { name: /chart range/i })).toBeInTheDocument()
  })

  it('shows the loading caption and hides the chart while a new range loads', () => {
    const { container } = renderSection({ loading: true })

    expect(screen.getByText(/loading aapl history/i)).toBeInTheDocument()
    expect(screen.queryByTestId('price-chart')).not.toBeInTheDocument()
    // The chart's box stays in the document at its full height: if it collapsed, the
    // page would shrink and the browser would clamp the scroll position upward. It's a
    // minimum rather than a fixed height so the taller stacked chart type isn't clipped.
    expect(container.querySelector('.min-h-100')).not.toBeNull()
  })

  it('prefers the loading caption over a stale error', () => {
    renderSection({ loading: true, error: 'Could not connect to the backend.' })

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText(/loading aapl history/i)).toBeInTheDocument()
  })

  it('disables the range selector while loading', () => {
    renderSection({ loading: true })

    expect(screen.getByRole('combobox', { name: /chart range/i })).toBeDisabled()
  })

  it('reports the picked range', () => {
    const { onSelectPeriod } = renderSection()

    fireEvent.change(screen.getByRole('combobox', { name: /chart range/i }), {
      target: { value: '1Y' },
    })

    expect(onSelectPeriod).toHaveBeenCalledWith('1Y')
  })

  it('passes the picked chart type down to PriceChart', async () => {
    renderSection()

    expect(await screen.findByTestId('price-chart')).toHaveTextContent('candles')

    fireEvent.click(screen.getByRole('button', { name: 'Area' }))

    expect(await screen.findByTestId('price-chart')).toHaveTextContent('area')
  })

  it('shows an empty-state message instead of a blank chart for a 200-empty history response', () => {
    // Regression: the history route now returns 200 with `history: []` for a window with
    // no candles (e.g. a 1D request before the market opens) instead of 404ing. An empty
    // array is truthy, so nothing here signalled "no data" and the chart rendered blank.
    renderSection({ history: [] })

    expect(screen.queryByTestId('price-chart')).not.toBeInTheDocument()
    expect(screen.getByText(/no price history available/i)).toBeInTheDocument()
  })

  it('keeps the chart type selector mounted while a new range loads', () => {
    // Regression: ChartModeSelector used to live inside PriceChart, so it unmounted along
    // with the chart during a reload — shrinking the page by the selector's own height on
    // top of the chart's, which the reserved min-h-100 space didn't account for.
    renderSection({ loading: true })

    expect(screen.getByRole('group', { name: 'Chart type' })).toBeInTheDocument()
  })
})
