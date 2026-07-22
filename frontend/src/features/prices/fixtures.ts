import type { HistoryPoint } from './api';

/**
 * Builds a HistoryPoint for tests. Only `time` and the close usually matter, so the
 * remaining legs are derived into a plausible candle around the close — overridable
 * when a test cares about a specific shape (a doji, a down day, a flat bar).
 */
export function makeCandle(
  time: string,
  close: number,
  overrides: Partial<HistoryPoint> = {},
): HistoryPoint {
  return {
    time,
    value: close,
    open: close - 1,
    high: close + 2,
    low: close - 2,
    close,
    volume: 1_000_000,
    ...overrides,
  };
}
