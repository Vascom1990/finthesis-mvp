import axios from 'axios';
import { API_URL, NoDataError } from '@/lib/http';

/** Chart ranges accepted by the history endpoint. Mirrors `main.Period` in the backend. */
export const PERIODS = ['1D', '1W', '1M', '6M', '1Y', 'YTD', 'MAX'] as const;
export type Period = (typeof PERIODS)[number];

/** One point on the price chart. `time` is an ISO date, used as the x-axis category. */
export interface HistoryPoint {
  time: string;
  value: number;
}

/**
 * Fetches the price history for a ticker over the given period.
 * Rejects with NoDataError when the backend has no usable series for the symbol.
 */
export async function getHistory(ticker: string, period: Period): Promise<HistoryPoint[]> {
  const { data } = await axios.get<{ history?: HistoryPoint[] }>(
    `${API_URL}/api/history/${ticker}`,
    { params: { period } },
  );
  const points = data?.history;
  if (!Array.isArray(points) || points.length === 0) {
    throw new NoDataError('The backend returned no historical data for this stock.');
  }
  return points;
}
