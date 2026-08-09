// Structured logging — one JSON object per line, so a hosted platform's log collector
// (Render/Fly/whatever DEPLOY-01 lands on) can parse fields instead of grepping strings.
//
// Deliberately minimal: no external logging library, just `console.*` (which Nitro
// already captures) with a fixed {timestamp, level, message, ...context} shape. `info`/
// `warn` go to stdout, `error` to stderr, mirroring `console`'s own split.

export type LogContext = Record<string, unknown>

function write(
  stream: 'log' | 'warn' | 'error',
  level: string,
  message: string,
  context?: LogContext,
) {
  console[stream](
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      message,
      ...context,
    }),
  )
}

export const logger = {
  info(message: string, context?: LogContext): void {
    write('log', 'info', message, context)
  },
  warn(message: string, context?: LogContext): void {
    write('warn', 'warn', message, context)
  },
  error(message: string, context?: LogContext): void {
    write('error', 'error', message, context)
  },
}

/**
 * Log a caught provider failure with a consistent `{provider, ...}` context, so every
 * best-effort `catch` across `src/server/providers/*` reports failures the same shape
 * instead of swallowing them silently.
 */
export function logProviderError(provider: string, message: string, err: unknown): void {
  logger.error(message, {
    provider,
    error: err instanceof Error ? err.message : String(err),
  })
}
