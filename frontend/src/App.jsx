import { useEffect, useRef, useState } from 'react';
import { createChart } from 'lightweight-charts';
import axios from 'axios';

// Backend base URL comes from the Vite env var VITE_API_URL (see frontend/.env.example).
// Falls back to the local dev backend so the app still runs without a .env file.
const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

// Hard-coded for now; a ticker search input is a separate task.
const TICKER = 'AAPL';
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

function App() {
  const chartContainerRef = useRef(null);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    axios.get(`${API_URL}/api/history/${TICKER}`, { params: { period: PERIOD } })
      .then(response => {
        if (cancelled) return;
        const points = response.data?.history;
        if (Array.isArray(points) && points.length > 0) {
          setHistory(points);
        } else {
          setError('The backend returned no historical data for this stock.');
        }
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Error fetching history:', err);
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
  }, []);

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

      {loading && <p>Loading {TICKER} history...</p>}

      {error && !loading && <p style={errorStyle}>{error}</p>}

      {history && !error && (
        <div>
          <p style={captionStyle}>
            Stock: <strong>{TICKER}</strong> — {history.length} days ({PERIOD})
          </p>
          <div ref={chartContainerRef} style={chartStyle} />
        </div>
      )}
    </div>
  );
}

export default App;
