/**
 * Shared HTTP plumbing. Everything here is endpoint-agnostic — the endpoints
 * themselves live with the feature that owns them, in `features/<name>/api.ts`.
 */

// Same-origin: the API is served by this same TanStack Start app under /api/... (no
// CORS, no separate backend base URL to configure — design.md decision #5).
export const API_URL = '';

/**
 * Thrown when a request succeeds but carries nothing usable. Its message is already
 * user-facing, so `toErrorMessage` passes it through verbatim.
 */
export class NoDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NoDataError';
  }
}

/**
 * The backend reports failures as `{ detail: "..." }` (FastAPI's HTTPException shape).
 *
 * Duck-typed rather than `axios.isAxiosError` on purpose: what matters is that the
 * payload carries a message, not which library threw it. That also keeps tests free to
 * reject with a plain object instead of constructing a real AxiosError.
 */
function hasErrorDetail(err: unknown): err is { response: { data: { detail: string } } } {
  if (typeof err !== 'object' || err === null) return false;
  const { response } = err as { response?: unknown };
  if (typeof response !== 'object' || response === null) return false;
  const { data } = response as { data?: unknown };
  if (typeof data !== 'object' || data === null) return false;
  return typeof (data as { detail?: unknown }).detail === 'string';
}

/** Maps any rejected API call to a message that can be shown to the user. */
export function toErrorMessage(err: unknown): string {
  if (err instanceof NoDataError) return err.message;
  if (hasErrorDetail(err)) return err.response.data.detail;
  return 'Could not connect to the backend.';
}
