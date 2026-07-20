import { useEffect, useRef, useState } from 'react';
import { createChart } from 'lightweight-charts';
import axios from 'axios';

// Backend base URL comes from the Vite env var VITE_API_URL (see frontend/.env.example).
// Falls back to the local dev backend so the app still runs without a .env file.
const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

function App() {
  const chartContainerRef = useRef();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    axios.get(`${API_URL}/api/price/AAPL`)
      .then(response => {
        if (response.data && !response.data.error) {
          setData(response.data);
        } else {
          setError(response.data.error || "Unknown backend error");
        }
      })
      .catch(err => {
        console.error("Connection error:", err);
        setError("Could not connect to the backend.");
      });
  }, []);

  useEffect(() => {
    if (!data || !chartContainerRef.current) return;

    const chart = createChart(chartContainerRef.current, {
      width: 600,
      height: 400,
      layout: { backgroundColor: '#131722', textColor: '#d1d4dc' },
      grid: { vertLines: { color: '#2b2b43' }, horzLines: { color: '#2b2b43' } },
    });

    const lineSeries = chart.addAreaSeries({
      lineColor: '#2962FF',
      topColor: '#2962FF',
      bottomColor: 'rgba(41, 98, 255, 0.28)',
    });

    const today = new Date().toISOString().split('T')[0];

    lineSeries.setData([
      { time: today, value: data.price }
    ]);

    chart.timeScale().fitContent();

    return () => chart.remove();
  }, [data]);

  return (
    <div style={{
      backgroundColor: '#1c2030',
      color: 'white',
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: 'sans-serif'
    }}>
      <h1>Finthesis MVP 📈</h1>

      {error && <p style={{ color: '#ff4a4a' }}>{error}</p>}

      {data ? (
        <div>
          <p style={{ textAlign: 'center', fontSize: '18px' }}>
            Stock: <strong>{data.ticker}</strong> — Price: <strong>${data.price.toFixed(2)}</strong>
          </p>
          <div ref={chartContainerRef} />
        </div>
      ) : (
        !error && <p>Loading data from the backend and Neon...</p>
      )}
    </div>
  );
}

export default App;