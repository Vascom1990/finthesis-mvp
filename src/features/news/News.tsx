import { lazy, Suspense, useMemo, useState } from 'react'
import { Panel } from '@/components/Panel'
import SegmentedControl, { type SegmentedOption } from '@/components/SegmentedControl'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import NewsList from './NewsList'
import type { NewsQuery, NewsResponse } from './api'

// The filter block pulls in react-day-picker (and date-fns through it). It sits behind the
// collapsed "Browse" disclosure, so lazy-loading keeps that weight out of the initial
// bundle entirely — the same rule the Recharts panels follow (AD-017).
const NewsFilters = lazy(() => import('./NewsFilters'))

type PageSize = '5' | '10' | '15' | '20'

const PAGE_SIZES: readonly SegmentedOption<PageSize>[] = [
  { value: '5', label: '5' },
  { value: '10', label: '10' },
  { value: '15', label: '15' },
  { value: '20', label: '20' },
]

const DEFAULT_PAGE_SIZE: PageSize = '10'

interface NewsProps {
  news: NewsResponse | null
  loading: boolean
  error: string | null
  /** The applied browsing query; `{}` is the default cached feed. Owned by the dashboard. */
  query: NewsQuery
  onQueryChange: (query: NewsQuery) => void
}

// Company-news panel for the active symbol: a paginated list of headlines linking out to
// each article, with its source and relative age, plus optional date-range/count browsing
// behind a "Browse" disclosure. Renders its own loading, error and empty states. An empty
// feed is normal (quiet or unknown symbol), not an error.
//
// State is split the way the other panels split it: the query drives the fetch and so
// lives in the dashboard (as Filings' form filter does), while page size and the open/shut
// disclosure are display-only and stay here (as Statements' tabs do).
//
// Loading/error apply only to the RESULTS region (docs/bug-patterns.md #1): the header,
// Browse toggle and filter block stay mounted through a failed fetch so a bad custom-range
// query can be corrected or reset from the same controls that produced it. Nothing here
// unmounts the whole panel the way the old `if (loading || error) return …` early return
// did — that left a failed custom range stuck with no way back short of a reload.
function News({ news, loading, error, query, onQueryChange }: NewsProps) {
  const [pageSize, setPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE)
  const [browsing, setBrowsing] = useState(false)
  const items = useMemo(() => news?.news ?? [], [news])

  // Remounting the list is what resets paging to page 1 on a new symbol or query, while
  // the chosen page size — a preference, not per-result-set state — survives up here.
  const queryKey = [news?.symbol ?? '', query.from ?? '', query.to ?? '', query.count ?? ''].join(
    '|',
  )

  return (
    <Panel>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">News</h2>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={browsing}
          onClick={() => setBrowsing((open) => !open)}
        >
          Browse
        </Button>
      </div>

      {browsing && (
        <Suspense fallback={<p className="mb-3 text-sm text-muted-foreground">Loading filters…</p>}>
          <NewsFilters query={query} onApply={onQueryChange} onReset={() => onQueryChange({})} />
        </Suspense>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading news…</p>
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : !news ? null : news.unavailable ? (
        // Distinct from the empty-state message below (90-2): the provider failed, so
        // this is "we don't know" rather than "we checked and there's nothing".
        <p className="text-sm text-muted-foreground">News is temporarily unavailable.</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No recent news for this symbol.</p>
      ) : (
        <>
          <SegmentedControl
            options={PAGE_SIZES}
            value={pageSize}
            onSelect={setPageSize}
            ariaLabel="Items per page"
          />
          <NewsList key={queryKey} items={items} pageSize={Number(pageSize)} />
        </>
      )}
    </Panel>
  )
}

export default News
