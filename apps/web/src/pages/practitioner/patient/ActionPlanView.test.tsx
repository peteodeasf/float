import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import type { ActionPlan, ActionPlanItem } from '../../../api/action_plans'

vi.mock('../../../api/tools', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/tools')>()),
  listTools: async () => [],
}))
vi.mock('../../../api/treatment', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../api/treatment')>()),
  getPatientExperiments: async () => [],
}))

import { PlanView } from './ActionPlanCard'

const item = (over: Partial<ActionPlanItem>): ActionPlanItem =>
  ({ id: 'i', kind: 'exposure', label: 'Reply to the text', note: null, reward_for: null, done: false, done_by: null, done_at: null, avoidance_behavior_id: 'r1', fear_level: 4, ...over })
const view = (state: ActionPlan['state'], ...items: ActionPlanItem[]) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <PlanView patientId="c1" childName="Jackson" onEdit={() => {}}
      plan={{ id: 'p1', patient_id: 'c1', session_number: 1, starts_on: '2026-12-03', ends_on: '2026-12-10', state, done_count: 1, items }} />
  </QueryClientProvider>)

afterEach(() => { document.body.className = ''; vi.restoreAllMocks() })

describe('the action plan view, set out like the edit view (Peter, 2026-12-03)', () => {
  it('has the same sections and groups, and says so where nothing is added yet', () => {
    view('current', item({ note: 'Practice at home first' }))
    for (const label of ["Jackson's work", 'Parent work', 'Rewards', 'Exposures', 'Accommodations', 'How to support Jackson']) {
      expect(screen.getByText(label)).toBeVisible()
    }
    // Peter, 2026-12-04: the parent's group has the same name as the child's.
    expect(screen.getAllByText('Tools and strategies')).toHaveLength(2)
    expect(screen.queryByText('Strategies for the parent')).toBeNull()
    expect(screen.queryByText('How to help')).toBeNull()
    expect(screen.getAllByText('Nothing added yet.')).toHaveLength(5)
    expect(screen.getByText('Fear Level 4')).toBeVisible()
    expect(screen.getByText('Note: Practice at home first')).toBeVisible()
  })

  it('has nothing to tick, record or answer: that is on the Progress tab', () => {
    view('current', item({}), item({ id: 'a', kind: 'accommodation', label: 'Orders for him', accommodation_behavior_id: 'a1' }), item({ id: 'w', kind: 'reward', label: 'Pick the movie', reward_for: 'both exposures' }))
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Record one' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Every time' })).toBeNull()
    expect(screen.queryByRole('button', { name: '+ Note' })).toBeNull()
    expect(screen.getByText('For both exposures')).toBeVisible()
  })
})

describe('Print / Save PDF', () => {
  it('prints a copy of the plan with the child and the dates, and only that', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      expect(document.body).toHaveClass('printing-plan')
    })
    view('current', item({}))
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Print / Save PDF' }))
    expect(print).toHaveBeenCalledOnce()
    const copy = document.body.querySelector<HTMLElement>(':scope > .plan-print')!
    expect(within(copy).getByRole('heading', { name: 'Jackson' })).toBeInTheDocument()
    expect(within(copy).getByRole('heading', { name: 'Action plan · Dec 3 – Dec 10' })).toBeInTheDocument()
    expect(within(copy).getByText('Reply to the text')).toBeInTheDocument()
    expect(within(copy).queryAllByRole('button')).toHaveLength(0)

    fireEvent(window, new Event('afterprint'))
    expect(document.body.querySelector('.plan-print')).toBeNull()
    expect(document.body).not.toHaveClass('printing-plan')
  })

  // Peter, 2026-12-04: what a draft needs before it can be shared is said on the title row, beside
  // "Draft · not shared", not at the bottom of the card.
  it('says on the title row that an exposure needs setting up', async () => {
    view('draft', item({}))
    const status = await screen.findByText('Set up each exposure to share it.')
    expect(status.parentElement).toHaveTextContent('Draft · not shared')
    expect(screen.queryByText(/can't see this yet/)).toBeNull()
  })
})
