import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import NewsList from './NewsList'
import { getNews } from './api'
import type { NewsItem } from './api'

vi.mock('./api', async (importActual) => ({
  ...(await importActual()),
  getNews: vi.fn(),
}))

function items(count: number): NewsItem[] {
  return Array.from({ length: count }, (_, i) => ({
    headline: `Headline ${i}`,
    source: 'Reuters',
    url: `https://news/${i}`,
    datetime: '2026-08-19T12:00:00Z',
  }))
}

function headlines() {
  return screen.getAllByRole('link').map((link) => link.textContent)
}

function next() {
  return screen.getByRole('button', { name: 'Next' })
}

function previous() {
  return screen.getByRole('button', { name: 'Previous' })
}

describe('NewsList — paging (NEWS-15)', () => {
  it('shows only the first page worth of items', () => {
    render(<NewsList items={items(23)} pageSize={10} />)

    expect(headlines()).toHaveLength(10)
    expect(headlines()[0]).toBe('Headline 0')
    expect(screen.getByRole('status')).toHaveTextContent('Page 1 of 3')
  })

  it('advances to the next page', () => {
    render(<NewsList items={items(23)} pageSize={10} />)

    fireEvent.click(next())

    expect(headlines()[0]).toBe('Headline 10')
    expect(screen.getByRole('status')).toHaveTextContent('Page 2 of 3')
  })

  it('shows the remainder on the last page', () => {
    render(<NewsList items={items(23)} pageSize={10} />)

    fireEvent.click(next())
    fireEvent.click(next())

    expect(headlines()).toHaveLength(3)
    expect(headlines()[0]).toBe('Headline 20')
  })

  it('goes back with Previous', () => {
    render(<NewsList items={items(23)} pageSize={10} />)

    fireEvent.click(next())
    fireEvent.click(previous())

    expect(screen.getByRole('status')).toHaveTextContent('Page 1 of 3')
  })

  it('disables Previous on the first page and Next on the last', () => {
    render(<NewsList items={items(15)} pageSize={10} />)

    expect(previous()).toBeDisabled()
    expect(next()).not.toBeDisabled()

    fireEvent.click(next())

    expect(previous()).not.toBeDisabled()
    expect(next()).toBeDisabled()
  })

  it('honours each page size', () => {
    const { rerender } = render(<NewsList items={items(20)} pageSize={5} />)
    expect(headlines()).toHaveLength(5)
    expect(screen.getByRole('status')).toHaveTextContent('Page 1 of 4')

    rerender(<NewsList items={items(20)} pageSize={15} />)
    expect(headlines()).toHaveLength(15)
    expect(screen.getByRole('status')).toHaveTextContent('Page 1 of 2')
  })

  it('clamps the current page when a larger page size removes it', () => {
    const { rerender } = render(<NewsList items={items(20)} pageSize={5} />)

    fireEvent.click(next())
    fireEvent.click(next())
    fireEvent.click(next())
    expect(screen.getByRole('status')).toHaveTextContent('Page 4 of 4')

    // Page 4 no longer exists at 15 per page — the view must land on the last page, not
    // on a blank one.
    rerender(<NewsList items={items(20)} pageSize={15} />)

    expect(screen.getByRole('status')).toHaveTextContent('Page 2 of 2')
    expect(headlines()).toHaveLength(5)
  })

  it('makes no network call when turning a page', () => {
    render(<NewsList items={items(23)} pageSize={10} />)

    fireEvent.click(next())
    fireEvent.click(next())

    // The whole set arrives in one provider call; paging must stay free.
    expect(getNews).not.toHaveBeenCalled()
  })
})

describe('NewsList — fewer results than asked for (NEWS-16)', () => {
  it('shows what exists without padding or paging controls', () => {
    // A count of 50 that only found 3 articles is a normal result, not an error.
    render(<NewsList items={items(3)} pageSize={10} />)

    expect(headlines()).toHaveLength(3)
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
  })

  it('renders nothing but stays stable with an empty set', () => {
    render(<NewsList items={[]} pageSize={10} />)

    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })
})

describe('NewsList — item rendering', () => {
  it('links each headline out to the article in a new tab', () => {
    render(<NewsList items={items(1)} pageSize={10} />)

    const link = screen.getByRole('link')
    expect(link).toHaveAttribute('href', 'https://news/0')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('shows the source alongside a relative time', () => {
    render(<NewsList items={items(1)} pageSize={10} />)

    expect(screen.getByText(/Reuters ·/)).toBeInTheDocument()
  })
})
