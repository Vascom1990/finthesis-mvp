import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { formatRelativeTime } from './relativeTime'
import type { NewsItem } from './api'

interface NewsListProps {
  items: NewsItem[]
  pageSize: number
}

/**
 * One page of news items, with prev/next paging over the already-fetched set.
 *
 * Paging is purely client-side (NEWS-15): the whole result set arrives in a single
 * provider call, because Finnhub's `company-news` returns an entire date window at once
 * and cannot paginate. Turning a page therefore costs nothing.
 *
 * The rendered page is derived and clamped rather than corrected in an effect, so
 * shrinking the result set (or growing the page size) can never strand the view on an
 * empty page. The parent remounts this component when the query changes, which is what
 * resets paging to page 1 — see `News.tsx`'s `key`.
 */
function NewsList({ items, pageSize }: NewsListProps) {
  const [page, setPage] = useState(1)

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const start = (currentPage - 1) * pageSize
  const visible = items.slice(start, start + pageSize)

  return (
    <>
      <ul className="divide-y divide-border">
        {visible.map((item, i) => (
          <li key={`${item.url}-${start + i}`} className="py-2 first:pt-0 last:pb-0">
            <a
              className="text-sm font-medium text-primary hover:underline"
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${item.headline} (opens in a new tab)`}
            >
              {item.headline}
            </a>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {[item.source, formatRelativeTime(item.datetime)].filter(Boolean).join(' · ')}
            </div>
          </li>
        ))}
      </ul>

      {visible.length > 0 && (
        <nav className="mt-3 flex items-center justify-between" aria-label="News pages">
          {totalPages > 1 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={currentPage === 1}
              onClick={() => setPage(currentPage - 1)}
            >
              Previous
            </Button>
          )}
          <span className="text-xs text-muted-foreground" role="status">
            Page {currentPage} of {totalPages}
          </span>
          {totalPages > 1 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={currentPage === totalPages}
              onClick={() => setPage(currentPage + 1)}
            >
              Next
            </Button>
          )}
        </nav>
      )}
    </>
  )
}

export default NewsList
