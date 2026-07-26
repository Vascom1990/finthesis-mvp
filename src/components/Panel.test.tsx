import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Panel } from './Panel'

describe('Panel', () => {
  it('renders its children when there is nothing to report', () => {
    render(
      <Panel>
        <p>Panel body</p>
      </Panel>,
    )
    expect(screen.getByText('Panel body')).toBeInTheDocument()
  })

  it('shows the loading message instead of the children', () => {
    render(
      <Panel loading="Loading dividends…">
        <p>Panel body</p>
      </Panel>,
    )

    expect(screen.getByText('Loading dividends…')).toBeInTheDocument()
    expect(screen.queryByText('Panel body')).not.toBeInTheDocument()
  })

  it('renders the error as an alert, and it wins over loading', () => {
    // Panels pass `loading={loading && '…'}` and `error` together; a request that fails
    // can leave both truthy for a render, and the failure is the more useful of the two.
    render(
      <Panel loading="Loading dividends…" error="Could not connect to the backend.">
        <p>Panel body</p>
      </Panel>,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('Could not connect to the backend.')
    expect(screen.queryByText('Loading dividends…')).not.toBeInTheDocument()
    expect(screen.queryByText('Panel body')).not.toBeInTheDocument()
  })

  it('treats the false from `loading && "…"` as not loading', () => {
    render(
      <Panel loading={false} error={null}>
        <p>Panel body</p>
      </Panel>,
    )
    expect(screen.getByText('Panel body')).toBeInTheDocument()
  })
})
