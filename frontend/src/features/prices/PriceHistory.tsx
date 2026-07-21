import { lazy, Suspense } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import PeriodSelector from './PeriodSelector';
import type { HistoryPoint, Period } from './api';

// Recharts is by far the heaviest dependency in the bundle, and the chart sits below the
// panels rather than above the fold. Loading it separately lets the rest of the page
// render and become interactive first.
const PriceChart = lazy(() => import('./PriceChart'));

interface PriceHistoryProps {
  ticker: string;
  period: Period;
  history: HistoryPoint[] | null;
  loading: boolean;
  error: string | null;
  onSelectPeriod: (period: Period) => void;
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
  return (
    <>
      <PeriodSelector period={period} onSelect={onSelectPeriod} disabled={loading} />

      {loading && <p className="text-muted-foreground text-sm">Loading {ticker} history…</p>}

      {error && !loading && (
        <Alert variant="destructive" className="w-full max-w-panel">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {history && !error && (
        <div className="flex w-full max-w-panel flex-col items-center">
          <p className="mb-2 text-center text-lg">
            Stock: <strong>{ticker}</strong> — {history.length} days ({period})
          </p>
          <Suspense
            fallback={<div className="h-100 w-full max-w-panel" aria-hidden="true" />}
          >
            <PriceChart history={history} />
          </Suspense>
        </div>
      )}
    </>
  );
}

export default PriceHistory;
