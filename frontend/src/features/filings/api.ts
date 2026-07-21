import axios from 'axios';
import { API_URL } from '@/lib/http';

/** A single SEC filing. Mirrors `main.FilingItem` in the backend. */
export interface FilingItem {
  /** form type, e.g. "10-K", "10-Q", "8-K" */
  form: string;
  /** filing date (ISO YYYY-MM-DD) */
  filed_date: string;
  /** link to the primary document, or the filing index folder if absent */
  url: string;
}

/** Mirrors `main.FilingsResponse`. `filings` is most-recent first. */
export interface FilingsResponse {
  symbol: string;
  cik: string;
  filings: FilingItem[];
}

/**
 * Fetches a symbol's recent SEC filings. Rejects with a 404 whose detail explains that
 * only US-listed symbols are supported.
 */
export async function getFilings(symbol: string): Promise<FilingsResponse> {
  const { data } = await axios.get<FilingsResponse>(`${API_URL}/api/filings/${symbol}`);
  return data;
}
