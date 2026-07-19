import { useEffect, useRef, useState } from 'react';
import { createChart } from 'lightweight-charts';
import axios from 'axios';

// Backend base URL comes from the Vite env var VITE_API_URL (see frontend/.env.example).
// Falls back to the local dev backend so the app still runs without a .env file.
const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

// Hard-coded for now; a ticker search input is a separate task.
const TICKER = 'AAPL';
const PERIOD = '1mo';

function App() {
  const chartContainerRef = useRef();
  const [historico, setHistorico] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(null);

  useEffect(() => {
    let cancelado = false;

    axios.get(`${API_URL}/api/history/${TICKER}`, { params: { period: PERIOD } })
      .then(response => {
        if (cancelado) return;
        const pontos = response.data?.history;
        if (Array.isArray(pontos) && pontos.length > 0) {
          setHistorico(pontos);
        } else {
          setErro('O backend não devolveu dados históricos para esta ação.');
        }
      })
      .catch(err => {
        if (cancelado) return;
        console.error('Erro ao obter o histórico:', err);
        // Prefer the backend's error detail (e.g. unknown ticker) when available.
        const detalhe = err.response?.data?.detail;
        setErro(detalhe || 'Não foi possível ligar ao backend.');
      })
      .finally(() => {
        if (!cancelado) setCarregando(false);
      });

    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    if (!historico || !chartContainerRef.current) return;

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

    lineSeries.setData(historico);
    chart.timeScale().fitContent();

    return () => chart.remove();
  }, [historico]);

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

      {carregando && <p>A carregar o histórico de {TICKER}...</p>}

      {erro && !carregando && <p style={{ color: '#ff4a4a' }}>{erro}</p>}

      {historico && !erro && (
        <div>
          <p style={{ textAlign: 'center', fontSize: '18px' }}>
            Ação: <strong>{TICKER}</strong> — {historico.length} dias ({PERIOD})
          </p>
          <div ref={chartContainerRef} />
        </div>
      )}
    </div>
  );
}

export default App;
