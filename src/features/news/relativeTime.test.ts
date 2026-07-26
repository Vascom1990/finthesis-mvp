import { describe, it, expect } from 'vitest'
import { formatRelativeTime } from './relativeTime'

// A fixed "now" so the buckets are deterministic; each case is expressed as an offset back
// from it via new Date(now - ms).toISOString().
const now = new Date('2024-08-02T12:00:00Z')
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString()

const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

describe('formatRelativeTime', () => {
  it('shows "just now" under a minute', () => {
    expect(formatRelativeTime(ago(30 * SEC), now)).toBe('just now')
  })

  it('shows minutes under an hour', () => {
    expect(formatRelativeTime(ago(5 * MIN), now)).toBe('5m ago')
  })

  it('shows hours under a day', () => {
    expect(formatRelativeTime(ago(3 * HOUR), now)).toBe('3h ago')
  })

  it('shows days under 30 days', () => {
    expect(formatRelativeTime(ago(2 * DAY), now)).toBe('2d ago')
  })

  it('shows an absolute date (YYYY-MM-DD) past 30 days', () => {
    expect(formatRelativeTime(ago(40 * DAY), now)).toBe('2024-06-23')
  })

  it('treats a slightly future timestamp (clock skew) as "just now"', () => {
    expect(formatRelativeTime(new Date(now.getTime() + 30 * SEC).toISOString(), now)).toBe(
      'just now',
    )
  })

  it('degrades to the raw string for an unparseable datetime', () => {
    expect(formatRelativeTime('not-a-date', now)).toBe('not-a-date')
  })
})
