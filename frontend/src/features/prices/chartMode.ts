/** How the price history is drawn. All modes share the same OHLC data. */
export const CHART_MODES = [
  { value: 'candles', label: 'Candles' },
  { value: 'area', label: 'Area' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'stacked', label: 'Stacked' },
] as const;

export type ChartMode = (typeof CHART_MODES)[number]['value'];

/** Whether a mode draws the closing-price area. */
export function showsArea(mode: ChartMode) {
  return mode === 'area' || mode === 'overlay' || mode === 'stacked';
}

/** Whether a mode draws OHLC candles. */
export function showsCandles(mode: ChartMode) {
  return mode === 'candles' || mode === 'overlay' || mode === 'stacked';
}
