import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Panel } from '@/components/Panel'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { isNarrative } from './useFilingSentiments'
import type { SentimentEntry, SentimentMap } from './useFilingSentiments'
import type { FilingsResponse } from './api'

// Sentiment above/below this magnitude reads as positive/negative; nearer zero is neutral.
const SENTIMENT_THRESHOLD = 0.05

// Server-side form filter options. `value` is the `forms` query the backend expects
// (empty = all forms); selecting one drives a refetch, so it reaches report forms across
// the whole recent window rather than just whatever's in the newest handful.
const FORM_FILTERS = [
  { value: '', label: 'All filings' },
  { value: '10-K,10-Q,8-K', label: 'Key reports' },
  { value: '10-K', label: '10-K (annual)' },
  { value: '10-Q', label: '10-Q (quarterly)' },
  { value: '8-K', label: '8-K (events)' },
]

// A native <select> rather than the shadcn/Radix one: it's a single-purpose filter, and
// the native control gets platform pickers on mobile and full keyboard support for free.
const selectClasses = cn(
  'rounded-md border border-input bg-background px-2 py-1 text-sm',
  'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
)

// Renders one filing's sentiment cell from its map entry (undefined = not scored yet).
function SentimentCell({ form, entry }: { form: string; entry?: SentimentEntry }) {
  // Non-narrative forms (ownership forms, exhibits) and not-yet-scored filings show a dash;
  // "…" is reserved for a filing actively being scored so it doesn't imply false progress.
  if (!isNarrative(form) || !entry) return <span className="text-muted-foreground">—</span>
  if (entry.status === 'loading') return <span className="text-muted-foreground">…</span>
  if (entry.status === 'error') return <span className="text-muted-foreground">n/a</span>

  const { score, positive, negative, uncertainty } = entry.data
  // Degrade one cell rather than crashing the table if a row's payload is malformed
  // (Number.isFinite also rejects NaN/Infinity, not just non-numbers).
  if (!Number.isFinite(score)) return <span className="text-muted-foreground">n/a</span>

  const label =
    score >= SENTIMENT_THRESHOLD
      ? 'Positive'
      : score <= -SENTIMENT_THRESHOLD
        ? 'Negative'
        : 'Neutral'
  const tone =
    score >= SENTIMENT_THRESHOLD
      ? 'text-up'
      : score <= -SENTIMENT_THRESHOLD
        ? 'text-down'
        : 'text-muted-foreground'
  // Colon-count form avoids singular/plural agreement (e.g. "1 uncertainty words").
  const detail = `${label} ${score.toFixed(2)} — positive: ${positive}, negative: ${negative}, uncertainty: ${uncertainty}`
  return (
    <span className={cn('whitespace-nowrap', tone)} title={detail} aria-label={detail}>
      {label} {score.toFixed(2)}
    </span>
  )
}

interface FilingsProps {
  filings: FilingsResponse | null
  loading: boolean
  error: string | null
  /** Active ticker, so a symbol switch never shows the previous symbol's stale filings
   * (see the `displayFilings` comment below) — only a form-filter refetch should. */
  symbol?: string
  /** Selected server-side form filter (`forms` query; '' = all forms), owned by App. */
  formFilter?: string
  onFormFilterChange?: (forms: string) => void
  /** Per-filing sentiment, owned by App (useFilingSentiments); this panel stays presentational. */
  sentiments?: SentimentMap
  onScoreAll?: () => void
  scoringAll?: boolean
  remainingCount?: number
}

// Recent SEC filings panel for the active symbol. The form selector drives a server-side
// filter (a refetch), so selecting a report type reliably surfaces those filings from the
// whole recent window — not just the newest handful, which for active filers is dominated
// by Form 4s. Sentiment data and the filter value are owned by App; this stays
// presentational. Renders its own loading, error and empty states (the error carries the
// backend's friendly message for unsupported non-US symbols).
function Filings({
  filings,
  loading,
  error,
  symbol,
  formFilter = '',
  onFormFilterChange,
  sentiments = {},
  onScoreAll,
  scoringAll = false,
  remainingCount = 0,
}: FilingsProps) {
  // useFilings reports `filings: null` the instant a refetch starts (symbol or form-filter
  // change), so rendering it directly would collapse the table down to a one-line loading
  // message on every filter change — a jarring height drop that (worse, in the masonry
  // panel layout) reflows every panel after it. Keep the last response around and keep
  // rendering it (dimmed) while a refetch is in flight, but only when it's still the same
  // symbol — a symbol switch must never flash the previous ticker's filings, so that case
  // falls through to the plain loading message below same as before.
  const [lastFilings, setLastFilings] = useState(filings)
  useEffect(() => {
    if (filings) setLastFilings(filings)
  }, [filings])
  const staleIsSameSymbol = !symbol || lastFilings?.symbol === symbol
  const displayFilings = filings ?? (staleIsSameSymbol ? lastFilings : null)
  const isRevalidating = loading && !!displayFilings

  // Held in a memo so the render path shares one stable array (a fresh `[]` fallback each
  // render would churn the memo dependency). The backend has already applied the filter,
  // so the rows are rendered as-is — no client-side filtering.
  const items = useMemo(() => displayFilings?.filings ?? [], [displayFilings])

  // A hard error hides the controls entirely; return early so it renders like the sibling
  // panels (an Alert, no heading).
  if (error) return <Panel error={error} />
  // Nothing loaded and nothing in flight: render nothing rather than an empty framed panel.
  if (!loading && !displayFilings) return null

  // Past the guards, we're either loading or holding filings — so the controls (and their
  // form selector) always render, staying visible while a filter change refetches.
  const canScoreAll = remainingCount > 0 && !scoringAll

  let body: ReactNode
  if (loading && !displayFilings) {
    body = <p className="text-sm text-muted-foreground">Loading filings…</p>
  } else if (items.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        {formFilter
          ? 'No filings of this type in the recent window.'
          : 'No recent filings for this symbol.'}
      </p>
    )
  } else {
    body = (
      <div
        className={cn('max-h-65 overflow-y-auto', isRevalidating && 'opacity-50')}
        aria-busy={isRevalidating}
      >
        <Table>
          <TableCaption className="sr-only">Recent SEC filings</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead className="font-normal text-muted-foreground">Form</TableHead>
              <TableHead className="font-normal text-muted-foreground">Filed</TableHead>
              <TableHead className="font-normal text-muted-foreground">Sentiment</TableHead>
              <TableHead className="font-normal text-muted-foreground">Document</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((filing, i) => (
              <TableRow key={`${filing.url}-${i}`}>
                <TableCell className="whitespace-nowrap">{filing.form}</TableCell>
                <TableCell className="whitespace-nowrap">{filing.filed_date}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <SentimentCell form={filing.form} entry={sentiments[filing.accession]} />
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <a
                    className="text-primary hover:underline"
                    href={filing.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`View ${filing.form} filed ${filing.filed_date} (opens in a new tab)`}
                  >
                    View ↗
                  </a>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="mt-2.5 px-0.5 text-xs leading-relaxed text-muted-foreground">
          Sentiment is a Loughran–McDonald score from −1 (negative) to +1 (positive); near 0 is
          neutral. It counts positive vs. negative words in the filing text — hover a badge for the
          word counts.
        </p>
      </div>
    )
  }

  return (
    <Panel>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">SEC filings</h2>
        <div className="flex flex-wrap items-center gap-3">
          <span role="status" aria-live="polite" className="sr-only">
            {scoringAll ? 'Scoring filing sentiment…' : ''}
          </span>
          {onScoreAll && (remainingCount > 0 || scoringAll) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onScoreAll}
              disabled={!canScoreAll}
            >
              {scoringAll ? 'Scoring…' : `Score all (${remainingCount})`}
            </Button>
          )}
          <label className="text-sm text-muted-foreground">
            Form:{' '}
            <select
              className={selectClasses}
              value={formFilter}
              onChange={(e) => onFormFilterChange?.(e.target.value)}
              aria-label="Filter by form type"
            >
              {FORM_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {body}
    </Panel>
  )
}

export default Filings
