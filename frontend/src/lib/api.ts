import axios from 'axios';
import type {
  DividendsResponse,
  FilingsResponse,
  HistoryPoint,
  Overview,
  Period,
  StatementsResponse,
  SymbolSuggestion,
} from './types';

// Backend base URL comes from the Vite env var VITE_API_URL (see frontend/.env.example).
// Falls back to the local dev backend so the app still runs without a .env file.
const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

// Thrown when the request succeeds but the backend has no usable history for the ticker.
export class NoDataError extends Error {
  constructor() {
    super('The backend returned no historical data for this stock.');
    this.name = 'NoDataError';
  }
}

// Fetches the price history for a ticker over the given period.
// Resolves to the array of points, or rejects (NoDataError / axios error).
export async function getHistory(ticker: string, period: Period): Promise<HistoryPoint[]> {
  const { data } = await axios.get<{ history?: HistoryPoint[] }>(
    `${API_URL}/api/history/${ticker}`,
    { params: { period } },
  );
  const points = data?.history;
  if (!Array.isArray(points) || points.length === 0) {
    throw new NoDataError();
  }
  return points;
}

// Maps a rejected getHistory error to a user-facing message.
export function toErrorMessage(err: unknown): string {
  if (err instanceof NoDataError) return err.message;
  // Prefer the backend's error detail (e.g. unknown ticker) when available. Duck-typed
  // rather than axios.isAxiosError so anything carrying a response body still surfaces
  // its message — the shape is what matters here, not which library threw it.
  const detail = (err as { response?: { data?: { detail?: unknown } } } | null | undefined)
    ?.response?.data?.detail;
  return typeof detail === 'string' ? detail : 'Could not connect to the backend.';
}

// Fetches ticker/company suggestions for an autocomplete query.
// Resolves to an array of { symbol, name, exchange, type } (possibly empty).
// Pass an AbortSignal to cancel a stale in-flight request.
export async function searchSymbols(
  query: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<SymbolSuggestion[]> {
  const q = query.trim();
  if (!q) return [];
  const { data } = await axios.get<SymbolSuggestion[]>(`${API_URL}/api/search`, {
    params: { q },
    signal,
  });
  return Array.isArray(data) ? data : [];
}

// Fetches the normalized quote + company profile for a symbol.
// Resolves to the overview object, or rejects (e.g. 404 for an unknown symbol).
export async function getOverview(symbol: string): Promise<Overview> {
  const { data } = await axios.get<Overview>(`${API_URL}/api/overview/${symbol}`);
  return data;
}

// Fetches normalized financial statements (income / balance / cash-flow) for a symbol.
// Resolves to the statements object, or rejects — e.g. a 404 whose detail explains that
// only US-listed symbols are supported (surfaced to the user via toErrorMessage).
export async function getStatements(symbol: string): Promise<StatementsResponse> {
  const { data } = await axios.get<StatementsResponse>(`${API_URL}/api/statements/${symbol}`);
  return data;
}

// Fetches the dividend history for a symbol.
// Resolves to { symbol, dividends: [{ ex_date, amount }] } (dividends possibly empty
// for a company that pays none), or rejects on a network/backend error.
export async function getDividends(symbol: string): Promise<DividendsResponse> {
  const { data } = await axios.get<DividendsResponse>(`${API_URL}/api/dividends/${symbol}`);
  return data;
}

// Fetches a symbol's recent SEC filings.
// Resolves to { symbol, cik, filings: [{ form, filed_date, url }] }, or rejects — e.g. a
// 404 whose detail explains that only US-listed symbols are supported.
export async function getFilings(symbol: string): Promise<FilingsResponse> {
  const { data } = await axios.get<FilingsResponse>(`${API_URL}/api/filings/${symbol}`);
  return data;
}
