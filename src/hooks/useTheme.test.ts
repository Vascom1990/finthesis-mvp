import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useTheme } from './useTheme'

const STORAGE_KEY = 'finthesis-theme'

// jsdom doesn't implement matchMedia; stub it so each test controls the "OS preference"
// the hook falls back to when nothing is stored yet.
function stubMatchMedia(prefersDark: boolean) {
  const listeners = new Set<() => void>()
  window.matchMedia = vi.fn().mockReturnValue({
    matches: prefersDark,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  })
  return { fire: () => listeners.forEach((listener) => listener()) }
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.classList.remove('dark')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useTheme', () => {
  it('reads the theme already applied to <html> by the anti-flash script', () => {
    stubMatchMedia(false)
    document.documentElement.classList.add('dark')

    const { result } = renderHook(() => useTheme())

    expect(result.current.theme).toBe('dark')
  })

  it('toggling flips the theme, updates the DOM class, and persists it', () => {
    stubMatchMedia(false)
    const { result } = renderHook(() => useTheme())
    expect(result.current.theme).toBe('light')

    act(() => result.current.toggleTheme())

    expect(result.current.theme).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('dark')

    act(() => result.current.toggleTheme())

    expect(result.current.theme).toBe('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('light')
  })

  it('follows a system preference change only until the user picks a theme explicitly', () => {
    const { fire } = stubMatchMedia(false)
    const { result } = renderHook(() => useTheme())
    expect(result.current.theme).toBe('light')

    act(() => {
      window.matchMedia = vi.fn().mockReturnValue({ matches: true })
      fire()
    })
    expect(result.current.theme).toBe('dark')

    // An explicit choice now overrides any further system-preference changes.
    act(() => result.current.toggleTheme())
    expect(result.current.theme).toBe('light')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('light')
  })
})
