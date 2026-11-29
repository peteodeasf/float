import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ParentProgressSection from './ParentProgressSection'

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  qc.setQueryData(['accommodations', 'plan1'], [{
    id: 'a1', name: 'Lies down with them at bedtime', treatment_plan_id: 'plan1', trigger_situation_id: null,
    parent_user_id: null, description: null, distress_min: 7, distress_max: 7, display_order: 0, accommodator: 'parent', created_at: '2026-09-01T00:00:00Z',
  }])
  qc.setQueryData(['accommodation-checkins', 'plan1'], [
    { id: 'k1', accommodation_id: 'a1', accommodation_name: 'Lies down with them at bedtime', parent_email: 'p@example.com', week_start: '2026-09-07', answer: 'gave_in', updated_at: null },
  ])
  render(<QueryClientProvider client={qc}><ParentProgressSection planId="plan1" /></QueryClientProvider>)
}

describe("the parent's progress, on the Progress tab", () => {
  it("shows the parent's weekly answers", () => {
    open()
    expect(screen.getByText('Weekly check-ins')).toBeInTheDocument()
    expect(screen.queryByText(/experiments/)).not.toBeInTheDocument()
    expect(screen.getByText('Gave in')).toBeInTheDocument()
    expect(screen.getByText('Week of Sep 7')).toBeInTheDocument()
    // One parent answering, so who answered is not shown.
    expect(screen.queryByText(/p@example.com/)).not.toBeInTheDocument()
  })
})
