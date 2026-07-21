import { useState } from 'react';
import { COLORS } from './theme';
import { useStockHistory } from './useStockHistory';
import { useOverview } from './useOverview';
import { useStatements } from './useStatements';
import { useDividends } from './useDividends';
import { useFilings } from './useFilings';
import { useFilingSentiments } from './useFilingSentiments';
import TickerSearch from './TickerSearch';
import PeriodSelector from './PeriodSelector';
import PriceChart from './PriceChart';
import Overview from './Overview';
import Statements from './Statements';
import Dividends from './Dividends';
import Filings from './Filings';

// Ticker + range the app loads on first render; both are user-selectable.
const DEFAULT_TICKER = 'AAPL';
const DEFAULT_PERIOD = '1M';

// Static styles hoisted out of the component so they aren't re-created on every render.
const pageStyle = {
  backgroundColor: COLORS.page,
  color: 'white',
  minHeight: '100vh',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: 'sans-serif',
};
const errorStyle = { color: COLORS.error };
const captionStyle = { textAlign: 'center', fontSize: '18px' };

function App() {
  const { ticker, period, history, loading, error, load, selectPeriod } = useStockHistory(
    DEFAULT_PERIOD,
    DEFAULT_TICKER,
  );
  const {
    overview,
    loading: overviewLoading,
    error: overviewError,
  } = useOverview(ticker);
  const {
    statements,
    loading: statementsLoading,
    error: statementsError,
  } = useStatements(ticker);
  const {
    dividends,
    loading: dividendsLoading,
    error: dividendsError,
  } = useDividends(ticker);
  // Server-side filings filter (comma-separated form types; '' = all). Driven by the
  // Filings panel's form selector so it can reliably reach report forms across the
  // whole recent window, not just the newest handful.
  const [filingsForm, setFilingsForm] = useState('');
  const {
    filings,
    loading: filingsLoading,
    error: filingsError,
  } = useFilings(ticker, filingsForm);
  const {
    sentiments,
    scoreAll,
    scoringAll,
    remaining: sentimentRemaining,
  } = useFilingSentiments(filings?.symbol, filings);

  return (
    <div style={pageStyle}>
      <h1>Finthesis MVP 📈</h1>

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

      <Filings
        filings={filings}
        loading={filingsLoading}
        error={filingsError}
        formFilter={filingsForm}
        onFormFilterChange={setFilingsForm}
        sentiments={sentiments}
        onScoreAll={scoreAll}
        scoringAll={scoringAll}
        remainingCount={sentimentRemaining}
      />

      <PeriodSelector period={period} onSelect={selectPeriod} disabled={loading} />

      {loading && <p>Loading {ticker} history…</p>}

      {error && !loading && <p style={errorStyle}>{error}</p>}

      {history && !error && (
        <div>
          <p style={captionStyle}>
            Stock: <strong>{ticker}</strong> — {history.length} days ({period})
          </p>
          <PriceChart history={history} />
        </div>
      )}
    </div>
  );
}

export default App;
