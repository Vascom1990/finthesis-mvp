// The single owner of what lands under `payloadType: 'price'` in the normalized store.
//
// Three callers write that row — the cache-aside read path in
// `src/routes/api/price/$ticker.ts`, the `POST /api/price/{ticker}/snapshot` endpoint,
// and the `ingestYfinancePrices` batch job. They must agree on the payload shape:
// the read path rehydrates the row through `PriceResponseSchema`, so a row written in
// any other shape fails `safeParse` and is silently unusable — it neither serves a fresh
// hit nor survives as the stale-cache fallback on a provider failure. Routing every
// writer through `writePricePayload` is what keeps those three in step.
import { PriceResponseSchema } from './schemas'
import { writePayload, type CachedPayload, type StoreDb } from './store'

export const PRICE_PAYLOAD_TYPE = 'price'
export const PRICE_SOURCE = 'yfinance'

/**
 * Upsert `symbol`'s latest price in the shape the price route reads back.
 *
 * `symbol` is expected to be already normalized (`normalizeTicker`), matching the key
 * the read path looks the row up by.
 */
export function writePricePayload(
  db: StoreDb,
  symbol: string,
  price: number,
): Promise<CachedPayload> {
  return writePayload(db, {
    symbol,
    source: PRICE_SOURCE,
    payloadType: PRICE_PAYLOAD_TYPE,
    data: PriceResponseSchema.parse({ ticker: symbol, price }),
  })
}
