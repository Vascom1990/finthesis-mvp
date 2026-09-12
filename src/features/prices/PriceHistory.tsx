import { lazy, Suspense, useState } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import ChartModeSelector from './ChartModeSelector'
import PeriodSelector from './PeriodSelector'
import type { ChartMode } from './chartMode'
import type { HistoryPoint, Period } from './api'

// Recharts is by far the heaviest dependency in the bundle, and the chart sits below the
// panels rather than above the fold. Loading it separately lets the rest of the page
// render and become interactive first.
const PriceChart = lazy(() => import('./PriceChart'))

interface PriceHistoryProps {
  ticker: string
  period: Period
  history: HistoryPoint[] | null
  loading: boolean
  error: string | null
  onSelectPeriod: (period: Period) => void
}

// Price history section: range selector, the chart, and their loading/error states.
function PriceHistory({
  ticker,
  period,
  history,
  loading,
  error,
  onSelectPeriod,
}: PriceHistoryProps) {
  // Owned here rather than inside PriceChart: PriceChart unmounts during a range reload
  // (below), and if it owned this state, its ChartModeSelector would unmount with it —
  // shrinking the page by the selector's own height on every reload, not just the chart's.
  const [mode, setMode] = useState<ChartMode>('candles')

  return (
    // The heading row and the chart hold their height while a new range loads. If they
    // collapse to a single line of loading text the document loses ~400px, and since the
    // chart is the last thing on the page the browser clamps the scroll position to the
    // new maximum — the page lurches upward under the user mid-click. Reserving the space
    // keeps the viewport still across the swap.
    <div className="flex w-full max-w-panel flex-col items-center">
      {/* Title first, range picker beside it — not a button row above the title, which
          read like a control bar with no heading. A dropdown here (not a full segmented
          row like ChartModeSelector below) keeps it compact next to the title; see
          PeriodSelector.tsx for why range specifically gets a dropdown. Rendered
          unconditionally (even during an error) so the selector — how the user recovers
          from a bad range — never disappears with the chart. The period itself isn't
          repeated in the title since the selector right next to it already shows it. */}
      <div className="mb-3 flex w-full flex-wrap items-center justify-between gap-3">
        <p className="text-lg">
          {loading ? (
            <span className="text-sm text-muted-foreground">Loading {ticker} history…</span>
          ) : history ? (
            <>
              Stock: <strong>{ticker}</strong> — {history.length} days
            </>
          ) : (
            <span className="text-sm text-muted-foreground">{ticker}</span>
          )}
        </p>
        <PeriodSelector period={period} onSelect={onSelectPeriod} disabled={loading} />
      </div>

      {error && !loading ? (
        <Alert variant="destructive" className="w-full max-w-panel">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : (
        <>
          <ChartModeSelector mode={mode} onSelect={setMode} />
          {/* Reserves the chart's height but doesn't cap it: the stacked chart type is
              taller than a single pane, and a fixed height would clip it. */}
          <div className="min-h-100 w-full">
            {history && history.length > 0 && !loading && (
              <Suspense fallback={<div className="h-100 w-full" aria-hidden="true" />}>
                <PriceChart history={history} mode={mode} />
              </Suspense>
            )}
            {/* An empty array is a real 200 response (no candles in the requested
                window — e.g. a 1D request before the market opens), not an error, but
                it is also truthy: without this branch the chart rendered with zero
                points instead of telling the user why the area is blank. */}
            {history && history.length === 0 && !loading && (
              <div className="flex h-100 w-full items-center justify-center text-sm text-muted-foreground">
                No price history available for this range.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export default PriceHistory
