import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { zocker } from 'zocker'
import { NewsResponseSchema } from '@/server/schemas'
import News from './News'
import type { NewsResponse } from './api'

// Both dates are far in the past relative to any real test clock, so formatRelativeTime
// resolves them to their absolute YYYY-MM-DD form — deterministic regardless of "now".
const sample = {
  symbol: 'AAPL',
  news: [
    {
      headline: 'Apple unveils thing',
      source: 'Reuters',
      url: 'https://news/a',
      datetime: '2024-08-02T12:00:00Z',
    },
    {
      headline: 'Apple hires someone',
      source: 'Bloomberg',
      url: 'https://news/b',
      datetime: '2024-07-15T09:00:00Z',
    },
  ],
}

type NewsProps = React.ComponentProps<typeof News>

function renderNews(props: Partial<NewsProps> = {}) {
  const onQueryChange = vi.fn()
  const result = render(
    <News
      news={null}
      loading={false}
      error={null}
      query={{}}
      onQueryChange={onQueryChange}
      {...props}
    />,
  )
  return { ...result, onQueryChange }
}

// The filter block is lazy-loaded, and the first import in the process is slow enough
// under full-suite concurrency to blow the default 1s wait. Give the disclosure its own
// generous timeout rather than preloading in a hook, which just moves the timeout.
// Also used as the per-test timeout: vitest's 5s global testTimeout would otherwise cut
// the test short before any findBy timeout could matter.
const LAZY_TIMEOUT = 20_000

async function openBrowse() {
  fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
  return screen.findByLabelText('Count', {}, { timeout: LAZY_TIMEOUT })
}

function manyItems(count: number) {
  return {
    symbol: 'AAPL',
    news: Array.from({ length: count }, (_, i) => ({
      headline: `Headline ${i}`,
      source: 'Reuters',
      url: `https://news/${i}`,
      datetime: '2024-08-02T12:00:00Z',
    })),
  } satisfies NewsResponse
}

describe('News', () => {
  it('shows a loading state', () => {
    renderNews({ loading: true })
    expect(screen.getByText(/loading news/i)).toBeInTheDocument()
  })

  it('shows the backend error', () => {
    renderNews({ error: 'Could not connect to the backend.' })
    expect(screen.getByText(/could not connect to the backend/i)).toBeInTheDocument()
  })

  it('shows an empty message when there is no news', () => {
    renderNews({ news: { symbol: 'AAPL', news: [] } })
    expect(screen.getByText(/no recent news for this symbol/i)).toBeInTheDocument()
  })

  it('shows an unavailable message instead of the empty message when the provider failed (90-2)', () => {
    renderNews({ news: { symbol: 'AAPL', news: [], unavailable: true } })
    expect(screen.getByText(/news is temporarily unavailable/i)).toBeInTheDocument()
    expect(screen.queryByText(/no recent news for this symbol/i)).not.toBeInTheDocument()
  })

  it('lists each item as a headline link with source and relative time', () => {
    renderNews({ news: sample })

    const links = screen.getAllByRole('link', { name: /apple/i })
    expect(links).toHaveLength(2)
    expect(links[0]).toHaveAttribute('href', 'https://news/a')
    expect(links[0]).toHaveAttribute('target', '_blank')
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer')
    // Source + relative time (absolute date for these old timestamps) in one meta line.
    expect(screen.getByText('Reuters · 2024-08-02')).toBeInTheDocument()
    expect(screen.getByText('Bloomberg · 2024-07-15')).toBeInTheDocument()
  })

  it('preserves the newest-first order it is given', () => {
    renderNews({ news: sample })

    const links = screen.getAllByRole('link', { name: /apple/i })
    expect(links[0]).toHaveTextContent('Apple unveils thing')
    expect(links[1]).toHaveTextContent('Apple hires someone')
  })
})

describe('News data formatting (schema-derived)', () => {
  it('renders a pinned headline from a schema-valid news payload', () => {
    const news = {
      ...zocker(NewsResponseSchema).generate(),
      news: [
        {
          headline: 'AAPL beats quarterly earnings estimates',
          source: 'Finnhub',
          url: 'https://news/c',
          datetime: '2024-08-02T12:00:00Z',
        },
      ],
      // This test is asserting on the item list, not the unavailable state (90-2) — pin
      // it false so a random `true` from the generator doesn't make the list unreachable.
      unavailable: false,
    }

    renderNews({ news })

    expect(
      screen.getByRole('link', { name: /AAPL beats quarterly earnings estimates/ }),
    ).toBeInTheDocument()
  })
})

describe('News — browsing shell (#79)', () => {
  it(
    'keeps the filter block collapsed until Browse is pressed',
    async () => {
      renderNews({ news: manyItems(3) })

      const browse = screen.getByRole('button', { name: 'Browse' })
      expect(browse).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByLabelText('Count')).not.toBeInTheDocument()

      fireEvent.click(browse)

      expect(browse).toHaveAttribute('aria-expanded', 'true')
      // Lazily loaded, so it arrives a tick later.
      await expect(
        screen.findByLabelText('Count', {}, { timeout: LAZY_TIMEOUT }),
      ).resolves.toBeInTheDocument()
    },
    LAZY_TIMEOUT,
  )

  it(
    'passes an applied query up to the dashboard',
    async () => {
      const { onQueryChange } = renderNews({ news: manyItems(3) })

      await openBrowse()
      fireEvent.change(screen.getByLabelText('Count'), { target: { value: '25' } })
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

      expect(onQueryChange).toHaveBeenCalledWith({ from: undefined, to: undefined, count: 25 })
    },
    LAZY_TIMEOUT,
  )

  it(
    'clears back to the default feed on Reset',
    async () => {
      const { onQueryChange } = renderNews({ news: manyItems(3), query: { count: 25 } })

      await openBrowse()
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }))

      expect(onQueryChange).toHaveBeenCalledWith({})
    },
    LAZY_TIMEOUT,
  )
})

describe('News — load-failure isolation (90-1)', () => {
  it('keeps the header, Browse toggle and filters mounted when a custom-range fetch fails', async () => {
    const { rerender, onQueryChange } = renderNews({
      news: sample,
      query: { from: '2020-01-01', to: '2020-01-31' },
    })

    await openBrowse()

    // Simulate the custom-range fetch failing: the dashboard passes down an error while
    // the browsing query (and thus the Browse disclosure) is still active.
    rerender(
      <News
        news={null}
        loading={false}
        error="Could not connect to the backend."
        query={{ from: '2020-01-01', to: '2020-01-31' }}
        onQueryChange={onQueryChange}
      />,
    )

    expect(screen.getByRole('heading', { name: 'News' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Browse' })).toBeInTheDocument()
    expect(screen.getByLabelText('Count')).toBeInTheDocument()
    expect(screen.getByText(/could not connect to the backend/i)).toBeInTheDocument()
  })
})

describe('News — page size (NEWS-15)', () => {
  it('shows 10 items per page by default', () => {
    renderNews({ news: manyItems(23) })

    expect(screen.getAllByRole('link')).toHaveLength(10)
    expect(screen.getByRole('button', { name: '10' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('re-pages when a different size is chosen', () => {
    renderNews({ news: manyItems(23) })

    fireEvent.click(screen.getByRole('button', { name: '5' }))

    expect(screen.getAllByRole('link')).toHaveLength(5)
    expect(screen.getByRole('status')).toHaveTextContent('Page 1 of 5')
  })

  it('keeps the chosen page size across a query change but restarts at page 1', () => {
    const { rerender, onQueryChange } = renderNews({ news: manyItems(23) })

    fireEvent.click(screen.getByRole('button', { name: '5' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('status')).toHaveTextContent('Page 2 of 5')

    rerender(
      <News
        news={manyItems(23)}
        loading={false}
        error={null}
        query={{ count: 23 }}
        onQueryChange={onQueryChange}
      />,
    )

    // Page size is a preference and survives; the page number belongs to the old result
    // set and must not.
    expect(screen.getAllByRole('link')).toHaveLength(5)
    expect(screen.getByRole('status')).toHaveTextContent('Page 1 of 5')
  })

  it('restarts at page 1 when the symbol changes', () => {
    const { rerender, onQueryChange } = renderNews({ news: manyItems(23) })

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('status')).toHaveTextContent('Page 2 of 3')

    rerender(
      <News
        news={{ ...manyItems(23), symbol: 'MSFT' }}
        loading={false}
        error={null}
        query={{}}
        onQueryChange={onQueryChange}
      />,
    )

    expect(screen.getByRole('status')).toHaveTextContent('Page 1 of 3')
  })

  it('offers exactly the 5 / 10 / 15 / 20 presets', () => {
    renderNews({ news: manyItems(23) })

    const group = screen.getByRole('group', { name: 'Items per page' })
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['5', '10', '15', '20'])
  })
})
