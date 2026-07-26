import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { zocker } from 'zocker'
import { NewsResponseSchema } from '@/server/schemas'
import News from './News'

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

describe('News', () => {
  it('shows a loading state', () => {
    render(<News news={null} loading error={null} />)
    expect(screen.getByText(/loading news/i)).toBeInTheDocument()
  })

  it('shows the backend error', () => {
    render(<News news={null} loading={false} error="Could not connect to the backend." />)
    expect(screen.getByText(/could not connect to the backend/i)).toBeInTheDocument()
  })

  it('shows an empty message when there is no news', () => {
    render(<News news={{ symbol: 'AAPL', news: [] }} loading={false} error={null} />)
    expect(screen.getByText(/no recent news for this symbol/i)).toBeInTheDocument()
  })

  it('lists each item as a headline link with source and relative time', () => {
    render(<News news={sample} loading={false} error={null} />)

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
    render(<News news={sample} loading={false} error={null} />)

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
    }

    render(<News news={news} loading={false} error={null} />)

    expect(
      screen.getByRole('link', { name: /AAPL beats quarterly earnings estimates/ }),
    ).toBeInTheDocument()
  })
})
