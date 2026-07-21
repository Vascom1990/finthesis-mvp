import { COLORS } from './theme';
import { useStockHistory } from './useStockHistory';
import { useOverview } from './useOverview';
import TickerSearch from './TickerSearch';
import PriceChart from './PriceChart';
import Overview from './Overview';

// Ticker the app loads on first render; the user can change it via the search input.
const DEFAULT_TICKER = 'AAPL';
const PERIOD = '1mo';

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
  const { ticker, history, loading, error, load } = useStockHistory(PERIOD, DEFAULT_TICKER);
  const {
    overview,
    loading: overviewLoading,
    error: overviewError,
  } = useOverview(ticker);

  return (
    <div style={pageStyle}>
      <h1>Finthesis MVP 📈</h1>

      <TickerSearch defaultTicker={DEFAULT_TICKER} loading={loading} onSubmit={load} />

      <Overview overview={overview} loading={overviewLoading} error={overviewError} />

      {loading && <p>Loading {ticker} history…</p>}

      {error && !loading && <p style={errorStyle}>{error}</p>}

      {history && !error && (
        <div>
          <p style={captionStyle}>
            Stock: <strong>{ticker}</strong> — {history.length} days ({PERIOD})
          </p>
          <PriceChart history={history} />
        </div>
      )}
    </div>
  );
}

export default App;
