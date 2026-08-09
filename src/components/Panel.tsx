import type { ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { cn } from '@/lib/utils'

interface PanelProps {
  /** Optional, so a panel in its loading or error state can omit content entirely. */
  children?: ReactNode
  className?: string
  /** Message shown instead of `children` while the panel's data is in flight. */
  loading?: string | false
  /** Backend/network error shown instead of `children`. Takes precedence over loading. */
  error?: string | null
}

/**
 * Shared framing for the stacked info panels (Overview, Statements, Dividends, Filings),
 * so their width, padding and spacing can't drift as new panels are added.
 *
 * It also owns the loading and error states, so every panel announces failures the same
 * way instead of re-implementing the `loading -> error -> content` sequence:
 *
 *   <Panel loading={loading && 'Loading dividends…'} error={error}>…</Panel>
 */
export function Panel({ children, className, loading, error }: PanelProps) {
  const body = error ? (
    <Alert variant="destructive">
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  ) : loading ? (
    <p className="text-sm text-muted-foreground">{loading}</p>
  ) : (
    children
  )

  return (
    // mx-auto: in -Home.tsx's `columns-2` panel layout, panels are block children of a
    // full-width column container rather than direct children of the page's centering
    // flexbox, so they no longer auto-center themselves — this replaces that. Harmless
    // wherever a panel already fills its container (e.g. each column at the lg breakpoint).
    // break-inside-avoid keeps a panel from being sliced across columns there too;
    // harmless outside that context (single-column flow ignores it).
    <Card
      className={cn(
        'mx-auto mb-4 w-full max-w-panel break-inside-avoid gap-4 py-4 text-left',
        className,
      )}
    >
      <CardContent className="px-4">{body}</CardContent>
    </Card>
  )
}
