import { useCallback, useEffect, useState } from 'react'
import { toErrorMessage } from '@/lib/http'
import { addWatchlist, getWatchlist, removeWatchlist } from './api'

export interface Watchlist {
  symbols: string[]
  loading: boolean
  error: string | null
  /** True once the initial GET has settled — drives Home's default-ticker resolver (AC11). */
  loaded: boolean
  add: (symbol: string) => Promise<void>
  remove: (symbol: string) => Promise<void>
}

/**
 * Loads the shared watchlist once on mount and exposes add/remove.
 *
 * Bespoke rather than `useResource` because of the mutations: both set `symbols` straight
 * from the mutation response, so the list never refetches. A failed mutation surfaces
 * `error` *and* rejects, so the caller can tell success from failure (the sidebar clears
 * its input only on success) without inspecting state that has not re-rendered yet.
 */
export function useWatchlist(): Watchlist {
  const [symbols, setSymbols] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false

    getWatchlist()
      .then((response) => {
        if (cancelled) return
        setSymbols(response.symbols)
        setError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.error('Error loading the watchlist:', err)
        setError(toErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const mutate = useCallback(async (action: () => Promise<{ symbols: string[] }>) => {
    try {
      const response = await action()
      setSymbols(response.symbols)
      setError(null)
    } catch (err: unknown) {
      setError(toErrorMessage(err))
      throw err
    }
  }, [])

  const add = useCallback(
    async (symbol: string) => mutate(() => addWatchlist(symbol)),
    [mutate],
  )

  const remove = useCallback(
    async (symbol: string) => mutate(() => removeWatchlist(symbol)),
    [mutate],
  )

  return { symbols, loading: !loaded, error, loaded, add, remove }
}
