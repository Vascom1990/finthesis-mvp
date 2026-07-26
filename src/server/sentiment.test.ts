// Ported from backend/tests/test_sentiment.py (uses the bundled word lists copied
// verbatim by tasks.md T7 — CORE-03).
import { describe, expect, it } from 'vitest'
import { scoreText } from './sentiment'

describe('scoreText (ports test_sentiment.py)', () => {
  it('counts positive/negative hits and computes net polarity', () => {
    // "able" and "abundant" are LM-positive; "abandon" is LM-negative.
    const result = scoreText('Able and abundant, not abandon!')

    expect(result.positive).toBe(2)
    expect(result.negative).toBe(1)
    expect(result.score).toBeCloseTo((2 - 1) / 3, 3)
  })

  it('is case- and punctuation-insensitive', () => {
    const lower = scoreText('able abundant abandon')
    const upper = scoreText('ABLE, ABUNDANT. (ABANDON)')

    expect([upper.positive, upper.negative]).toEqual([lower.positive, lower.negative])
    expect([upper.positive, upper.negative]).toEqual([2, 1])
  })

  it('is neutral (0.0, no divide-by-zero) when there are no sentiment words', () => {
    const result = scoreText('the quick brown fox jumps over the lazy dog')

    expect(result.positive).toBe(0)
    expect(result.negative).toBe(0)
    expect(result.score).toBe(0.0)
    expect(result.totalWords).toBe(9)
  })

  it('scores -1.0 when every hit is negative', () => {
    const result = scoreText('abandon abandoned abandonment')

    expect(result.positive).toBe(0)
    expect(result.negative).toBe(3)
    expect(result.score).toBe(-1.0)
  })
})
