import { useMemo } from 'react';
import { Panel } from '@/components/Panel';
import { formatRelativeTime } from './relativeTime';
import type { NewsResponse } from './api';

interface NewsProps {
  news: NewsResponse | null;
  loading: boolean;
  error: string | null;
}

// Recent company-news panel for the active symbol: a scrollable list of headlines linking
// out to each article, with its source and relative age. Renders its own loading, error and
// empty states. An empty feed is normal (quiet or unknown symbol), not an error.
function News({ news, loading, error }: NewsProps) {
  const items = useMemo(() => news?.news ?? [], [news]);

  if (loading || error) return <Panel loading={loading && 'Loading news…'} error={error} />;
  if (!news) return null;

  return (
    <Panel>
      <h2 className="mb-3 text-base font-semibold">News</h2>

      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">No recent news for this symbol.</p>
      ) : (
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
          {items.map((item, i) => (
            <li key={`${item.url}-${i}`} className="py-2 first:pt-0 last:pb-0">
              <a
                className="text-primary text-sm font-medium hover:underline"
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${item.headline} (opens in a new tab)`}
              >
                {item.headline}
              </a>
              <div className="text-muted-foreground mt-0.5 text-xs">
                {[item.source, formatRelativeTime(item.datetime)].filter(Boolean).join(' · ')}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default News;
