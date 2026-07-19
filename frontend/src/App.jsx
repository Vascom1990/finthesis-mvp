import { useEffect, useRef, useState } from 'react';
import { createChart } from 'lightweight-charts';
import axios from 'axios';

// Backend base URL comes from the Vite env var VITE_API_URL (see frontend/.env.example).
// Falls back to the local dev backend so the app still runs without a .env file.
const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

function App() {
  const chartContainerRef = useRef();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);

  useEffect(() => {
    axios.get(`${API_URL}/api/price/AAPL`)
      .then(response => {
        if (response.data && !response.data.erro) {
          setDados(response.data);
        } else {
          setErro(response.data.erro || "Erro desconhecido no backend");
        }
      })
      .catch(err => {
        console.error("Erro na ligação:", err);
        setErro("Não foi possível ligar ao backend.");
      });
  }, []);

  useEffect(() => {
    if (!dados || !chartContainerRef.current) return;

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

    const hoje = new Date().toISOString().split('T')[0];

    lineSeries.setData([
      { time: hoje, value: dados.preco }
    ]);

    chart.timeScale().fitContent();

    return () => chart.remove();
  }, [dados]);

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

      {erro && <p style={{ color: '#ff4a4a' }}>{erro}</p>}

      {dados ? (
        <div>
          <p style={{ textAlign: 'center', fontSize: '18px' }}>
            Ação: <strong>{dados.ticker}</strong> — Preço: <strong>${dados.preco.toFixed(2)}</strong>
          </p>
          <div ref={chartContainerRef} />
        </div>
      ) : (
        !erro && <p>A carregar dados do backend e do Neon...</p>
      )}
    </div>
  );
}

export default App;