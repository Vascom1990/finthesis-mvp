import type { HistoryPoint } from './api';

export interface CandleGeometry {
  /** Pixel top of the candle body. */
  top: number;
  /** Pixel height of the candle body, floored at 1 so a doji stays visible. */
  height: number;
  rising: boolean;
}

/**
 * Maps a candle's open/close onto the pixel box Recharts allocated for its [low, high]
 * range. This is the whole trick behind drawing candles on a Bar: Recharts sizes the bar
 * to the range, and the shape interpolates the two inner prices into that box.
 *
 * Lives apart from the chart component so it can be unit-tested directly — jsdom reports
 * every element as 0x0, so the resulting SVG geometry can't be asserted on there.
 */
export function candleGeometry(
  box: { y: number; height: number },
  candle: Pick<HistoryPoint, 'open' | 'high' | 'low' | 'close'>,
): CandleGeometry {
  const { open, high, low, close } = candle;
  const span = high - low;
  // A flat candle (high === low) has no span to interpolate over — pin it to the top
  // rather than dividing by zero.
  const toY = (price: number) =>
    span === 0 ? box.y : box.y + ((high - price) * box.height) / span;

  const openY = toY(open);
  const closeY = toY(close);

  return {
    top: Math.min(openY, closeY),
    height: Math.max(Math.abs(closeY - openY), 1),
    rising: close >= open,
  };
}
