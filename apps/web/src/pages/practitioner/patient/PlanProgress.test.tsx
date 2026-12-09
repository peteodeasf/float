// The Progress tab's plan view, simplified with Peter on 2026-12-09: one round icon per scheduled day,
// blank when nothing was scheduled, and a day's scores only when that day is clicked.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { PlannedExperiment } from '../../../api/treatment'

const item = (o: object) => ({ text: null, note: null, reward_for: null, done: false, done_by: null, done_at: null, ...o })
const plan = {
  id: 'p1', patient_id: 'c1', session_number: 1, starts_on: '2026-01-05', ends_on: '2026-01-08', state: 'closed', done_count: 0,
  items: [
    item({ id: 'i1', kind: 'exposure', label: 'Mom leaves the room', rung_name: 'Mom leaves the room', avoidance_behavior_id: 'r1' }),
    item({ id: 'i2', kind: 'accommodation', label: 'Answering every text', answers: [{ by: 'parent', email: 'rachel@example.com', name: 'Rachel Carter', answer: 'mostly', answered_at: null }] }),
    item({ id: 'i3', kind: 'reward', label: 'Pick the Friday movie' }),
  ],
}
vi.mock('../../../api/action_plans', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/action_plans')>()),
  getActionPlans: async () => [plan],
}))

import { PlanProgress } from './PlanProgress'

const exp = (o: object) => ({
  avoidance_behavior_id: 'r1', created_at: '2026-01-01T00:00:00Z', completed_date: null, scheduled_date: null, too_hard_at: null,
  too_hard_reason: null, bip_before: null, bip_after: null, distress_thermometer_expected: null, distress_thermometer_actual: null,
  feared_outcome_occurred: null, what_learned: null, ...o,
}) as unknown as PlannedExperiment
const experiments = [
  exp({ id: 'e1', status: 'completed', completed_date: '2026-01-05T17:00:00', bip_before: 85, bip_after: 60,
    distress_thermometer_expected: 8, distress_thermometer_actual: 6, feared_outcome_occurred: false, what_learned: 'Mom came back.' }),
  exp({ id: 'e2', status: 'too_hard', too_hard_at: '2026-01-06T17:00:00', too_hard_reason: 'It felt like forever.' }),
  exp({ id: 'e3', status: 'planned', scheduled_date: '2026-01-07T19:00:00' }),
]

const show = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PlanProgress patientId="c1" experiments={experiments} />
    </QueryClientProvider>,
  )
  await screen.findByText('Mom leaves the room')
}

describe('the exposure grid', () => {
  it('shows one icon per scheduled day and nothing on a day with nothing scheduled', async () => {
    await show()
    const row = screen.getByText('Mom leaves the room').closest('tr')!
    expect(within(row).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual([
      'Mon, Jan 5: done', 'Tue, Jan 6: too hard', 'Wed, Jan 7: not done',
    ])
    expect(screen.queryByText('Progress over time')).toBeNull()
  })

  it('shows no scores or reasons until a day is clicked, then only that day', async () => {
    await show()
    expect(screen.queryByText(/Belief in the prediction/)).toBeNull()
    expect(screen.queryByText(/It felt like forever/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Mon, Jan 5: done' }))
    const day = screen.getByRole('region', { name: 'Mon, Jan 5 details' })
    expect(day).toHaveTextContent('Fear Level: expected 8, felt 6')
    expect(day).toHaveTextContent('Belief in the prediction: 85% before, 60% after')
    expect(day).toHaveTextContent('Feared outcome happened: No')
    expect(day).toHaveTextContent('What I learned: “Mom came back.”')

    fireEvent.click(screen.getByRole('button', { name: 'Tue, Jan 6: too hard' }))
    expect(screen.queryByRole('region', { name: 'Mon, Jan 5 details' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Tue, Jan 6 details' })).toHaveTextContent('Too hard. “It felt like forever.”')

    fireEvent.click(screen.getByRole('button', { name: 'Tue, Jan 6: too hard' }))
    expect(screen.queryByRole('region')).toBeNull()
  })
})

describe('below the grid', () => {
  it("names the parent and says how often they held the line, with no email", async () => {
    await show()
    expect(screen.getByText(/Rachel held the line/)).toHaveTextContent('Rachel held the line most of the time')
    expect(screen.queryByText(/rachel@example\.com/)).toBeNull()
  })

  it('leaves out tools and strategies when the plan has none', async () => {
    await show()
    expect(screen.queryByText(/tools and strategies/i)).toBeNull()
    expect(screen.getByText('Parent work')).toBeVisible()
    expect(screen.getByText('Rewards')).toBeVisible()
  })
})
