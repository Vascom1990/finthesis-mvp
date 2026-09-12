import { useCallback, useEffect, useState } from 'react'
import { toErrorMessage } from '@/lib/http'
import { addWatchlist, getWatchlist, removeWatchlist } from './api'

export interface Watchlist {
  symbols: string[]
  loading: boolean
  /**
   * Set only when the initial GET fails — a caller that gates a full-panel error render
   * on this (and only this) leaves the list/add-form mounted when a later mutation fails
   * (see docs/bug-patterns.md #1).
   */
  loadError: string | null
  /** True once the initial GET has settled — drives Home's default-ticker resolver (AC11). */
  loaded: boolean
  add: (symbol: string) => Promise<void>
  remove: (symbol: string) => Promise<void>
}

/**
 * Loads the shared watchlist once on mount and exposes add/remove.
 *
 * Bespoke rather than `useResource` because of the mutations: both set `symbols` straight
 * from the mutation response, so the list never refetches. A failed mutation only rejects
 * (it never touches `loadError`), so the caller renders the failure inline — e.g. the
 * sidebar's own `addError` state — while the list and controls stay mounted and usable.
 */
export function useWatchlist(): Watchlist {
  const [symbols, setSymbols] = useState<string[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false

    getWatchlist()
      .then((response) => {
        if (cancelled) return
        setSymbols(response.symbols)
        setLoadError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.error('Error loading the watchlist:', err)
        setLoadError(toErrorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const mutate = useCallback(async (action: () => Promise<{ symbols: string[] }>) => {
    // Deliberately does not touch `loadError` on failure: a rejected add/remove rejects
    // this promise so the caller can show the message inline, without taking over the
    // whole panel the way a failed initial load does.
    const response = await action()
    setSymbols(response.symbols)
  }, [])

  const add = useCallback(async (symbol: string) => mutate(() => addWatchlist(symbol)), [mutate])

  const remove = useCallback(
    async (symbol: string) => mutate(() => removeWatchlist(symbol)),
    [mutate],
  )

  return { symbols, loading: !loaded, loadError, loaded, add, remove }
}
