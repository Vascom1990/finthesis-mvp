import { afterEach, describe, expect, it, vi } from 'vitest'
import { logger, logProviderError } from './logger'

describe('logger', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('writes info as a JSON line to stdout (console.log)', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    logger.info('server started', { port: 3000 })

    expect(spy).toHaveBeenCalledOnce()
    const parsed = JSON.parse(spy.mock.calls[0][0] as string)
    expect(parsed).toMatchObject({ level: 'info', message: 'server started', port: 3000 })
    expect(typeof parsed.timestamp).toBe('string')
  })

  it('writes warn as a JSON line to console.warn', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logger.warn('no price for AAPL')

    const parsed = JSON.parse(spy.mock.calls[0][0] as string)
    expect(parsed).toMatchObject({ level: 'warn', message: 'no price for AAPL' })
  })

  it('writes error as a JSON line to console.error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    logger.error('ingest failed', { symbol: 'AAPL' })

    const parsed = JSON.parse(spy.mock.calls[0][0] as string)
    expect(parsed).toMatchObject({ level: 'error', message: 'ingest failed', symbol: 'AAPL' })
  })
})

describe('logProviderError', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('logs the provider name and the error message as structured context', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    logProviderError('yahooFinance', 'fetchLatestPrice failed', new Error('timeout'))

    const parsed = JSON.parse(spy.mock.calls[0][0] as string)
    expect(parsed).toMatchObject({
      level: 'error',
      message: 'fetchLatestPrice failed',
      provider: 'yahooFinance',
      error: 'timeout',
    })
  })

  it('stringifies a non-Error throw value', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    logProviderError('finnhub', 'fetchCompanyNews failed', 'rate limited')

    const parsed = JSON.parse(spy.mock.calls[0][0] as string)
    expect(parsed.error).toBe('rate limited')
  })
})
