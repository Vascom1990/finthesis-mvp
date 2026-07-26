// Shared best-effort fetch scaffold used by the provider clients: bounded by a timeout,
// never throws — a transport/parse failure returns `null` (the providers' shared contract).

export const HTTP_TIMEOUT_MS = 15_000

/**
 * `fetch` bounded by `timeoutMs`: returns the `Response` on a 2xx, or `null` on a
 * non-2xx, transport failure, or timeout. Never throws — the one choke point every
 * provider's "bounded, never-throws fetch" call composes on top of (JSON body via
 * `fetchJson`, streaming text via `secEdgar.ts`'s `httpGetText`).
 */
export async function fetchWithTimeout(
  url: string,
  init: { headers?: Record<string, string> } = {},
  timeoutMs: number = HTTP_TIMEOUT_MS,
): Promise<Response | null> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { headers: init.headers, signal: controller.signal })
      return response.ok ? response : null
    } finally {
      clearTimeout(timeout)
    }
  } catch {
    return null
  }
}

export async function fetchJson(
  url: string,
  init: { headers?: Record<string, string> } = {},
): Promise<unknown | null> {
  const response = await fetchWithTimeout(url, init)
  if (response === null) return null
  try {
    return await response.json()
  } catch {
    return null
  }
}

export interface FetchWithStatusResult {
  /** The HTTP status code, or `null` when no response exists (transport failure/timeout). */
  status: number | null
  response: Response | null
}

/**
 * `fetch` bounded by `timeoutMs`, preserving the HTTP status code (including non-2xx)
 * so a caller can distinguish e.g. a `429` from a `500` — unlike `fetchWithTimeout`,
 * which collapses every non-2xx to `null`. Never throws: a transport failure or timeout
 * yields `{ status: null, response: null }`. Used by callers that need that distinction
 * (currently only `finnhub.ts`'s 429 detection); other callers keep using
 * `fetchWithTimeout`/`fetchJson` unchanged.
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
  if (response === null) return { status, data: null }
  if (!response.ok) return { status, data: null }
  try {
    return { status, data: await response.json() }
  } catch {
    return { status, data: null }
  }
}
