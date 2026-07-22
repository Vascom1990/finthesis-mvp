// Turns an ISO 8601 timestamp into a compact relative-time label for the news feed:
// "just now" (<1m), "Nm ago" (<1h), "Nh ago" (<24h), "Nd ago" (<30d), else an absolute
// date (YYYY-MM-DD). `now` is injectable so the buckets are testable without mocking the
// clock. Unparseable input degrades to the raw string rather than rendering "NaN".

const MINUTE = 60; // seconds
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;

export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const ms = then.getTime();
  if (Number.isNaN(ms)) return iso; // unparseable → show the raw value, never "NaN"

  const diffSec = Math.floor((now.getTime() - ms) / 1000);

  if (diffSec < MINUTE) return 'just now'; // includes small negative skew (future timestamps)
  if (diffSec < HOUR) return `${Math.floor(diffSec / MINUTE)}m ago`;
  if (diffSec < DAY) return `${Math.floor(diffSec / HOUR)}h ago`;
  if (diffSec < MONTH) return `${Math.floor(diffSec / DAY)}d ago`;
  return then.toISOString().slice(0, 10);
}
