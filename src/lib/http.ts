/**
 * Shared HTTP plumbing. Everything here is endpoint-agnostic — the endpoints
 * themselves live with the feature that owns them, in `features/<name>/api.ts`.
 */

// Same-origin: the API is served by this same TanStack Start app under /api/... (no
// CORS, no separate backend base URL to configure — design.md decision #5).
export const API_URL = ''

/**
 * Thrown when a request succeeds but carries nothing usable. Its message is already
 * user-facing, so `toErrorMessage` passes it through verbatim.
 */
export class NoDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NoDataError'
  }
}

/** Thrown for a non-2xx response; `detail` is the backend's `{ detail: "..." }` message. */
export class ApiRequestError extends Error {
  status: number
  detail: string

  constructor(status: number, detail: string) {
    super(detail)
    this.name = 'ApiRequestError'
    this.status = status
    this.detail = detail
  }
}

function buildUrl(path: string, params?: Record<string, string | undefined>): string {
  if (!params) return `${API_URL}${path}`
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) query.set(key, value)
  }
  const qs = query.toString()
  return qs ? `${API_URL}${path}?${qs}` : `${API_URL}${path}`
}

/** GETs `path` as JSON. Rejects with `ApiRequestError` on a non-2xx response. */
export async function getJson<T>(
  path: string,
  options: { params?: Record<string, string | undefined>; signal?: AbortSignal } = {},
): Promise<T> {
  const response = await fetch(buildUrl(path, options.params), { signal: options.signal })
  if (!response.ok) {
    let detail = response.statusText
    try {
      const body: unknown = await response.json()
      if (
        typeof body === 'object' &&
        body !== null &&
        typeof (body as { detail?: unknown }).detail === 'string'
      ) {
        detail = (body as { detail: string }).detail
      }
    } catch {
      // Non-JSON error body: fall back to statusText.
    }
    throw new ApiRequestError(response.status, detail)
  }
  return response.json() as Promise<T>
}

/** Maps any rejected API call to a message that can be shown to the user. */
export function toErrorMessage(err: unknown): string {
  if (err instanceof NoDataError) return err.message
  if (err instanceof ApiRequestError) return err.detail
  return 'Could not connect to the backend.'
}
