import { useEffect, useRef, useState } from 'react';
import { createChart } from 'lightweight-charts';
import axios from 'axios';

// Backend base URL comes from the Vite env var VITE_API_URL (see frontend/.env.example).
// Falls back to the local dev backend so the app still runs without a .env file.
const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

// Ticker the app loads on first render; the user can change it via the search input.
const DEFAULT_TICKER = 'AAPL';
const PERIOD = '1mo';

// Static styles hoisted out of the component so they aren't re-created on every render.
const pageStyle = {
  backgroundColor: '#1c2030',
  color: 'white',
  minHeight: '100vh',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: 'sans-serif',
};
const errorStyle = { color: '#ff4a4a' };
const captionStyle = { textAlign: 'center', fontSize: '18px' };
const chartStyle = { width: '100%', maxWidth: '600px', height: '400px' };
const formStyle = { display: 'flex', gap: '8px', marginBottom: '16px' };
const inputStyle = {
  padding: '8px 12px',
  fontSize: '16px',
  borderRadius: '6px',
  border: '1px solid #2b2b43',
  backgroundColor: '#131722',
  color: '#d1d4dc',
  textTransform: 'uppercase',
};
const buttonStyle = {
  padding: '8px 16px',
  fontSize: '16px',
  borderRadius: '6px',
  border: 'none',
  backgroundColor: '#2962FF',
  color: 'white',
  cursor: 'pointer',
};
// Visually hidden but available to screen readers.
const srOnlyStyle = { position: 'absolute', left: '-9999px' };

function App() {
  const chartContainerRef = useRef(null);
  const [inputValue, setInputValue] = useState(DEFAULT_TICKER);
  const [activeTicker, setActiveTicker] = useState(DEFAULT_TICKER);
  // Bumped on every submit so re-loading the same ticker (e.g. to retry) still refetches.
  const [reloadNonce, setReloadNonce] = useState(0);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  function handleSubmit(event) {
    event.preventDefault();
    const ticker = inputValue.trim().toUpperCase();
    if (!ticker) {
      setError('Please enter a ticker symbol (e.g. AAPL).');
      return;
    }
    // Reset request state here (in the event) rather than inside the effect.
    setError(null);
    setLoading(true);
    setActiveTicker(ticker);
    setReloadNonce(nonce => nonce + 1);
  }

  useEffect(() => {
    let cancelled = false;

    axios.get(`${API_URL}/api/history/${activeTicker}`, { params: { period: PERIOD } })
      .then(response => {
        if (cancelled) return;
        const points = response.data?.history;
        if (Array.isArray(points) && points.length > 0) {
          setHistory(points);
        } else {
          setHistory(null);
          setError('The backend returned no historical data for this stock.');
        }
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Error fetching history:', err);
        setHistory(null);
        // Prefer the backend's error detail (e.g. unknown ticker) when available.
        const detail = err.response?.data?.detail;
        setError(detail || 'Could not connect to the backend.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTicker, reloadNonce]);

  useEffect(() => {
    if (!history || !chartContainerRef.current) return;

    const chart = createChart(chartContainerRef.current, {
      autoSize: true,
      layout: { backgroundColor: '#131722', textColor: '#d1d4dc' },
      grid: { vertLines: { color: '#2b2b43' }, horzLines: { color: '#2b2b43' } },
    });

    const lineSeries = chart.addAreaSeries({
      lineColor: '#2962FF',
      topColor: '#2962FF',
      bottomColor: 'rgba(41, 98, 255, 0.28)',
    });

    lineSeries.setData(history);
    chart.timeScale().fitContent();

    return () => chart.remove();
  }, [history]);

  return (
    <div style={pageStyle}>
      <h1>Finthesis MVP 📈</h1>

      <form style={formStyle} onSubmit={handleSubmit}>
        <label htmlFor="ticker" style={srOnlyStyle}>
          Ticker symbol
        </label>
        <input
          id="ticker"
          style={inputStyle}
          value={inputValue}
          onChange={event => setInputValue(event.target.value)}
          placeholder="Enter a ticker (e.g. AAPL)"
          autoComplete="off"
        />
        <button type="submit" style={buttonStyle} disabled={loading}>
          {loading ? 'Loading…' : 'Load'}
        </button>
      </form>

      {loading && <p>Loading {activeTicker} history…</p>}

      {error && !loading && <p style={errorStyle}>{error}</p>}

      {history && !error && (
        <div>
          <p style={captionStyle}>
            Stock: <strong>{activeTicker}</strong> — {history.length} days ({PERIOD})
          </p>
          <div ref={chartContainerRef} style={chartStyle} />
        </div>
      )}
    </div>
  );
}

export default App;
