import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from './App'

// Mock only the network calls so mounting the app doesn't hit the wire; the real
// NoDataError / toErrorMessage are kept via importActual so this can't drift.
// getHistory stays pending, keeping the app in its initial (loading) render.
vi.mock('./api', async importActual => ({
  ...(await importActual()),
  getHistory: () => new Promise(() => {}),
  searchSymbols: () => Promise.resolve([]),
  getOverview: () => new Promise(() => {}),
  getStatements: () => new Promise(() => {}),
  getDividends: () => new Promise(() => {}),
  getFilings: () => new Promise(() => {}),
  getFilingSentiment: () => new Promise(() => {}),
}))

describe('App', () => {
  it('renders the title and the ticker search input', () => {
    render(<App />)

    expect(screen.getByRole('heading', { name: /finthesis mvp/i })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/enter a ticker/i)).toBeInTheDocument()
  })
})
