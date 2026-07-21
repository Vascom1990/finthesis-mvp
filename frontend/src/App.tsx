import { useStockHistory } from '@/features/prices/useStockHistory';
import { useOverview } from '@/features/overview/useOverview';
import { useStatements } from '@/features/statements/useStatements';
import { useDividends } from '@/features/dividends/useDividends';
import { useFilings } from '@/features/filings/useFilings';
import TickerSearch from '@/features/search/TickerSearch';
import PeriodSelector from '@/features/prices/PeriodSelector';
import PriceChart from '@/features/prices/PriceChart';
import Overview from '@/features/overview/Overview';
import Statements from '@/features/statements/Statements';
import Dividends from '@/features/dividends/Dividends';
import Filings from '@/features/filings/Filings';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { Period } from '@/lib/types';

// Ticker + range the app loads on first render; both are user-selectable.
const DEFAULT_TICKER = 'AAPL';
const DEFAULT_PERIOD: Period = '1M';

function App() {
  const { ticker, period, history, loading, error, load, selectPeriod } = useStockHistory(
    DEFAULT_PERIOD,
    DEFAULT_TICKER,
  );
  const { overview, loading: overviewLoading, error: overviewError } = useOverview(ticker);
  const {
    statements,
    loading: statementsLoading,
    error: statementsError,
  } = useStatements(ticker);
  const { dividends, loading: dividendsLoading, error: dividendsError } = useDividends(ticker);
  const { filings, loading: filingsLoading, error: filingsError } = useFilings(ticker);

  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col items-center px-4 py-8">
      <h1 className="mb-6 text-3xl font-bold">Finthesis MVP 📈</h1>

      <TickerSearch defaultTicker={DEFAULT_TICKER} loading={loading} onSubmit={load} />

      <Overview overview={overview} loading={overviewLoading} error={overviewError} />

      <Statements
        statements={statements}
        loading={statementsLoading}
        error={statementsError}
      />

      <Dividends
        dividends={dividends}
        loading={dividendsLoading}
        error={dividendsError}
        currency={overview?.currency}
      />

      <Filings filings={filings} loading={filingsLoading} error={filingsError} />

      <PeriodSelector period={period} onSelect={selectPeriod} disabled={loading} />

      {loading && <p className="text-muted-foreground text-sm">Loading {ticker} history…</p>}

      {error && !loading && (
        <Alert variant="destructive" className="w-full max-w-150">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {history && !error && (
        <div className="flex w-full max-w-150 flex-col items-center">
          <p className="mb-2 text-center text-lg">
            Stock: <strong>{ticker}</strong> — {history.length} days ({period})
          </p>
          <PriceChart history={history} />
        </div>
      )}
    </div>
  );
}

export default App;
