import axios from 'axios';
import { API_URL } from '@/lib/http';

/** A single company-news item. Mirrors `main.NewsItem` in the backend. */
export interface NewsItem {
  /** article title */
  headline: string;
  /** publisher, e.g. "Reuters" */
  source: string;
  /** link to the original article */
  url: string;
  /** publication time, ISO 8601 UTC (e.g. "2024-08-02T12:00:00Z") */
  datetime: string;
}

/** Mirrors `main.NewsResponse`. `news` is newest-first; an empty list is a normal state. */
export interface NewsResponse {
  symbol: string;
  news: NewsItem[];
}

/**
 * Fetches a symbol's recent company news, newest-first. A quiet or unknown symbol resolves
 * to an empty `news` array — a normal, non-error result (the backend never 404s here).
 */
export async function getNews(symbol: string): Promise<NewsResponse> {
  const { data } = await axios.get<NewsResponse>(`${API_URL}/api/news/${symbol}`);
  return data;
}
