// Ported from backend/tests/test_providers.py (normalize_ticker).
import { describe, expect, it } from 'vitest'
import { normalizeTicker } from './index'

describe('normalizeTicker (ports test_providers.py)', () => {
  it('trims surrounding whitespace and uppercases', () => {
    expect(normalizeTicker('  aapl ')).toBe('AAPL')
  })

  it('leaves an already-normalized ticker unchanged', () => {
    expect(normalizeTicker('MSFT')).toBe('MSFT')
  })

  it('uppercases a lowercase ticker with no whitespace', () => {
    expect(normalizeTicker('goog')).toBe('GOOG')
  })

  it('normalizes a ticker containing a dot (e.g. a class share suffix)', () => {
    expect(normalizeTicker(' brk.b ')).toBe('BRK.B')
  })
})
