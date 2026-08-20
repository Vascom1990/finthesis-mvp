import { describe, expect, it } from 'vitest'
import { ApiError } from './http-errors'
import {
  NEWS_COUNT_CAP,
  NEWS_DEFAULT_WINDOW_DAYS,
  NEWS_HISTORY_DAYS,
  parseNewsQuery,
} from './newsQuery'

// A fixed "today" so the window clamps are assertable; every expectation below is derived
// from it rather than from the real clock.
const NOW = new Date('2026-08-20T11:30:00Z')
const DAY_MS = 86_400_000

function isoDaysBefore(days: number): string {
  return new Date(Date.parse('2026-08-20T00:00:00Z') - days * DAY_MS).toISOString().slice(0, 10)
}

function parse(query: string) {
  return parseNewsQuery(new URLSearchParams(query), NOW)
}

function expect422(query: string): ApiError {
  try {
    parse(query)
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError)
    return err as ApiError
  }
  throw new Error(`expected '${query}' to be rejected`)
}

describe('parseNewsQuery — mode selection (NEWS-13)', () => {
  it('treats no params as the default cached feed', () => {
    expect(parse('')).toEqual({ mode: 'default' })
  })

  it('treats blank params as absent, not as a custom query', () => {
    // A stray `&count=` from a form submit must not silently switch off the cache.
    expect(parse('from=&to=&count=')).toEqual({ mode: 'default' })
  })

  it('switches to a custom query when a range is given', () => {
    expect(parse('from=2026-06-01&to=2026-06-30')).toEqual({
      mode: 'custom',
      from: '2026-06-01',
      to: '2026-06-30',
      count: NEWS_COUNT_CAP,
    })
  })

  it('switches to a custom query when only count is given, keeping the default window', () => {
    expect(parse('count=50')).toEqual({
      mode: 'custom',
      from: isoDaysBefore(NEWS_DEFAULT_WINDOW_DAYS),
      to: '2026-08-20',
      count: 50,
    })
  })
})

describe('parseNewsQuery — range validation (NEWS-12)', () => {
  it('rejects a range missing its `to`', () => {
    expect(expect422('from=2026-06-01').status).toBe(422)
    expect(expect422('from=2026-06-01').detail).toContain('together')
  })

  it('rejects a range missing its `from`', () => {
    expect(expect422('to=2026-06-30').status).toBe(422)
  })

  it('rejects a malformed date', () => {
    expect(expect422('from=06-01-2026&to=2026-06-30').detail).toContain('YYYY-MM-DD')
  })

  it('rejects a well-formed but non-existent calendar date', () => {
    expect(expect422('from=2026-02-30&to=2026-06-30').status).toBe(422)
  })

  it('rejects an inverted range', () => {
    const err = expect422('from=2026-06-30&to=2026-06-01')
    expect(err.status).toBe(422)
    expect(err.detail).toContain('must not be after')
  })

  it('accepts a single-day range', () => {
    expect(parse('from=2026-06-01&to=2026-06-01')).toMatchObject({
      from: '2026-06-01',
      to: '2026-06-01',
    })
  })
})

describe('parseNewsQuery — count rules (NEWS-14)', () => {
  it('clamps a count above the cap instead of rejecting it', () => {
    expect(parse('count=5000')).toMatchObject({ count: NEWS_COUNT_CAP })
  })

  it('accepts a count exactly at the cap', () => {
    expect(parse(`count=${NEWS_COUNT_CAP}`)).toMatchObject({ count: NEWS_COUNT_CAP })
  })

  it('accepts a count of 1', () => {
    expect(parse('count=1')).toMatchObject({ count: 1 })
  })

  it('rejects a count below 1', () => {
    expect(expect422('count=0').detail).toContain('positive integer')
  })

  it('rejects a negative count', () => {
    expect(expect422('count=-5').status).toBe(422)
  })

  it('rejects a non-integer count', () => {
    expect(expect422('count=1.5').status).toBe(422)
  })

  it('rejects a non-numeric count', () => {
    expect(expect422('count=twenty').status).toBe(422)
  })
})

describe('parseNewsQuery — history window clamping (NEWS-11)', () => {
  it("clamps a `from` older than the provider's history to the window edge", () => {
    expect(parse('from=2019-01-01&to=2026-06-30')).toMatchObject({
      from: isoDaysBefore(NEWS_HISTORY_DAYS),
      to: '2026-06-30',
    })
  })

  it('clamps a future `to` back to today', () => {
    expect(parse('from=2026-06-01&to=2099-01-01')).toMatchObject({
      from: '2026-06-01',
      to: '2026-08-20',
    })
  })

  it('collapses an entirely-future range onto today rather than inverting it', () => {
    // Clamping only `to` would leave from > to; both ends must be clamped.
    const result = parse('from=2099-01-01&to=2099-02-01')
    expect(result).toMatchObject({ from: '2026-08-20', to: '2026-08-20' })
  })

  it('collapses an entirely-prehistoric range onto the window edge', () => {
    const edge = isoDaysBefore(NEWS_HISTORY_DAYS)
    expect(parse('from=2001-01-01&to=2002-01-01')).toMatchObject({ from: edge, to: edge })
  })

  it('leaves a range inside the window untouched', () => {
    const edge = isoDaysBefore(NEWS_HISTORY_DAYS)
    expect(parse(`from=${edge}&to=2026-08-20`)).toMatchObject({ from: edge, to: '2026-08-20' })
  })

  it('ignores the time of day when deriving today, so the clamp is date-only', () => {
    const lateInTheDay = parseNewsQuery(
      new URLSearchParams('from=2026-06-01&to=2099-01-01'),
      new Date('2026-08-20T23:59:59Z'),
    )
    expect(lateInTheDay).toMatchObject({ to: '2026-08-20' })
  })
})
