import axios from 'axios';
import { API_URL } from '@/lib/http';

/** A single cash dividend. Mirrors `main.DividendEvent` in the backend. */
export interface DividendEvent {
  /** ex-dividend date (ISO YYYY-MM-DD) */
  ex_date: string;
  /** cash amount per share, in the security's native currency */
  amount: number;
}

/** Mirrors `main.DividendsResponse`. `dividends` is oldest-first; empty is normal. */
export interface DividendsResponse {
  symbol: string;
  dividends: DividendEvent[];
}

/** Fetches the dividend history for a symbol. */
export async function getDividends(symbol: string): Promise<DividendsResponse> {
  const { data } = await axios.get<DividendsResponse>(`${API_URL}/api/dividends/${symbol}`);
  return data;
}
