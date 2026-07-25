// Shared best-effort fetch scaffold used by the provider clients: bounded by a timeout,
// never throws — a transport/parse failure returns `null` (the providers' shared contract).

export const HTTP_TIMEOUT_MS = 15_000

export async function fetchJson(
  url: string,
  init: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<unknown | null> {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), init.timeoutMs ?? HTTP_TIMEOUT_MS)
    try {
      const response = await fetch(url, { headers: init.headers, signal: controller.signal })
      if (!response.ok) return null
      return await response.json()
    } finally {
      clearTimeout(timeout)
    }
  } catch {
    return null
  }
}
