// Response schemas — ports backend/main.py's Pydantic response models.
//
// Field order and key names are the parity contract (spec.md "Parity definition";
// design.md decision #3): each zod object below declares its fields in the exact same
// order as the corresponding Pydantic model, so `Schema.parse(...)`'s output — and thus
// the JSON `Response.json(...)` serializes — matches `model_dump()`'s key order exactly.
// zod builds a parsed object by assigning each shape key in declaration order, so this
// holds regardless of the input object's own key order.
import { z } from 'zod'

export const PriceResponseSchema = z.object({
  ticker: z.string(),
  price: z.number(),
})
export type PriceResponse = z.infer<typeof PriceResponseSchema>

export const SnapshotResponseSchema = z.object({
  ticker: z.string(),
  price: z.number(),
  price_date: z.string(), // ISO YYYY-MM-DD — mirrors Pydantic's `date` JSON serialization
  status: z.string(),
})
export type SnapshotResponse = z.infer<typeof SnapshotResponseSchema>

export const HistoryPointSchema = z.object({
  time: z.string(),
  value: z.number(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number(),
})
export type HistoryPoint = z.infer<typeof HistoryPointSchema>

export const HistoryResponseSchema = z.object({
  ticker: z.string(),
  period: z.string(),
  history: z.array(HistoryPointSchema),
})
export type HistoryResponse = z.infer<typeof HistoryResponseSchema>

export const SymbolSuggestionSchema = z.object({
  symbol: z.string(),
  name: z.string(),
  exchange: z.string(),
  type: z.string(),
})
export type SymbolSuggestion = z.infer<typeof SymbolSuggestionSchema>

export const OverviewResponseSchema = z.object({
  symbol: z.string(),
  name: z.string().nullable(),
  exchange: z.string().nullable(),
  sector: z.string().nullable(),
  currency: z.string().nullable(),
  price: z.number(),
  change: z.number().nullable(),
  change_percent: z.number().nullable(),
  day_low: z.number().nullable(),
  day_high: z.number().nullable(),
})
export type OverviewResponse = z.infer<typeof OverviewResponseSchema>

export const DividendEventSchema = z.object({
  ex_date: z.string(), // ISO YYYY-MM-DD
  amount: z.number(),
})
export type DividendEvent = z.infer<typeof DividendEventSchema>

export const DividendsResponseSchema = z.object({
  symbol: z.string(),
  dividends: z.array(DividendEventSchema),
})
export type DividendsResponse = z.infer<typeof DividendsResponseSchema>

export const StatementLineItemSchema = z.object({
  label: z.string(),
  concept: z.string(),
  unit: z.string(),
  values: z.record(z.string(), z.number()),
})
export type StatementLineItem = z.infer<typeof StatementLineItemSchema>

export const StatementSectionSchema = z.object({
  periods: z.array(z.string()),
  line_items: z.array(StatementLineItemSchema),
})
export type StatementSectionResponse = z.infer<typeof StatementSectionSchema>

export const StatementTableSchema = z.object({
  annual: StatementSectionSchema,
  quarterly: StatementSectionSchema,
})
export type StatementTableResponse = z.infer<typeof StatementTableSchema>

export const StatementsResponseSchema = z.object({
  symbol: z.string(),
  cik: z.string(),
  income: StatementTableSchema,
  balance: StatementTableSchema,
  cash_flow: StatementTableSchema,
})
export type StatementsResponse = z.infer<typeof StatementsResponseSchema>

export const FilingItemSchema = z.object({
  form: z.string(),
  filed_date: z.string(), // ISO YYYY-MM-DD
  url: z.string(),
  accession: z.string(),
})
export type FilingItem = z.infer<typeof FilingItemSchema>

export const FilingsResponseSchema = z.object({
  symbol: z.string(),
  cik: z.string(),
  filings: z.array(FilingItemSchema),
})
export type FilingsResponse = z.infer<typeof FilingsResponseSchema>

export const SentimentResponseSchema = z.object({
  symbol: z.string(),
  accession: z.string(),
  form: z.string(),
  score: z.number(),
  positive: z.number(),
  negative: z.number(),
  uncertainty: z.number(),
  total_words: z.number(),
})
export type SentimentResponse = z.infer<typeof SentimentResponseSchema>

export const NewsItemSchema = z.object({
  headline: z.string(),
  source: z.string(),
  url: z.string(),
  datetime: z.string(), // ISO 8601 UTC, "Z" suffix — see `formatIsoUtcZ`
})
export type NewsItem = z.infer<typeof NewsItemSchema>

export const NewsResponseSchema = z.object({
  symbol: z.string(),
  news: z.array(NewsItemSchema),
  // True when the underlying provider call failed/returned null (90-2) — distinct from a
  // genuine empty result, so the frontend can tell "temporarily unavailable" apart from
  // "found nothing". `.default(false)` lets pre-existing cached rows (written before this
  // field existed) rehydrate as a normal successful-empty result instead of being treated
  // as a stale schema and refetched.
  unavailable: z.boolean().default(false),
  // The `from`/`to` actually used, after server-side clamping into the provider's history
  // window (90-3) — present only for a custom (date-range) query. A range that falls
  // entirely outside the supported window is clamped rather than rejected, so a bookmarked
  // link keeps working; these fields let the caller notice the clamp happened instead of
  // silently getting a different range than it asked for.
  effectiveFrom: z.string().optional(),
  effectiveTo: z.string().optional(),
})
export type NewsResponse = z.infer<typeof NewsResponseSchema>

export const WatchlistResponseSchema = z.object({
  symbols: z.array(z.string()),
})
export type WatchlistResponse = z.infer<typeof WatchlistResponseSchema>

/**
 * Format an aware UTC `Date` as ISO 8601 with a "Z" suffix (e.g. "2024-08-02T12:00:00Z"),
 * matching `main.py`'s `a.published.isoformat().replace("+00:00", "Z")` for the news
 * endpoint's `datetime` field.
 */
export function formatIsoUtcZ(date: Date): string {
  return date.toISOString().replace('.000Z', 'Z')
}
