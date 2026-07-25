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
