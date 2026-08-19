// Shared best-effort fetch scaffold used by the provider clients: bounded by a timeout,
// never throws — a transport/parse failure returns `null` (the providers' shared contract).
//
// `fetchWithStatus` is the single place the timeout/abort scaffold lives; the
// status-collapsing variants below are thin mappings over it, so timeout semantics are
// never maintained in two places.

export const HTTP_TIMEOUT_MS = 15_000

export interface FetchWithStatusResult {
  /** The HTTP status code, or `null` when no response exists (transport failure/timeout). */
  status: number | null
  response: Response | null
}

/**
 * `fetch` bounded by `timeoutMs`, preserving the HTTP status code (including non-2xx)
 * so a caller can distinguish e.g. a `429` from a `500`. Never throws: a transport
 * failure or timeout yields `{ status: null, response: null }`. Used directly by callers
 * that need that distinction (currently `finnhub.ts`'s 429 detection); the rest go
 * through `fetchWithTimeout`/`fetchJson`, which collapse every non-2xx to `null`.
 */
export async function fetchWithStatus(
  url: string,
  init: { headers?: Record<string, string> } = {},
  timeoutMs: number = HTTP_TIMEOUT_MS,
): Promise<FetchWithStatusResult> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { headers: init.headers, signal: controller.signal })
      return { status: response.status, response }
    } finally {
      clearTimeout(timeout)
    }
  } catch {
    return { status: null, response: null }
  }
}

/**
 * `fetch` bounded by `timeoutMs`: returns the `Response` on a 2xx, or `null` on a
 * non-2xx, transport failure, or timeout. Never throws — the choke point every provider's
 * "bounded, never-throws fetch" call composes on top of (JSON body via `fetchJson`,
 * streaming text via `secEdgar.ts`'s `httpGetText`).
 */
export async function fetchWithTimeout(
  url: string,
  init: { headers?: Record<string, string> } = {},
  timeoutMs: number = HTTP_TIMEOUT_MS,
): Promise<Response | null> {
  const { response } = await fetchWithStatus(url, init, timeoutMs)
  return response?.ok ? response : null
}

export interface FetchJsonWithStatusResult {
  status: number | null
  data: unknown | null
}

/** `fetchJson`, but preserving the HTTP status code alongside the parsed body. */
export async function fetchJsonWithStatus(
  url: string,
  init: { headers?: Record<string, string> } = {},
): Promise<FetchJsonWithStatusResult> {
  const { status, response } = await fetchWithStatus(url, init)
  if (response === null || !response.ok) return { status, data: null }
  try {
    return { status, data: await response.json() }
  } catch {
    return { status, data: null }
  }
}

/** Parsed JSON body on a 2xx, or `null` on any non-2xx/transport/parse failure. */
export async function fetchJson(
  url: string,
  init: { headers?: Record<string, string> } = {},
): Promise<unknown | null> {
  return (await fetchJsonWithStatus(url, init)).data
}
