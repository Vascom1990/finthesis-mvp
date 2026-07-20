import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from './App'

// Mock the data layer so mounting the app doesn't hit the network.
// getHistory stays pending, keeping the app in its initial (loading) render.
vi.mock('./api', () => ({
  getHistory: () => new Promise(() => {}),
  searchSymbols: () => Promise.resolve([]),
  NoDataError: class NoDataError extends Error {},
  toErrorMessage: () => 'error',
}))

describe('App', () => {
  it('renders the title and the ticker search input', () => {
    render(<App />)

    expect(screen.getByRole('heading', { name: /finthesis mvp/i })).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toBeInTheDocument()
  })
})
