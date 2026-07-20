import { useEffect, useRef } from 'react';
import { createChart } from 'lightweight-charts';
import { COLORS } from './theme';

const chartStyle = { width: '100%', maxWidth: '600px', height: '400px' };

// Renders an area chart of the given history points and owns the chart lifecycle.
function PriceChart({ history }) {
  const chartContainerRef = useRef(null);

  useEffect(() => {
    if (!history || !chartContainerRef.current) return;

    const chart = createChart(chartContainerRef.current, {
      autoSize: true,
      layout: { backgroundColor: COLORS.surface, textColor: COLORS.text },
      grid: { vertLines: { color: COLORS.border }, horzLines: { color: COLORS.border } },
    });

    const lineSeries = chart.addAreaSeries({
      lineColor: COLORS.accent,
      topColor: COLORS.accent,
      bottomColor: COLORS.accentFill,
    });

    lineSeries.setData(history);
    chart.timeScale().fitContent();

    return () => chart.remove();
  }, [history]);

  return <div ref={chartContainerRef} style={chartStyle} />;
}

export default PriceChart;
