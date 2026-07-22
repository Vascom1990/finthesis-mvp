import axios from 'axios';
import { API_URL } from '@/lib/http';

/** An autocomplete match. Mirrors `main.SymbolSuggestion` in the backend. */
export interface SymbolSuggestion {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

/**
 * Fetches ticker/company suggestions for an autocomplete query.
 * Pass an AbortSignal to cancel a stale in-flight request.
 */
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
