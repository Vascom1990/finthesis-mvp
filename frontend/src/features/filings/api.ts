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
  /** EDGAR accession number (stable filing id, used to fetch sentiment) */
  accession: string;
}

/** Mirrors `main.SentimentResponse`: one filing's Loughran-McDonald score. */
export interface FilingSentiment {
  symbol: string;
  accession: string;
  form: string;
  /** (positive - negative) / (positive + negative), in [-1, 1]; 0 when neither occurs */
  score: number;
  positive: number;
  negative: number;
  uncertainty: number;
  total_words: number;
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

/**
 * Fetches self-computed Loughran-McDonald sentiment for one filing (by accession number).
 * Rejects when the filing text couldn't be retrieved or has no scorable document.
 */
export async function getFilingSentiment(
  symbol: string,
  accession: string,
): Promise<FilingSentiment> {
  const { data } = await axios.get<FilingSentiment>(
    `${API_URL}/api/filings/${symbol}/sentiment/${accession}`,
  );
  return data;
}
