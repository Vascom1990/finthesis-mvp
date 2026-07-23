import axios from 'axios';
import { API_URL } from '@/lib/http';

/** Quote + company profile. Mirrors `main.OverviewResponse` in the backend. */
export interface Overview {
  symbol: string;
  name: string | null;
  exchange: string | null;
  sector: string | null;
  currency: string | null;
  price: number;
  change: number | null;
  change_percent: number | null;
  day_low: number | null;
  day_high: number | null;
}

/** Fetches the normalized quote + profile for a symbol. Rejects 404 for unknown symbols. */
export async function getOverview(symbol: string): Promise<Overview> {
  const { data } = await axios.get<Overview>(`${API_URL}/api/overview/${symbol}`);
  return data;
}
