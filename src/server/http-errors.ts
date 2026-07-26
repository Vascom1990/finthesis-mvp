// API error mapping — ports FastAPI's `HTTPException` (backend/main.py) for TanStack
// Start's file-based API routes (design.md decision #2).
//
// Routes throw `ApiError(status, detail)` for an expected failure (404, 422, 502, ...);
// `withApiErrors` wraps a route handler and turns a thrown `ApiError` into
// `Response.json({ detail }, { status })` — the same body shape FastAPI's
// `HTTPException` produces. Any other thrown error is an unexpected bug: it is logged
// and mapped to a generic 500 rather than leaking a stack trace, but per spec.md API-11
// every provider-backed code path is expected to degrade to a specific ApiError (404 /
// 422 / 502) or a 200-empty result before reaching this fallback.
import { logger } from './logger'

export class ApiError extends Error {
  readonly status: number
  readonly detail: string

  constructor(status: number, detail: string) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

/** Build a FastAPI-`HTTPException`-shaped JSON error response. */
export function errorResponse(status: number, detail: string): Response {
  return Response.json({ detail }, { status })
}

/**
 * Run a route handler, mapping a thrown `ApiError` to its status+detail response and
 * any other thrown error to a generic 500 (never an uncaught exception/crash).
 */
export async function withApiErrors(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof ApiError) return errorResponse(err.status, err.detail)
    logger.error('Unhandled route error', {
      error: err instanceof Error ? err.message : String(err),
    })
    return errorResponse(500, 'Internal server error')
  }
}
