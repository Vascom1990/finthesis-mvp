import { useCallback, useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'finthesis-theme'

function systemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

// Reads the theme the same way the inline anti-flash script in __root.tsx does, so the
// class it finds already on <html> (set before hydration) is what this hook reports —
// no mismatch, no extra re-render to "correct" it.
function currentTheme(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  localStorage.setItem(STORAGE_KEY, theme)
}

/**
 * Persisted light/dark theme, toggled on `<html>` via the `.dark` class that
 * `src/index.css` reads. Falls back to the OS preference until the user picks one
 * explicitly; from then on the stored choice wins even if the OS preference changes.
 */
export function useTheme() {
  // Always starts at 'dark' (matching the server's only possible guess) rather than
  // reading currentTheme() immediately: `document` already exists client-side during
  // hydration too, so reading the *actual* (possibly 'light') class right away made the
  // client's first render disagree with the server-rendered HTML — a hydration mismatch
  // whenever the resolved theme wasn't 'dark'. Correcting in an effect below runs only
  // after hydration completes, so it's a one-time client-only update, not a mismatch.
  const [theme, setTheme] = useState<Theme>('dark')

  useEffect(() => {
    setTheme(currentTheme())
  }, [])

  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY)) return

    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      const next = systemTheme()
      applyTheme(next)
      setTheme(next)
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === 'dark' ? 'light' : 'dark'
      applyTheme(next)
      return next
    })
  }, [])

  return { theme, toggleTheme }
}
